import { validHarnessModelId } from './harness-model-id.js';
import { fallbackHarnessModels } from './harness-models.js';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

const ROUTE_ID = /^[a-z0-9][a-z0-9-]{0,23}:[a-z0-9]{1,8}$/;
const EFFORTS = ['low', 'medium', 'high', 'max'];

// Per-thread runtime/route selection plus per-route parameter memory.
// Chat window, session and history stay decoupled from the route: a thread
// only stores WHICH route it uses, and every route separately remembers its
// own parameters, so switching away and back restores them untouched.
export function createHarnessRoutes(path, config, env = process.env, catalog = { list: async () => fallbackHarnessModels }, { registry = null, paramsPath = null, catalogForRoute = null } = {}) {
  let queue = Promise.resolve();
  async function readJSON(file, fallback = {}) {
    try { return JSON.parse(await readFile(file, 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
  }
  async function writeJSON(file, value) {
    await mkdir(dirname(file), { recursive: true });
    const temp = `${file}.${randomUUID()}.tmp`;
    await writeFile(temp, JSON.stringify(value), { mode: 0o600 });
    await rename(temp, file);
  }
  const read = () => readJSON(path);
  const readParams = () => (paramsPath ? readJSON(paramsPath) : Promise.resolve({}));

  function defaultRouteId() {
    return registry?.defaultRouteId || null;
  }

  async function resolveRoute(routeId) {
    if (!registry) {
      if (!config.enabled || !config.key) throw Object.assign(new Error('所选 Kimi Harness 尚未启用或 Key 未配置'), { statusCode: 503 });
      return { routeId: 'kimi:default', providerId: 'kimi', providerName: 'Kimi 官方订阅', keyId: 'kimi:default', keyName: 'Kimi 默认订阅', key: config.key, baseURL: config.baseURL, protocol: 'anthropic', models: null, contextTokens: config.contextTokens };
    }
    return registry.resolve(routeId || defaultRouteId());
  }

  return {
    registry,
    async model(id) {
      const entry = (await read())[id];
      const routeId = (typeof entry === 'object' && entry?.routeId) || defaultRouteId();
      if (routeId) {
        const params = (await readParams())[routeId];
        if (params?.model) return params.model;
      }
      return (typeof entry === 'object' && entry?.model) || config.model;
    },
    async selection(id) { const entry = (await read())[id]; return (typeof entry === 'string' ? entry : entry?.runtime) || (env.LUMI_CHAT_RUNTIME === 'kimi-harness' ? 'kimi-harness' : 'api'); },
    async routeId(id) {
      const entry = (await read())[id];
      return (typeof entry === 'object' && entry?.routeId) || defaultRouteId();
    },
    async routeParams(routeId) {
      const params = (await readParams())[routeId];
      return params && typeof params === 'object' ? { ...params } : {};
    },
    async saveRouteParams(routeId, params) {
      if (!ROUTE_ID.test(String(routeId || ''))) throw Object.assign(new Error('invalid_route_id'), { statusCode: 400 });
      if (registry) await resolveRoute(routeId); // Unknown routes can never persist params.
      const clean = {};
      if (params.model !== undefined) {
        if (params.model !== null && !validHarnessModelId(String(params.model))) throw Object.assign(new Error('invalid_sdk_model'), { statusCode: 400 });
        clean.model = params.model || undefined;
      }
      if (params.effort !== undefined) {
        if (params.effort !== null && !EFFORTS.includes(params.effort)) throw Object.assign(new Error('invalid_harness_effort'), { statusCode: 400 });
        clean.effort = params.effort || undefined;
      }
      if (params.maxOutputTokens !== undefined) {
        const value = Number(params.maxOutputTokens);
        if (params.maxOutputTokens !== null && (!Number.isSafeInteger(value) || value < 1 || value > 1048576)) throw Object.assign(new Error('invalid_max_output_tokens'), { statusCode: 400 });
        clean.maxOutputTokens = params.maxOutputTokens === null ? undefined : value;
      }
      if (params.contextTokens !== undefined) {
        const value = Number(params.contextTokens);
        if (params.contextTokens !== null && (!Number.isSafeInteger(value) || value < 20000 || value > 1048576)) throw Object.assign(new Error('invalid_context_tokens'), { statusCode: 400 });
        clean.contextTokens = params.contextTokens === null ? undefined : value;
      }
      if (!paramsPath) return clean;
      const operation = queue.catch(() => {}).then(async () => {
        const all = await readParams();
        all[routeId] = { ...(all[routeId] || {}), ...clean };
        await writeJSON(paramsPath, all);
      });
      queue = operation;
      await operation;
      return this.routeParams(routeId);
    },
    async route(id) {
      const selection = await this.selection(id);
      if (selection === 'kimi-acp') {
        if (env.LUMI_ACP_ENABLED !== 'true') throw Object.assign(new Error('Kimi ACP 尚未启用'), {statusCode:503});
        return {provider:'custom',model:config.model,customProvider:{runtime:'kimi-acp',url:config.baseURL,key:'native-oauth',apiFormat:'anthropic'}};
      }
      if (selection !== 'kimi-harness') return null;
      const entry = (await read())[id];
      const route = await resolveRoute(typeof entry === 'object' ? entry?.routeId : null);
      const params = await this.routeParams(route.routeId);
      // Route-owned params win over the legacy per-thread model pin: a route
      // remembers its own configuration across switches.
      const model = params.model || (typeof entry === 'object' && entry?.model) || config.model;
      const contextTokens = params.contextTokens || route.contextTokens || config.contextTokens;
      // A selected but disabled/unconfigured route must fail, never fall back.
      return { provider: 'custom', model,
        customProvider: { runtime: 'kimi-harness', url: route.baseURL, key: route.key, apiFormat: 'anthropic', chatPath: '/v1/messages',
          routeId: route.routeId, providerId: route.providerId, providerName: route.providerName, keyId: route.keyId, keyName: route.keyName,
          protocol: route.protocol, routeModels: route.models, routeContextTokens: contextTokens,
          effort: params.effort || null, maxOutputTokens: params.maxOutputTokens || null, contextTokens: params.contextTokens || null } };
    },
    async save(id, runtime, model, routeId) {
      if (model !== undefined && model !== null) {
        if (!validHarnessModelId(String(model))) throw Object.assign(new Error('invalid_sdk_model'), { statusCode: 400 });
        // Manual model IDs are allowed by design; a configured per-route list
        // is a hint for the picker, not a whitelist.
      }
      if (!['api', 'kimi-harness', 'kimi-acp'].includes(runtime)) throw new Error('invalid_chat_runtime');
      if (runtime === 'kimi-acp' && env.LUMI_ACP_ENABLED !== 'true') throw Object.assign(new Error('Kimi ACP 尚未启用'), {statusCode:503});
      if (runtime === 'kimi-harness') {
        const resolved = await resolveRoute(routeId); // Unknown routes fail with explicit errors.
        // A model chosen for a route belongs to that route's own params, so
        // other threads and future switches inherit it consistently.
        if (model) await this.saveRouteParams(resolved.routeId, { model });
      }
      const operation = queue.catch(() => {}).then(async () => {
        const all = await read(); const previous = all[id];
        if (runtime === 'kimi-harness' && routeId) {
          all[id] = { runtime, routeId };
        } else {
          const selectedModel = model || (typeof previous === 'object' ? previous?.model : undefined);
          all[id] = selectedModel ? {runtime,model:selectedModel} : runtime;
        }
        await writeJSON(path, all);
      });
      queue = operation;
      await operation;
    },
  };
}
