import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createCompactionMemory,buildCompactionMemoryReview,parseCompactionReview,selectCompactionMemories} from '../src/compaction-memory.js';
import {distillContextBatch} from '../src/context-summary.js';

function fixture(){
 const messages=[{id:'u1',role:'user',content:'我喜欢浅粉色。',createdAt:'2026-12-24T10:00:00Z'},{id:'u2',role:'user',content:'灰色我不太喜欢。'}];
 const content='言言偏爱浅粉色，比较不喜欢灰色。';
 const candidate={content,source_ids:['u1','u2']};
 const thread={id:'test',messages,contextSummary:'摘要'};
 thread.compactionMemoryReview=buildCompactionMemoryReview(thread,{summary:'摘要',memoryReview:{status:'reviewed',candidates:[candidate]}},messages.map(m=>({...m,segment:m.content})));
 return {thread,candidate};
}
test('one model call can produce a synthesized memory from multiple messages',async()=>{
 let calls=0;const {thread,candidate}=fixture();
 const result=await distillContextBatch(async()=>{calls++;return {finishReason:'stop',content:'<context_summary>摘要</context_summary><compaction_memories>'+JSON.stringify([candidate])+'</compaction_memories>'};},{summary:'',chunk:'聊天',reviewMemory:true});
 assert.equal(calls,1);assert.deepEqual(result.memoryReview.candidates,[candidate]);
 assert.equal(thread.compactionMemoryReview.candidates[0].content,candidate.content);
 assert.equal(parseCompactionReview('<context_summary>摘要</context_summary>').status,'missing_review');
});
test('reject unknown, failed and excluded sources',()=>{
 const {thread,candidate}=fixture();const sources=thread.messages.map(m=>({...m,segment:m.content}));
 assert.equal(selectCompactionMemories([{...candidate,source_ids:['missing']}],sources).length,0);
 assert.equal(selectCompactionMemories([candidate],sources.map(m=>({...m,status:'failed'}))).length,0);
 thread.contextExcludedMessageIDs=['u1'];
 assert.equal(buildCompactionMemoryReview(thread,{summary:'摘要',memoryReview:{status:'reviewed',candidates:[candidate]}},sources).candidates.length,0);
});
test('write synthesized content once after commit, honor exclusions and uncertain outcomes',async t=>{
 const {thread,candidate}=fixture();const directory=await mkdtemp(join(tmpdir(),'lumi-summary-memory-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const writes=[];const store=createCompactionMemory({directory,readThread:async()=>thread,write:async c=>{writes.push(c);return true;}});
 await store.flush('test');await store.flush('test');
 assert.equal(writes.length,1);assert.ok(writes[0].endsWith(candidate.content));
 thread.contextExcludedMessageIDs=['u2'];assert.equal((await store.flush('test')).excluded,1);
 thread.contextSummary='changed';assert.equal(await store.flush('test'),null);
});
