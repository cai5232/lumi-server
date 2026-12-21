import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryHighlightsForInput } from '../src/memory-highlights.js';
import { renderAssocContext } from '../src/assoc-recall.js';

test('receipt shows every delivered memory verbatim and excludes retrieved but undelivered sources', () => {
  const memories = Array.from({ length: 8 }, (_, i) => `原文${i}\n🐈` + '长记忆'.repeat(250));
  const input = `<core_memories source="memory_core">\n${memories.map(m => '- ' + m).join('\n')}\n</core_memories>`;
  const result = memoryHighlightsForInput({ requestContent: input, memories });
  assert.equal(result.length, 8);
  assert.deepEqual(result.map(r => r.text), memories);
  assert.deepEqual(memoryHighlightsForInput({ requestContent: '模板未注入记忆', memories }), []);
});

test('association receipt is the actual delivered window, not the larger original archive', () => {
  const item = {candidate_id:'c',event_id:'e',evidence_version:1,selection_token:'s',use:'mention',date:'2026-12-21',excerpt:'蛋糕',source_window:'前文'.repeat(150)+'蛋糕'+'后文'.repeat(300)};
  const assocBlock = renderAssocContext(item);
  assert.ok(assocBlock.length < item.source_window.length);
  const result = memoryHighlightsForInput({ requestContent: assocBlock, assocBlock, assocItem: item });
  assert.equal(result[0].text, assocBlock);
  assert.deepEqual(memoryHighlightsForInput({ requestContent: '', assocBlock, assocItem:item }), []);
  assert.equal(item.source_window, '前文'.repeat(150)+'蛋糕'+'后文'.repeat(300));
});

test('photo receipt matches the exact escaped external evidence included on the wire', () => {
  const photoText = '旧照片\n用户原话："第二张" <data> 🐈';
  const encoded = JSON.stringify(photoText).replaceAll('<', '\\u003c');
  const requestContent = `<visual_memory>外部资料\n${encoded}\n</visual_memory>`;
  assert.deepEqual(memoryHighlightsForInput({ requestContent, photoText }), [{ source:'photo',text:encoded }]);
  assert.deepEqual(memoryHighlightsForInput({ requestContent:'', photoText }), []);
});
