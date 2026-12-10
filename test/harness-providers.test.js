import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarnessProviderRegistry } from '../src/harness-providers.js';

const legacy = { key: 'sk-kimi-legacy-0001', baseURL: 'https://api.kimi.com/coding/', model: 'k3', contextTokens: 1048576 };

test('legacy Kimi variables map to the built-in kimi provider unchanged', () => {
  const registry = createHarnessProviderRegistry({}, legacy);
  assert.equal(registry.providers.length, 1);
  const kimi = registry.providers[0];
  assert.equal(kimi.id, 'kimi');
  assert.equal(kimi.protocol, 'anthropic');
  assert.equal(kimi.keys[0].id, 'kimi:default');
  assert.equal(registry.defaultRouteId, 'kimi:default');
  assert.deepEqual(registry.errors, []);
});

test('no keys configured means no providers and no default route', () => {
  const registry = createHarnessProviderRegistry({}, null);
  assert.equal(registry.configured, false);
  assert.equal(registry.defaultRouteId, null);
  assert.throws(() => registry.resolve('kimi:default'), /未在后端环境变量中配置/);
});

test('prefixed scheme: multiple keys per provider, names, per-key models, protocol', () => {
  const registry = createHarnessProviderRegistry({
    LUMI_PROVIDER_ZENMUX_NAME: 'ZenMux',
    LUMI_PROVIDER_ZENMUX_BASE_URL: 'https://zenmux.ai/api/v1',
    LUMI_PROVIDER_ZENMUX_PROTOCOL: 'openai',
    LUMI_PROVIDER_ZENMUX_KEY_1: 'sk-zenmux-first-key',
    LUMI_PROVIDER_ZENMUX_KEY_1_NAME: '主订阅',
    LUMI_PROVIDER_ZENMUX_KEY_1_MODELS: 'moonshotai/kimi-k3, openai/gpt-5',
    LUMI_PROVIDER_ZENMUX_KEY_2: 'sk-zenmux-second-key',
  }, legacy);
  const zenmux = registry.providers.find(p => p.id === 'zenmux');
  assert.equal(zenmux.name, 'ZenMux');
  assert.equal(zenmux.protocol, 'openai');
  assert.equal(zenmux.keys.length, 2);
  assert.equal(zenmux.keys[0].name, '主订阅');
  assert.deepEqual(zenmux.keys[0].models, ['moonshotai/kimi-k3', 'openai/gpt-5']);
  assert.equal(zenmux.keys[1].name, 'ZenMux Key 2');
  const route = registry.resolve('zenmux:2');
  assert.equal(route.key, 'sk-zenmux-second-key');
  assert.equal(route.baseURL, 'https://zenmux.ai/api/v1');
  assert.equal(route.protocol, 'openai');
});

test('shorthand scheme matches the documented example variable names', () => {
  const registry = createHarnessProviderRegistry({
    ZENMUX_BASE_URL: 'https://zenmux.ai/api/v1',
    ZENMUX_API_KEY_1: 'sk-zenmux-key-one',
    ZENMUX_API_KEY_2: 'sk-zenmux-key-two',
    ZENMUX_API_KEY_2_NAME: '备用订阅',
    GEMINI_BASE_URL: 'https://relay.example.com/v1',
    GEMINI_API_KEY_1: 'sk-gemini-relay-key',
  }, null);
  assert.equal(registry.providers.length, 2);
  const zenmux = registry.providers.find(p => p.id === 'zenmux');
  assert.equal(zenmux.keys.length, 2);
  assert.equal(registry.resolve('zenmux:2').keyName, '备用订阅');
  assert.equal(registry.resolve('gemini:1').protocol, 'openai');
});

test('protocol inference: /coding and /anthropic endpoints are native, others openai', () => {
  const registry = createHarnessProviderRegistry({
    LUMI_PROVIDER_ACME_BASE_URL: 'https://relay.example.com/anthropic',
    LUMI_PROVIDER_ACME_KEY_1: 'sk-acme-key-00001',
    LUMI_PROVIDER_BRAVO_BASE_URL: 'https://relay.example.com/v1',
    LUMI_PROVIDER_BRAVO_KEY_1: 'sk-bravo-key-0001',
  }, null);
  assert.equal(registry.resolve('acme:1').protocol, 'anthropic');
  assert.equal(registry.resolve('bravo:1').protocol, 'openai');
});

test('invalid entries are skipped with explicit errors, never fatal', () => {
  const registry = createHarnessProviderRegistry({
    LUMI_PROVIDER_BAD_BASE_URL: 'http://insecure.example.com/v1',
    LUMI_PROVIDER_BAD_KEY_1: 'sk-bad-key-000001',
    LUMI_PROVIDER_NOURL_KEY_1: 'sk-nourl-key-0001',
    LUMI_PROVIDER_SHORT_KEY_1: 'abc',
    LUMI_PROVIDER_SHORT_BASE_URL: 'https://ok.example.com/v1',
  }, legacy);
  const bad = registry.providers.find(p => p.id === 'bad');
  assert.equal(bad, undefined); // no valid base URL -> provider disabled
  assert.equal(registry.providers.find(p => p.id === 'nourl'), undefined);
  assert.equal(registry.providers.find(p => p.id === 'short'), undefined);
  assert.ok(registry.errors.length >= 3);
  assert.equal(registry.defaultRouteId, 'kimi:default'); // legacy unaffected
});

test('public view never exposes raw API keys', () => {
  const registry = createHarnessProviderRegistry({
    LUMI_PROVIDER_ZENMUX_BASE_URL: 'https://zenmux.ai/api/v1',
    LUMI_PROVIDER_ZENMUX_KEY_1: 'sk-secret-zenmux-key',
  }, legacy);
  const text = JSON.stringify(registry.public());
  assert.ok(!text.includes('sk-secret-zenmux-key'));
  assert.ok(!text.includes('sk-kimi-legacy-0001'));
  assert.ok(text.includes('zenmux:1'));
});

test('resolve gives explicit errors for unknown provider and unknown key slot', () => {
  const registry = createHarnessProviderRegistry({
    LUMI_PROVIDER_ZENMUX_BASE_URL: 'https://zenmux.ai/api/v1',
    LUMI_PROVIDER_ZENMUX_KEY_1: 'sk-zenmux-key-one',
  }, null);
  assert.throws(() => registry.resolve('nope:1'), /供应商.*未在后端环境变量中配置/);
  assert.throws(() => registry.resolve('zenmux:9'), /不存在名为 9 的 Key/);
  assert.equal(registry.resolve('zenmux').routeId, 'zenmux:1'); // bare provider id -> first key
});

test('well-known non-route environment variables never become providers', () => {
  const registry = createHarnessProviderRegistry({
    PATH: '/usr/bin', HOME: '/home/x', NODE_ENV: 'production', LUMI_MODEL_API_KEY: 'sk-legacy-plain-key',
  }, null);
  assert.equal(registry.providers.length, 0);
});
