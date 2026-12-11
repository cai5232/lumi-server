import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

// assoc-recall.js 在 import 时读取环境变量，必须先设再动态导入
process.env.LUMI_ASSOC_TOKEN = 'test-token';
process.env.LUMI_ASSOC_URL = 'http://127.0.0.1:1'; // 默认指向不可达地址，验证 fail-open

const mod = await import('../src/assoc-recall.js');
const { assocQuiet, assocRecallIntent, buildAssocScope, assocContextText, renderAssocContext, assocSelectForTurn, assocSettle, assocPrepareAfterTurn, assocEnabled } = mod;

test('enabled with token', () => { assert.equal(assocEnabled, true); });

test('quiet markers disable a turn', () => {
  assert.equal(assocQuiet('你先让我缓缓'), true);
  assert.equal(assocQuiet('先别打断我'), true);
  assert.equal(assocQuiet('今天想吃蛋糕'), false);
  assert.equal(assocQuiet(''), false);
});

test('recall intent detection', () => {
  assert.equal(assocRecallIntent('你还记得上次那个蛋糕吗'), true);
  assert.equal(assocRecallIntent('今天天气不错'), false);
});

test('buildAssocScope: ancestry last 4, assistant ids last 6, content required', () => {
  const thread = { id: 't1' };
  const rows = [];
  for (let i = 0; i < 10; i++) {
    rows.push({ id: `u${i}`, role: 'user', content: `问${i}` });
    rows.push({ id: `a${i}`, role: 'assistant', content: `答${i}` });
  }
  rows.push({ id: 'aEmpty', role: 'assistant', content: '   ' }); // 空回复不算
  const scope = buildAssocScope(thread, rows, 'uNew', { basisAssistantId: 'a9' });
  assert.equal(scope.session_id, 't1');
  assert.equal(scope.branch_id, 't1');
  assert.equal(scope.user_message_id, 'uNew');
  assert.equal(scope.message_version, 'uNew');
  assert.ok(scope.request_id);
  assert.equal(scope.basis_assistant_message_id, 'a9');
  assert.deepEqual(scope.active_path_ancestry, ['a8', 'u9', 'a9', 'aEmpty']);
  assert.equal(scope.last_assistant_ids.length, 6);
  assert.equal(scope.last_assistant_ids.at(-1), 'a9');
  assert.ok(!scope.last_assistant_ids.includes('aEmpty'));
});

test('assocContextText: role prefix, user/assistant only, trimming', () => {
  const rows = [
    { role: 'system', content: 'skip' },
    { role: 'user', content: '  你好  ' },
    { role: 'assistant', content: '你好呀' },
    { role: 'user', content: '' },
  ];
  assert.equal(assocContextText(rows), 'user: 你好\nassistant: 你好呀');
});

const ITEM = {
  candidate_id: 'c1', event_id: 'e1', evidence_version: 'v1',
  selection_token: 'tok', use: 'mention', date: '2026-10-22',
  excerpt: '蛋糕预算130',
  source_window: '言言今年生日过得不好：被人忽悠去武汉，拍照拍得很随便，蛋糕摔了一口没吃。10月31日在家的100天纪念蛋糕她想要DQ的巧克力冰淇淋蛋糕（蛋糕预算130，礼物70）。',
  plan_state: 'unknown', outcome_state: 'unknown', plan_quote: '', outcome_quote: ''
};

test('render mention: window around quote with stamp', () => {
  const out = renderAssocContext(ITEM, []);
  assert.ok(out.includes('[联想回忆 · 2026-10-22 · 已核对存档]'));
  assert.ok(out.includes('蛋糕预算130'));
  assert.ok(out.includes('这轮已经查过。'));
});

test('render dedup: direct hit on same quote wins', () => {
  assert.equal(renderAssocContext(ITEM, ['她说蛋糕预算130，礼物70。']), '');
});

test('render understand: mood note only', () => {
  const out = renderAssocContext({ ...ITEM, use: 'understand' }, []);
  assert.equal(out, '（这轮留意对方当下的处境，顺着对方的话回应即可。）');
});

test('render rejects invalid items', () => {
  assert.equal(renderAssocContext(null, []), '');
  assert.equal(renderAssocContext({ ...ITEM, selection_token: '' }, []), '');
  assert.equal(renderAssocContext({ ...ITEM, excerpt: '不在原文里的话' }, []), '');
  assert.equal(renderAssocContext({ ...ITEM, use: 'bogus' }, []), '');
});

test('render planned with outcome lines', () => {
  const out = renderAssocContext({ ...ITEM, plan_state: 'planned', plan_quote: '周五准备去爬山', outcome_state: 'cancelled', outcome_quote: '后来下雨没去成' }, []);
  assert.ok(out.includes('当时的计划：周五准备去爬山'));
  assert.ok(out.includes('已取消，后续原文：后来下雨没去成'));
});

async function withMockAssoc(handler, fn) {
  const server = createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  process.env.LUMI_ASSOC_URL = `http://127.0.0.1:${port}`;
  // 模块内的 URL 是 import 时读的，这里通过重新导入拿到新地址
  const fresh = await import(`../src/assoc-recall.js?mock=${port}`);
  try { await fn(fresh, port); } finally { await new Promise((r) => server.close(r)); }
}

test('select returns valid item from shortlist endpoint', async () => {
  await withMockAssoc((req, res) => {
    let body = '';
    req.on('data', (c) => body += c);
    req.on('end', () => {
      const parsed = JSON.parse(body);
      assert.equal(req.headers['x-assoc-token'], 'test-token');
      if (req.url === '/assoc_select') {
        assert.equal(parsed.schema_version, 'assoc.v1');
        assert.ok(parsed.scope.session_id);
        res.end(JSON.stringify({ schema_version: 'assoc.v1', status: 'ok', selected: ITEM }));
      } else {
        res.end(JSON.stringify({ schema_version: 'assoc.v1', status: 'ok', selected: null }));
      }
    });
  }, async (fresh) => {
    const result = await fresh.assocSelectForTurn({
      thread: { id: 't1' }, rows: [{ id: 'u1', role: 'user', content: 'hi' }],
      userMessageId: 'u1', latest: '今天聊点什么', contextText: 'user: hi', recallIntent: false
    });
    assert.equal(result.item.event_id, 'e1');
    assert.equal(result.scope.session_id, 't1');
  });
});

test('recall intent also fires the query endpoint', async () => {
  const seen = [];
  await withMockAssoc((req, res) => {
    let body = '';
    req.on('data', (c) => body += c);
    req.on('end', () => {
      seen.push(req.url);
      res.end(JSON.stringify({ schema_version: 'assoc.v1', status: 'ok', selected: null }));
    });
  }, async (fresh) => {
    const result = await fresh.assocSelectForTurn({
      thread: { id: 't1' }, rows: [{ id: 'u1', role: 'user', content: 'hi' }],
      userMessageId: 'u1', latest: '你还记得上次吗', contextText: 'user: hi', recallIntent: true
    });
    assert.deepEqual(result, { scope: result.scope, item: null });
    assert.ok(seen.includes('/assoc_select') && seen.includes('/assoc_query'));
  });
});

test('fail-open: unreachable server yields null item, no throw', async () => {
  const result = await assocSelectForTurn({
    thread: { id: 't1' }, rows: [], userMessageId: 'u1', latest: '测试', contextText: '', recallIntent: true
  });
  assert.deepEqual(result.item, null);
});

test('settle posts token + item + texts; prepare posts basis', async () => {
  const seen = [];
  await withMockAssoc((req, res) => {
    let body = '';
    req.on('data', (c) => body += c);
    req.on('end', () => {
      seen.push({ url: req.url, body: JSON.parse(body) });
      res.end(JSON.stringify({ schema_version: 'assoc.v1', status: 'ok' }));
    });
  }, async (fresh) => {
    const scope = fresh.buildAssocScope({ id: 't1' }, [{ id: 'a1', role: 'assistant', content: 'x' }], 'u1');
    await fresh.assocSettle({ scope, item: ITEM, assistantMessageId: 'a2', userText: '想吃蛋糕', response: '上次的DQ蛋糕…' });
    await fresh.assocPrepareAfterTurn({ thread: { id: 't1' }, rows: [{ id: 'a2', role: 'assistant', content: '答' }], userMessageId: 'u1', assistantMessageId: 'a2', contextText: 'user: 问' });
    const finish = seen.find((s) => s.url === '/assoc_finish');
    const prepare = seen.find((s) => s.url === '/assoc_prepare');
    assert.equal(finish.body.selection_token, 'tok');
    assert.equal(finish.body.assistant_message_id, 'a2');
    assert.equal(finish.body.item.use, 'mention');
    assert.ok(finish.body.response.includes('DQ'));
    assert.equal(prepare.body.scope.basis_assistant_message_id, 'a2');
    assert.ok(prepare.body.context_text);
  });
});

test('settle without token is a no-op', async () => {
  await assocSettle({ scope: {}, item: { ...ITEM, selection_token: '' }, assistantMessageId: 'a2', userText: 'x', response: 'y' });
});
