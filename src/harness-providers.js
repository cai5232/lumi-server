import { validHarnessModelId } from './harness-model-id.js';
// Multi-provider API route registry for the CC Harness SDK.
//
// Routes are declared entirely through environment variables; adding a new
// provider or key never touches business code. Two naming schemes are
// accepted and merge into the same registry:
//
//   Primary (prefixed):
//     LUMI_PROVIDER_ZENMUX_NAME=ZenMux
//     LUMI_PROVIDER_ZENMUX_BASE_URL=https://zenmux.ai/api/v1
//     LUMI_PROVIDER_ZENMUX_PROTOCOL=openai            # anthropic | openai
//     LUMI_PROVIDER_ZENMUX_MODELS=moonshotai/kimi-k3  # optional default list
//     LUMI_PROVIDER_ZENMUX_CONTEXT_TOKENS=262144      # optional window hint
//     LUMI_PROVIDER_ZENMUX_KEY_1=sk-...
//     LUMI_PROVIDER_ZENMUX_KEY_1_NAME=主订阅
//     LUMI_PROVIDER_ZENMUX_KEY_1_MODELS=a,b           # optional per-key list
//     LUMI_PROVIDER_ZENMUX_KEY_2=sk-...
//
//   Shorthand (same shape without the LUMI_PROVIDER_ prefix):
//     ZENMUX_BASE_URL=...
//     ZENMUX_API_KEY_1=sk-...      (or ZENMUX_KEY_1)
//     ZENMUX_API_KEY_1_NAME=备用
//
// The legacy single-route Kimi variables (LUMI_KIMI_CODE_API_KEY and friends)
// stay authoritative for the built-in `kimi` provider and keep working
// unchanged; additional LUMI_PROVIDER_KIMI_* keys extend the same provider.
//
// Real API keys never leave this module: the public view exposes only ids,
// names, protocol and model lists.

const PROVIDER_ID = /^[a-z0-9][a-z0-9-]{0,23}$/;
const ENV_ID = /^[A-Z0-9]{1,24}/;
const API_KEY_VALUE = /^\S{8,512}$/;

function inferProtocol(baseURL) {
  try {
    const url = new URL(baseURL);
    if (/\/(coding|anthropic)\/?$/.test(url.pathname)) return 'anthropic';
    if (['api.kimi.com', 'api.kimi.ai', 'api.anthropic.com'].includes(url.hostname)) return 'anthropic';
  } catch { /* validated elsewhere */ }
  return 'openai';
}

function validBaseURL(value) {
  let url;
  try { url = new URL(value); } catch { return 'Base URL 无效'; }
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return 'Base URL 必须使用 HTTPS';
  if (url.username || url.password || url.search || url.hash) return 'Base URL 不得包含凭据或查询参数';
  return null;
}

function parseModels(value) {
  if (value === undefined) return null;
  const list = String(value).split(',').map(item => item.trim()).filter(Boolean);
  for (const id of list) if (!validHarnessModelId(id)) return null;
  return list.length ? [...new Set(list)] : null;
}

export function createHarnessProviderRegistry(env = process.env, legacy = null) {
  const providers = new Map();
  const errors = [];
  const ensure = id => {
    if (!providers.has(id)) providers.set(id, { id, name: id, protocol: null, baseURL: null, contextTokens: null, models: null, keys: new Map(), source: 'env' });
    return providers.get(id);
  };
  const note = message => errors.push(message);

  // Legacy Kimi route: exactly the existing variables, first key of `kimi`.
  if (legacy?.key) {
    const kimi = ensure('kimi');
    kimi.name = String(env.LUMI_PROVIDER_KIMI_NAME || 'Kimi 官方订阅');
    kimi.baseURL = legacy.baseURL;
    kimi.protocol = 'anthropic';
    kimi.contextTokens = legacy.contextTokens || null;
    kimi.source = 'legacy';
    kimi.keys.set('default', { id: 'kimi:default', name: String(env.LUMI_KIMI_CODE_KEY_NAME || 'Kimi 默认订阅'), key: legacy.key, models: null, baseURL: null });
  }

  const groups = new Map(); // providerId -> { fields: Map(suffix -> value) }
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined || value === null || String(value).trim() === '') continue;
    let match = name.match(/^LUMI_PROVIDER_([A-Z0-9]+)_(.+)$/);
    let shorthand = false;
    if (!match) {
      match = name.match(/^([A-Z][A-Z0-9]{1,23})_(BASE_URL|PROTOCOL|PROVIDER_NAME|NAME|MODELS|CONTEXT_TOKENS|(?:API_)?KEY(?:_\d+)?(?:_NAME|_MODELS)?)$/);
      shorthand = Boolean(match);
      // Well-known non-route variables must never become providers.
      if (shorthand && ['PATH', 'LANG', 'HOME', 'SHELL', 'TZ', 'NODE', 'npm', 'LUMI'].includes(match[1])) continue;
    }
    if (!match) continue;
    const id = match[1].toLowerCase();
    if (!PROVIDER_ID.test(id)) { note(`环境变量 ${name} 的供应商标识无效，已忽略`); continue; }
    const suffix = match[2];
    const group = groups.get(id) || { fields: new Map(), shorthand };
    if (group.shorthand !== shorthand && shorthand) { groups.set(id, group); continue; } // Prefixed scheme wins.
    group.shorthand = shorthand;
    group.fields.set(suffix, String(value).trim());
    groups.set(id, group);
  }

  for (const [id, group] of [...groups.entries()].sort()) {
    const fields = group.fields;
    const provider = ensure(id);
    const name = fields.get('PROVIDER_NAME') || fields.get('NAME');
    if (name) provider.name = name.slice(0, 60);
    else if (provider.source !== 'legacy') provider.name = id;
    const baseURL = fields.get('BASE_URL');
    if (baseURL) {
      const problem = validBaseURL(baseURL);
      if (problem) { note(`供应商 ${id}：${problem}，已忽略该 Base URL`); }
      else provider.baseURL = baseURL;
    }
    const protocol = fields.get('PROTOCOL');
    if (protocol) {
      if (['anthropic', 'openai'].includes(protocol.toLowerCase())) provider.protocol = protocol.toLowerCase();
      else note(`供应商 ${id}：PROTOCOL 只能是 anthropic 或 openai，已忽略`);
    }
    const contextTokens = Number(fields.get('CONTEXT_TOKENS') || '');
    if (Number.isSafeInteger(contextTokens) && contextTokens >= 20000 && contextTokens <= 1048576) provider.contextTokens = contextTokens;
    const models = parseModels(fields.get('MODELS'));
    if (models) provider.models = models;

    for (const [suffix, value] of [...fields.entries()].sort()) {
      const keyMatch = suffix.match(/^(?:API_)?KEY(?:_(\d+))?(?:_(NAME|MODELS))?$/);
      if (!keyMatch) continue;
      const slot = keyMatch[1] || '1';
      const attribute = keyMatch[2] || 'VALUE';
      const keyId = `${id}:${slot}`;
      if (!provider.keys.has(slot)) provider.keys.set(slot, { id: keyId, name: null, key: null, models: null, baseURL: null });
      const entry = provider.keys.get(slot);
      if (attribute === 'NAME') entry.name = value.slice(0, 60);
      else if (attribute === 'MODELS') entry.models = parseModels(value);
      else {
        if (!API_KEY_VALUE.test(value)) { note(`供应商 ${id} 的第 ${slot} 个 Key 格式无效，已忽略`); provider.keys.delete(slot); continue; }
        entry.key = value;
      }
    }
    for (const [slot, entry] of [...provider.keys.entries()]) {
      if (!entry.key) { provider.keys.delete(slot); continue; }
      if (!entry.name) entry.name = `${provider.name} Key ${slot}`;
    }
  }

  const list = [...providers.values()]
    .map(provider => {
      const keys = [...provider.keys.values()].sort((a, b) => a.id.localeCompare(b.id));
      if (!provider.baseURL) provider.baseURL = keys[0]?.baseURL || null;
      if (!provider.protocol) provider.protocol = provider.baseURL ? inferProtocol(provider.baseURL) : null;
      return { ...provider, keys };
    })
    .filter(provider => {
      if (!provider.keys.length) return false;
      if (!provider.baseURL) { note(`供应商 ${provider.id} 缺少 Base URL，未启用`); return false; }
      return true;
    });
  list.sort((a, b) => (a.source === 'legacy' ? -1 : 0) - (b.source === 'legacy' ? -1 : 0) || a.id.localeCompare(b.id));
  const byId = new Map(list.map(provider => [provider.id, provider]));

  function resolve(routeId) {
    const [providerId, slot] = String(routeId || '').split(':');
    const provider = byId.get(providerId);
    if (!provider) throw Object.assign(new Error(`API 供应商 ${providerId || '?'} 未在后端环境变量中配置`), { code: 'harness_provider_missing', statusCode: 503 });
    const key = provider.keys.find(item => item.id === routeId) || (slot === undefined ? provider.keys[0] : null);
    if (!key) throw Object.assign(new Error(`供应商 ${provider.name} 下不存在名为 ${slot} 的 Key`), { code: 'harness_key_missing', statusCode: 503 });
    const baseURL = key.baseURL || provider.baseURL;
    return {
      routeId: key.id, providerId: provider.id, providerName: provider.name,
      keyId: key.id, keyName: key.name, key: key.key,
      baseURL, protocol: provider.protocol || inferProtocol(baseURL),
      models: key.models || provider.models || null,
      contextTokens: provider.contextTokens || null,
    };
  }

  return {
    providers: list,
    errors,
    get configured() { return list.length > 0; },
    defaultRouteId: list[0]?.keys[0]?.id || null,
    resolve,
    public() {
      return {
        providers: list.map(provider => ({
          id: provider.id, name: provider.name, protocol: provider.protocol,
          baseURL: provider.baseURL, contextTokens: provider.contextTokens,
          models: provider.models,
          keys: provider.keys.map(key => ({ id: key.id, name: key.name, models: key.models })),
        })),
        errors,
      };
    },
  };
}
