import { validHarnessModelId } from './harness-model-id.js';
// Official Kimi Code model metadata. The live catalog is authoritative; the
// published catalog remains available if its read-only endpoint is unavailable.
export const fallbackHarnessModels = [
  { id: 'k3.1-pro', name: 'K3.1 Pro', contextTokens: 1048576, adjustableEffort: true },
  { id: 'k3.1-pro-highspeed', name: 'K3.1 Pro Highspeed · 2× 用量', contextTokens: 1048576, adjustableEffort: true },
  { id: 'k3', name: 'K3', contextTokens: 1048576, adjustableEffort: true },
  { id: 'k3-256k', name: 'K3 · 256K', contextTokens: 262144, adjustableEffort: true },
  { id: 'kimi-for-coding', name: 'K2.8 Preview', contextTokens: 1048576, adjustableEffort: true },
  { id: 'kimi-for-coding-highspeed', name: 'K2.7 Code Highspeed · 256K', contextTokens: 262144, adjustableEffort: false }
];
export function createHarnessModelCatalog(config, { fetcher = globalThis.fetch, now = () => Date.now() } = {}) {
  let models = fallbackHarnessModels.map(item => ({ ...item })), expires = 0, pending;
  const info = id => models.find(item => item.id === id) || fallbackHarnessModels.find(item => item.id === id);
  async function list() {
    if (!config.key || now() < expires) return models;
    if (!pending) pending = (async () => {
      try {
        const base = config.baseURL.endsWith('/') ? config.baseURL : config.baseURL + '/';
        const response = await fetcher(new URL('v1/models', base), { headers: { Authorization: `Bearer ${config.key}`, 'User-Agent': 'claude-code/lumi' }, signal: AbortSignal.timeout(12000), redirect: 'error' });
        if (!response.ok) throw new Error('model_catalog_unavailable');
        const body = await response.json();
        const seen = new Set();
        const next = (Array.isArray(body.data) ? body.data : []).filter(item => typeof item.id === 'string' && /^[a-zA-Z0-9_.:-]{1,120}$/.test(item.id) && !seen.has(item.id) && seen.add(item.id)).map(item => {
          const known = fallbackHarnessModels.find(model => model.id === item.id);
          const contextTokens = Number(item.context_length || item.limit?.context || known?.contextTokens || config.contextTokens);
          return { id: item.id, name: known?.name || String(item.display_name || item.id).slice(0, 120), contextTokens: Number.isSafeInteger(contextTokens) && contextTokens >= 20000 && contextTokens <= 1048576 ? contextTokens : (known?.contextTokens || config.contextTokens), adjustableEffort: item.think_efforts?.support ?? known?.adjustableEffort ?? false };
        });
        if (!next.length) throw new Error('empty_model_catalog');
        models = next;
        expires = now() + 10 * 60_000;
      } catch { expires = now() + 60_000; } // Preserve the last successful catalog.
      return models;
    })().finally(() => { pending = null; });
    return pending;
  }
  return { list, info };
}
export function harnessConfigForModel(config, catalog, model) {
  const metadata = catalog.info(model);
  const contextTokens = Math.min(config.contextTokens, metadata?.contextTokens || config.contextTokens);
  return { ...config, model, contextTokens, adjustableEffort: metadata?.adjustableEffort !== false,
    preservedTailTargetTokens: Math.min(config.preservedTailTargetTokens || 20000, contextTokens - 12000) };
}

// Model catalog for one configured route (provider + key). Statically declared
// models (KEY_N_MODELS / PROVIDER_MODELS) are authoritative; otherwise the
// provider's own listing endpoint is queried with that route's credentials —
// Anthropic routes use GET {base}/v1/models, OpenAI routes GET {base}/models.
// Manual model IDs stay selectable even when a catalog is unavailable.
export function createRouteModelCatalog(route, { fetcher = globalThis.fetch, now = () => Date.now() } = {}) {
  const configured = Array.isArray(route.models) && route.models.length
    ? route.models.map(id => {
        const known = fallbackHarnessModels.find(item => item.id === id);
        return { id, name: known?.name || id, contextTokens: known?.contextTokens || route.contextTokens || 262144, adjustableEffort: known?.adjustableEffort !== false };
      })
    : null;
  let models = configured || (route.protocol === 'anthropic' ? fallbackHarnessModels.map(item => ({ ...item })) : []), expires = 0, pending;
  const info = id => models.find(item => item.id === id) || fallbackHarnessModels.find(item => item.id === id) || null;
  async function list() {
    if (configured || now() < expires) return models;
    if (!pending) pending = (async () => {
      try {
        const base = route.baseURL.endsWith('/') ? route.baseURL : route.baseURL + '/';
        const endpoint = route.protocol === 'openai' ? new URL('models', base) : new URL('v1/models', base);
        const response = await fetcher(endpoint, { headers: { Authorization: `Bearer ${route.key}`, 'User-Agent': 'claude-code/lumi' }, signal: AbortSignal.timeout(12000), redirect: 'error' });
        if (!response.ok) throw new Error('model_catalog_unavailable');
        const body = await response.json();
        const seen = new Set();
        const next = (Array.isArray(body.data) ? body.data : []).filter(item => typeof item.id === 'string' && validHarnessModelId(item.id) && !seen.has(item.id) && seen.add(item.id)).map(item => {
          const known = fallbackHarnessModels.find(model => model.id === item.id);
          const contextTokens = Number(item.context_length || item.limit?.context || known?.contextTokens || route.contextTokens || 262144);
          return { id: item.id, name: known?.name || String(item.display_name || item.id).slice(0, 120), contextTokens: Number.isSafeInteger(contextTokens) && contextTokens >= 20000 && contextTokens <= 1048576 ? contextTokens : (known?.contextTokens || route.contextTokens || 262144), adjustableEffort: item.think_efforts?.support ?? known?.adjustableEffort ?? false };
        });
        if (!next.length) throw new Error('empty_model_catalog');
        models = next;
        expires = now() + 10 * 60_000;
      } catch { expires = now() + 60_000; } // Preserve the last successful catalog.
      return models;
    })().finally(() => { pending = null; });
    return pending;
  }
  return { list, info };
}
