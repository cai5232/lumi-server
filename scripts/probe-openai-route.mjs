// Live smoke probe for an OpenAI-compatible Harness route.
// Usage: PROBE_KEY=sk-... PROBE_BASE_URL=https://api.treegpt.cc/v1 PROBE_MODEL='[E]gemini-4-argon' node scripts/probe-openai-route.mjs
// Verifies: real streaming text through the adapter, session resume on the
// same thread (no new window), and tool-call translation. Synthetic data only.
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHarnessRuntime } from '../src/harness-runtime.js';

const key = process.env.PROBE_KEY;
if (!key) { console.error('PROBE_KEY required'); process.exit(2); }
const route = {
  key, baseURL: process.env.PROBE_BASE_URL || 'https://api.treegpt.cc/v1',
  protocol: 'openai', model: process.env.PROBE_MODEL || '[E]gemini-4-argon', contextTokens: 200000,
  routeId: 'probe:1', providerId: 'probe', providerName: 'TreeGPT 冒烟', keyId: 'probe:1', keyName: '冒烟 Key',
};
const root = await mkdtemp(join(tmpdir(), 'lumi-openai-probe-'));
const config = { enabled: true, key, baseURL: route.baseURL, model: route.model, contextTokens: 200000, root, maxTurns: 4, timeoutMs: 180000, effort: 'low' };
const runtime = createHarnessRuntime(config);

const events = [];
const onEvent = e => { events.push(e); if (e.type === 'text') process.stdout.write(e.content); };
const turn = (messages, extra = {}) => ({ threadId: 'probe', scope: 'chat', persona: '', route, onEvent, maxOutputTokens: 4096, historyHash: String(events.length), messages, ...extra });

console.log(`# probe target: ${route.baseURL} model=${route.model}\n`);
console.log('--- turn 1: 建立会话 ---');
const r1 = await runtime.run(turn([{ role: 'system', content: '你是测试助手。' }, { role: 'user', content: '用一句话介绍你自己，并记住数字 4242。' }]));
console.log(`\n[turn1] mode=${r1.diagnostic.mode} session=${r1.diagnostic.sessionId} provider=${r1.diagnostic.providerName} key=${r1.diagnostic.keyName}`);
console.log(`[turn1] usage=${JSON.stringify(r1.lastUsage)}`);
await runtime.finalize(r1.receipt, 'checkpoint-1');

console.log('\n--- turn 2: 同 Session 恢复 + 记忆召回 ---');
const r2 = await runtime.run(turn([
  { role: 'system', content: '你是测试助手。' },
  { role: 'user', content: '用一句话介绍你自己，并记住数字 4242。' },
  { role: 'assistant', content: r1.content },
  { role: 'user', content: '我刚才让你记住的数字是什么？只回答数字。' },
]));
console.log(`\n[turn2] mode=${r2.diagnostic.mode} session=${r2.diagnostic.sessionId}`);
console.log(`[turn2] usage=${JSON.stringify(r2.lastUsage)}`);
if (r2.diagnostic.mode !== 'resume' || r2.diagnostic.sessionId !== r1.diagnostic.sessionId) {
  console.error('FAIL: session was not resumed'); process.exit(1);
}
if (!r2.content.includes('4242')) { console.error('FAIL: model did not recall 4242'); process.exit(1); }
await runtime.finalize(r2.receipt, 'checkpoint-2');

console.log('\n--- turn 3: 工具调用经适配层往返 ---');
const tools = [{ name: 'get_time', description: '获取当前时间', input_schema: { type: 'object', properties: {} } }];
const r3 = await runtime.run(turn([
  { role: 'system', content: '你是测试助手。' },
  { role: 'user', content: '现在几点？请调用 get_time 工具查询，然后把结果告诉我。' },
], { tools, executeTool: async name => ({ content: [{ type: 'text', text: '2030-01-02 03:04:05' }] }) }));
console.log(`\n[turn3] mode=${r3.diagnostic.mode} session=${r3.diagnostic.sessionId}`);
const toolUsed = events.some(e => e.type === 'tool_use' && e.name === 'get_time');
console.log(`[turn3] tool_called=${toolUsed} upstream_requests=${r3.upstreamRequests?.length}`);
console.log(`[turn3] sent_tools=${JSON.stringify((r3.upstreamRequests?.[0]?.body?.tools || []).map(t => t.name))}`);
console.log(`[turn3] stop=${r3.finishReason} text=${JSON.stringify(r3.content.slice(0, 120))}`);
if (!toolUsed) { console.error('FAIL: tool was not called'); process.exit(1); }

console.log('\nOK: openai-route probe passed (stream + resume + tools)');
process.exit(0);
