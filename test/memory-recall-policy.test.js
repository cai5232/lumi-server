import test from 'node:test';
import assert from 'node:assert/strict';
import { planMemoryRecall, selectMemoryAdditions } from '../src/memory-recall-policy.js';
import { memoryHighlightsForInput } from '../src/memory-highlights.js';

test('long or self-contained short queries do not inherit unrelated topics', () => {
  const history = [{ role: 'user', content: '上次讨论了厨房和做饭' }];
  for (const latest of ['生日', '我想找上个月我们去公园散步时记下的那件事情']) {
    assert.equal(planMemoryRecall({latest, history}).query, latest);
  }
  assert.equal(planMemoryRecall({latest:'好的！', history}).query, '');
  assert.equal(planMemoryRecall({latest:'好的！', proactive:true}).query, '好的！');
});

test('anaphoric follow-up uses only one real preceding user topic', () => {
  const history = [{id:'1',role:'user',content:'老话题'}, {id:'2',role:'user',content:'我们那次去海边'}, {id:'3',role:'assistant',content:'系统工具资料'}, {id:'4',role:'user',content:'那个呢'}];
  assert.deepEqual(planMemoryRecall({latest:'那个呢',history,currentMessageId:'4'}), {query:'那个呢\n我们那次去海边',followUp:true});
});

test('dedup checks complete exact originals and preserves spelling, whitespace and emoji', () => {
  const original = '我说的原话\n  第二行 🐈';
  assert.deepEqual(selectMemoryAdditions([original,original,'另一条'], [{content:`<core_memories>\n- ${original}\n</core_memories>`}]), ['另一条']);
  assert.deepEqual(selectMemoryAdditions([original], [{content:'我说的原话 第二行 🐈'}]), [original]);
  assert.deepEqual(selectMemoryAdditions([original], [{content:'我说的原话\n'}, {content:'  第二行 🐈'}]), [original]);
  const long = '同一段开头'.repeat(30);
  assert.deepEqual(selectMemoryAdditions([long+'不同结尾'], [{content:long+'旧结尾'}]), [long+'不同结尾']);
});

test('compaction/eviction permits reinjection without cross-thread or time suppression', () => {
  const memory = '完整的记忆原话';
  const prior = [{role:'user',content:`旧请求\n${memory}`}];
  const before = structuredClone(prior);
  assert.deepEqual(selectMemoryAdditions([memory], prior), []);
  assert.deepEqual(prior, before);
  assert.deepEqual(selectMemoryAdditions([memory], [{content:'压缩摘要：去过海边'}]), [memory]);
  assert.deepEqual(selectMemoryAdditions([memory], []), [memory]);
});

test('receipt contains only this turn additions, never falsely reports a suppressed memory', () => {
  const memories = selectMemoryAdditions(['已在历史原文','本轮新原文'], [{content:'已在历史原文'}]);
  const requestContent = `<core_memories>\n${memories.map(m=>'- '+m).join('\n')}\n</core_memories>`;
  assert.deepEqual(memoryHighlightsForInput({requestContent,memories}).map(m=>m.text), ['本轮新原文']);
});
