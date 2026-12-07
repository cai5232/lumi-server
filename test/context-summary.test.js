import test from "node:test";
import assert from "node:assert/strict";
import { extractCompleteContextSummary, isNormalModelCompletion } from "../src/context-summary.js";

test("accepts only complete non-empty context summaries", () => {
  assert.equal(extractCompleteContextSummary("<context_summary>fact</context_summary>"), "fact");
  assert.equal(extractCompleteContextSummary("  <context_summary version=\"1\"> fact  </context_summary>  "), "fact");
  assert.equal(extractCompleteContextSummary("<context_summary></context_summary>"), null);
  assert.equal(extractCompleteContextSummary("<context_summary>truncated"), null);
  assert.equal(extractCompleteContextSummary("prefix <context_summary>fact</context_summary>"), null);
});

test("recognizes normal completion reasons and rejects truncation", () => {
  for (const reason of ["stop", "STOP", "end_turn", "stop_sequence", "completed"]) {
    assert.equal(isNormalModelCompletion(reason), true, reason);
  }
  for (const reason of ["length", "max_tokens", "pause_turn", "unknown", "", null]) {
    assert.equal(isNormalModelCompletion(reason), false, String(reason));
  }
});

test('invalid summaries never trigger a second model request', async () => {
  const { distillContextBatch } = await import('../src/context-summary.js');
  const input = { summary: 'old facts', chunk: 'new facts', model: 'selected', customProvider: {}, maxOutputTokens: 8192 };
  const failures = [
    { result: { content: '<context_summary>unfinished', finishReason: 'end_turn' }, error: /incomplete/ },
    { result: { content: '<context_summary>truncated', finishReason: 'max_tokens' }, error: /max_tokens/ },
    { thrown: Error('quota'), error: /quota/ },
    { thrown: Object.assign(Error('empty'), { code: 'empty_model_response' }), error: /empty/ }
  ];
  for (const { result, thrown, error } of failures) {
    let calls = 0;
    await assert.rejects(distillContextBatch(async () => {
      calls++;
      if (thrown) throw thrown;
      return result;
    }, input), error);
    assert.equal(calls, 1);
  }
});

test('manual clean summary uses task instructions and exact input data without chat persona or feature tools', async()=>{
 const {distillContextBatch,contextSummaryMessages}=await import('../src/context-summary.js');
 const {promptText}=await import('../src/prompt-files.js');
 const summary='已有情感概要原文',chunk='<言言>历史原话保持不变</言言>';let calls=0;
 await distillContextBatch(async args=>{
  calls++;
  assert.equal(args.messages[0].content,promptText('compaction'));
  assert.equal(args.messages[1].content,contextSummaryMessages(summary,chunk)[1].content);
  assert.equal(args.taskPersona,'');assert.equal(args.disableBusinessTools,true);assert.equal(args.harnessEffort,'low');
  return {content:'<context_summary>完整概要</context_summary>',finishReason:'end_turn'};
 },{summary,chunk,model:'k3',customProvider:{runtime:'kimi-harness'},disableBusinessTools:true,harnessEffort:'low'});
 assert.equal(calls,1);
});
