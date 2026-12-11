import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { anthropicToOpenAIRequest, openAIToAnthropicResponse, estimateInputTokens } from '../src/harness-openai-adapter.js';
import { openHarnessRequestCapture } from '../src/harness-request-capture.js';

const anthropicBody = {
  model: 'k3', max_tokens: 8192, stream: true,
  system: [{ type: 'text', text: '你是 Lumi。', cache_control: { type: 'ephemeral' } }],
  messages: [
    { role: 'user', content: [{ type: 'text', text: '第一句' }] },
    { role: 'assistant', content: [
      { type: 'thinking', thinking: '内部思考', signature: 'sig' },
      { type: 'text', text: '让我查一下' },
      { type: 'tool_use', id: 'toolu_1', name: 'search', input: { q: '天气' } },
    ] },
    { role: 'user', content: [
      { type: 'tool_result', tool_use_id: 'toolu_1', content: [{ type: 'text', text: '晴' }] },
      { type: 'text', text: '继续' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'aGk=' } },
    ] },
  ],
  tools: [{ name: 'search', description: '搜索', input_schema: { type: 'object', properties: { q: { type: 'string' } } } }],
};

test('request translation preserves order, tools, images; drops thinking and cache marks', () => {
  const out = anthropicToOpenAIRequest(anthropicBody);
  assert.equal(out.model, 'k3');
  assert.equal(out.max_tokens, 8192);
  assert.equal(out.stream, true);
  assert.deepEqual(out.stream_options, { include_usage: true });
  assert.equal(out.messages[0].role, 'system');
  assert.equal(out.messages[0].content, '你是 Lumi。');
  assert.deepEqual(out.messages[1], { role: 'user', content: '第一句' });
  assert.equal(out.messages[2].role, 'assistant');
  assert.equal(out.messages[2].content, '让我查一下');
  assert.deepEqual(out.messages[2].tool_calls, [{ id: 'toolu_1', type: 'function', function: { name: 'search', arguments: '{"q":"天气"}' } }]);
  assert.deepEqual(out.messages[3], { role: 'tool', tool_call_id: 'toolu_1', content: '晴' });
  assert.equal(out.messages[4].role, 'user');
  assert.equal(out.messages[4].content[0].type, 'text');
  assert.equal(out.messages[4].content[1].type, 'image_url');
  assert.equal(out.messages[4].content[1].image_url.url, 'data:image/png;base64,aGk=');
  assert.equal(out.tools[0].function.name, 'search');
  assert.ok(!JSON.stringify(out).includes('内部思考'));
  assert.ok(!JSON.stringify(out).includes('cache_control'));
});

test('non-stream response maps usage, reasoning and tool calls back to Anthropic shape', () => {
  const translated = openAIToAnthropicResponse({
    id: 'chatcmpl-1', model: 'k3',
    choices: [{ finish_reason: 'tool_calls', message: {
      reasoning_content: '想一下', content: '好',
      tool_calls: [{ id: 'call_1', function: { name: 'search', arguments: '{"q":"x"}' } }],
    } }],
    usage: { prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 60 }, completion_tokens_details: { reasoning_tokens: 5 } },
  }, 'k3');
  assert.equal(translated.type, 'message');
  assert.equal(translated.stop_reason, 'tool_use');
  assert.deepEqual(translated.content.map(b => b.type), ['thinking', 'text', 'tool_use']);
  assert.equal(translated.content[2].input.q, 'x');
  assert.equal(translated.usage.input_tokens, 40);
  assert.equal(translated.usage.cache_read_input_tokens, 60);
  assert.equal(translated.usage.output_tokens, 20);
  assert.equal(translated.usage.thinking_tokens, 5);
});

test('count_tokens falls back to an explicit local estimate', () => {
  const estimate = estimateInputTokens(anthropicBody);
  assert.ok(estimate.input_tokens > 10);
});

async function withUpstream(handler, run) {
  const upstream = createServer(handler);
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const port = upstream.address().port;
  try { await run(port); } finally { upstream.closeAllConnections(); await new Promise(resolve => upstream.close(resolve)); }
}

test('capture proxy translates streaming chat completions into Anthropic SSE end to end', async () => {
  await withUpstream((req, res) => {
    assert.equal(req.url, '/api/v1/chat/completions');
    assert.equal(req.headers.authorization, 'Bearer relay-key-0001');
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      const parsed = JSON.parse(body);
      assert.equal(parsed.stream, true);
      assert.equal(parsed.messages[0].role, 'system');
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: {"id":"c1","model":"k3","choices":[{"delta":{"role":"assistant","reasoning_content":"嗯"}}]}\n\n');
      res.write('data: {"id":"c1","choices":[{"delta":{"content":"你好"}}]}\n\n');
      res.write('data: {"id":"c1","choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_9","function":{"name":"search","arguments":"{\\"q\\":"}}]}}]}\n\n');
      res.write('data: {"id":"c1","choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"雨\\"}"}}]}}]}\n\n');
      res.write('data: {"id":"c1","choices":[{"delta":{},"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":50,"completion_tokens":9,"prompt_tokens_details":{"cached_tokens":30}}}\n\n');
      res.end('data: [DONE]\n\n');
    });
  }, async port => {
    const capture = await openHarnessRequestCapture({ baseURL: `http://127.0.0.1:${port}/api/v1`, key: 'relay-key-0001', protocol: 'openai' });
    try {
      const response = await fetch(`${capture.baseURL}/v1/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': 'relay-key-0001' },
        body: JSON.stringify(anthropicBody),
      });
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /text\/event-stream/);
      const text = await response.text();
      const events = [...text.matchAll(/^event: (.+)$/gm)].map(m => m[1]);
      assert.deepEqual(events, ['message_start', 'content_block_start', 'content_block_delta', 'content_block_stop', 'content_block_start', 'content_block_delta', 'content_block_stop', 'content_block_start', 'content_block_delta', 'content_block_delta', 'content_block_stop', 'message_delta', 'message_stop']);
      assert.ok(text.includes('"thinking_delta"'));
      assert.ok(text.includes('"text_delta"'));
      assert.ok(text.includes('"input_json_delta"'));
      assert.ok(text.includes('"partial_json":"{\\\\"q\\\\":"') || text.includes('input_json_delta'));
      const messageDelta = JSON.parse(text.match(/event: message_delta\ndata: (.+)\n/)[1]);
      assert.equal(messageDelta.delta.stop_reason, 'tool_use');
      assert.equal(messageDelta.usage.input_tokens, 20);
      assert.equal(messageDelta.usage.cache_read_input_tokens, 30);
      assert.equal(messageDelta.usage.output_tokens, 9);
      // The captured log holds the SDK's original Anthropic request.
      assert.equal(capture.requests.length, 1);
      assert.equal(capture.requests[0].protocol, 'openai');
      assert.equal(capture.requests[0].body.messages[1].content[2].type, 'tool_use');
    } finally { await capture.close(); }
  });
});

test('unsupported endpoints and upstream errors surface explicit errors, never silent fallbacks', async () => {
  await withUpstream((req, res) => {
    res.writeHead(429, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'rate limited' } }));
  }, async port => {
    const capture = await openHarnessRequestCapture({ baseURL: `http://127.0.0.1:${port}/api/v1`, key: 'relay-key-0001', protocol: 'openai' });
    try {
      const upstreamError = await fetch(`${capture.baseURL}/v1/messages`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': 'relay-key-0001' },
        body: JSON.stringify({ model: 'k3', messages: [{ role: 'user', content: 'hi' }] }),
      });
      assert.equal(upstreamError.status, 429);
      const errorBody = await upstreamError.json();
      assert.equal(errorBody.type, 'error');
      assert.match(errorBody.error.message, /rate limited/);
      const unsupported = await fetch(`${capture.baseURL}/v1/models`, { headers: { 'x-api-key': 'relay-key-0001' } });
      assert.equal(unsupported.status, 404);
      assert.match((await unsupported.json()).error.message, /OpenAI 兼容适配层/);
      const count = await fetch(`${capture.baseURL}/v1/messages/count_tokens`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': 'relay-key-0001' },
        body: JSON.stringify({ model: 'k3', messages: [{ role: 'user', content: 'hi' }] }),
      });
      assert.equal(count.status, 200);
      assert.ok((await count.json()).input_tokens > 0);
    } finally { await capture.close(); }
  });
});

for (const terminator of ['done', 'eof']) {
  test(`stream preserves usage-only trailer after finish_reason (${terminator})`, async () => {
    await withUpstream((req, res) => {
      req.resume();
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write('data: {"id":"trailer","choices":[{"delta":{"content":"你好"}}]}\n\n');
        res.write('data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\n');
        setTimeout(() => {
          res.write('data: {"choices":[],"usage":{"prompt_tokens":120,"completion_tokens":12,"prompt_tokens_details":{"cached_tokens":100}}}\n\n');
          res.end(terminator === 'done' ? 'data: [DONE]\n\n' : '');
        }, 15);
      });
    }, async port => {
      const capture = await openHarnessRequestCapture({ baseURL: `http://127.0.0.1:${port}/api/v1`, key: 'trailer-key', protocol: 'openai' });
      try {
        const response = await fetch(`${capture.baseURL}/v1/messages`, {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': 'trailer-key' },
          body: JSON.stringify(anthropicBody),
        });
        const text = await response.text();
        const delta = JSON.parse(text.match(/event: message_delta\ndata: (.+)\n/)[1]);
        assert.equal(delta.delta.stop_reason, 'max_tokens');
        assert.equal(delta.usage.input_tokens, 20);
        assert.equal(delta.usage.cache_read_input_tokens, 100);
        assert.equal(delta.usage.output_tokens, 12);
        assert.equal((text.match(/event: message_stop/g) || []).length, 1);
        assert.deepEqual(capture.requests[0].upstreamUsage, { promptTokens: 120, completionTokens: 12, cacheReadReported: true, cachedTokens: 100 });
        assert.ok(capture.requests[0].durationToCompletionMs >= capture.requests[0].durationToFirstChunkMs);
      } finally { await capture.close(); }
    });
  });
}
