import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHarnessRuntime } from '../src/harness-runtime.js';
import { createHarnessRoutes } from '../src/harness-routes.js';
import { createHarnessProviderRegistry } from '../src/harness-providers.js';
import { historyFingerprint } from '../src/harness-state.js';

function fakeSDK(calls) {
  return { tool: (...args) => args, createSdkMcpServer: options => options, query(args) {
    calls.push(args);
    return { close() {}, async *[Symbol.asyncIterator]() {
      const input = []; for await (const m of args.prompt) input.push(m); args.capturedInput = input;
      yield { type: 'system', subtype: 'init', apiKeySource: 'ANTHROPIC_API_KEY', session_id: args.options.resume || '00000000-0000-4000-8000-' + String(calls.length).padStart(12, '0') };
      yield { type: 'stream_event', event: { type: 'message_start', message: { id: 'm', usage: { input_tokens: 10, cache_read_input_tokens: 100 } } } };
      yield { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: '回复' } } };
      yield { type: 'assistant', message: { id: 'm', content: [{ type: 'text', text: '回复' }] } };
      yield { type: 'result', session_id: args.options.resume || '00000000-0000-4000-8000-' + String(calls.length).padStart(12, '0'), subtype: 'success', stop_reason: 'end_turn', is_error: false, usage: { input_tokens: 10, cache_read_input_tokens: 100, output_tokens: 2 } };
    } };
  } };
}

const baseEnv = {
  LUMI_PROVIDER_ZENMUX_NAME: 'ZenMux',
  LUMI_PROVIDER_ZENMUX_BASE_URL: 'https://zenmux.ai/api/v1',
  LUMI_PROVIDER_ZENMUX_PROTOCOL: 'openai',
  LUMI_PROVIDER_ZENMUX_KEY_1: 'sk-zenmux-key-one',
  LUMI_PROVIDER_ZENMUX_KEY_1_NAME: '主订阅',
  LUMI_PROVIDER_ZENMUX_KEY_2: 'sk-zenmux-key-two',
};
const legacy = { key: 'sk-kimi-legacy-0001', baseURL: 'https://api.kimi.com/coding/', model: 'k3', contextTokens: 1048576 };
const baseConfig = { enabled: true, key: legacy.key, baseURL: legacy.baseURL, model: 'k3', contextTokens: 1048576, maxTurns: 8, root: null };

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'lumi-routes-test-'));
  const registry = createHarnessProviderRegistry(baseEnv, legacy);
  const routes = createHarnessRoutes(join(root, 'chat-runtimes.json'), { ...baseConfig, root }, {}, undefined, { registry, paramsPath: join(root, 'route-params.json') });
  return { root, registry, routes };
}

test('thread stores only the route id; route params persist per route and restore on switch back', async () => {
  const { root, routes } = await fixture();
  try {
    await routes.save('chat1', 'kimi-harness', 'k3', 'kimi:default');
    assert.equal(await routes.selection('chat1'), 'kimi-harness');
    assert.equal(await routes.routeId('chat1'), 'kimi:default');
    let route = await routes.route('chat1');
    assert.equal(route.customProvider.routeId, 'kimi:default');
    assert.equal(route.customProvider.protocol, 'anthropic');

    await routes.saveRouteParams('zenmux:1', { model: 'moonshotai/kimi-k3', effort: 'high', maxOutputTokens: 32768, contextTokens: 262144 });
    await routes.save('chat1', 'kimi-harness', 'moonshotai/kimi-k3', 'zenmux:1');
    route = await routes.route('chat1');
    assert.equal(route.customProvider.providerName, 'ZenMux');
    assert.equal(route.customProvider.keyName, '主订阅');
    assert.equal(route.customProvider.protocol, 'openai');
    assert.equal(route.customProvider.key, 'sk-zenmux-key-two'.replace('two', 'one'));
    assert.equal(route.customProvider.effort, 'high');
    assert.equal(route.customProvider.maxOutputTokens, 32768);
    assert.equal(route.customProvider.routeContextTokens, 262144);
    assert.equal(route.model, 'moonshotai/kimi-k3');
    // The thread record never carries credentials.
    assert.ok(!JSON.stringify(await routes.routeParams('zenmux:1')).includes('sk-'));

    // Switching to another key keeps zenmux:1's params intact; switching back restores them.
    await routes.save('chat1', 'kimi-harness', 'openai/gpt-5', 'zenmux:2');
    route = await routes.route('chat1');
    assert.equal(route.customProvider.key, 'sk-zenmux-key-two');
    assert.equal(route.customProvider.effort, null, 'zenmux:2 has its own untouched params');
    assert.deepEqual(await routes.routeParams('zenmux:1'), { model: 'moonshotai/kimi-k3', effort: 'high', maxOutputTokens: 32768, contextTokens: 262144 });
    await routes.save('chat1', 'kimi-harness', null, 'zenmux:1');
    route = await routes.route('chat1');
    assert.equal(route.customProvider.key, 'sk-zenmux-key-one');
    assert.equal(route.customProvider.effort, 'high', 'params restored when switching back');
    assert.equal(route.model, 'moonshotai/kimi-k3', 'route param model applies when the thread pins none');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('invalid params and unknown routes are rejected with explicit errors', async () => {
  const { root, routes } = await fixture();
  try {
    await assert.rejects(routes.saveRouteParams('zenmux:9', { model: 'x' }), /不存在名为 9 的 Key/);
    await assert.rejects(routes.saveRouteParams('zenmux:1', { effort: 'extreme' }), /invalid_harness_effort/);
    await assert.rejects(routes.saveRouteParams('zenmux:1', { contextTokens: 100 }), /invalid_context_tokens/);
    await assert.rejects(routes.saveRouteParams('zenmux:1', { model: 'bad model!' }), /invalid_sdk_model/);
    await assert.rejects(routes.save('chat1', 'kimi-harness', 'k3', 'ghost:1'), /未在后端环境变量中配置/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('legacy chat-runtimes entries without a route id keep working via the default route', async () => {
  const { root, routes } = await fixture();
  try {
    await routes.save('old', 'kimi-harness', 'k3');
    const route = await routes.route('old');
    assert.equal(route.customProvider.routeId, 'kimi:default');
    assert.equal(route.customProvider.key, legacy.key);
    assert.equal(route.model, 'k3');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('switching provider, key and model mid-thread resumes the same SDK session (never a new window)', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lumi-route-switch-'));
  const calls = [];
  const config = { ...baseConfig, root };
  const runtime = createHarnessRuntime(config, { loadSDK: async () => fakeSDK(calls) });
  const registry = createHarnessProviderRegistry(baseEnv, legacy);
  const turn = route => ({ threadId: 'one', persona: '人格', historyHash: historyFingerprint([]), route,
    messages: [{ role: 'system', content: '人格' }, { role: 'user', content: '新消息' }] });
  try {
    const first = await runtime.run(turn(null));
    await runtime.finalize(first.receipt, 'checkpoint-1');
    assert.equal(first.diagnostic.providerId, 'kimi');

    // Cross-provider switch: different key, base URL, protocol and model.
    const zenmux = registry.resolve('zenmux:1');
    const second = await runtime.run(turn({ key: zenmux.key, baseURL: zenmux.baseURL, protocol: zenmux.protocol, model: 'moonshotai/kimi-k3', contextTokens: 262144, routeId: zenmux.routeId, providerId: 'zenmux', providerName: 'ZenMux', keyId: zenmux.keyId, keyName: zenmux.keyName }));
    assert.equal(second.diagnostic.mode, 'resume', 'same session continues across providers');
    assert.equal(calls[1].options.resume, '00000000-0000-4000-8000-000000000001');
    assert.equal(second.diagnostic.sessionId, '00000000-0000-4000-8000-000000000001');
    assert.equal(second.diagnostic.definitionChanged, true);
    assert.equal(second.diagnostic.providerName, 'ZenMux');
    assert.equal(second.diagnostic.keyName, '主订阅');
    assert.equal(second.diagnostic.protocol, 'openai');
    assert.equal(calls[1].options.env.ANTHROPIC_API_KEY, 'sk-zenmux-key-one');
    assert.equal(calls[1].options.model, 'moonshotai/kimi-k3');
    await runtime.finalize(second.receipt, 'checkpoint-2');

    // Same provider, different key: still the same session.
    const backup = registry.resolve('zenmux:2');
    const third = await runtime.run(turn({ key: backup.key, baseURL: backup.baseURL, protocol: backup.protocol, model: 'moonshotai/kimi-k3', contextTokens: 262144, routeId: backup.routeId, providerId: 'zenmux', providerName: 'ZenMux', keyId: backup.keyId, keyName: backup.keyName }));
    assert.equal(third.diagnostic.mode, 'resume');
    assert.equal(third.diagnostic.sessionId, '00000000-0000-4000-8000-000000000001');
    assert.equal(calls[2].options.env.ANTHROPIC_API_KEY, 'sk-zenmux-key-two');
    await runtime.finalize(third.receipt, 'checkpoint-3');

    // Switching back to the original Kimi route also resumes.
    const fourth = await runtime.run(turn(null));
    assert.equal(fourth.diagnostic.mode, 'resume');
    assert.equal(fourth.diagnostic.sessionId, '00000000-0000-4000-8000-000000000001');
    assert.equal(calls.length, 4, 'one SDK invocation per turn, no hidden retries or new sessions');
  } finally { await rm(root, { recursive: true, force: true }); }
});
