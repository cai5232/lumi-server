import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createCompactionMemory,buildCompactionMemoryReview,parseCompactionReview,selectCompactionMemories} from '../src/compaction-memory.js';
import {distillContextBatch} from '../src/context-summary.js';

const quote='我喜欢浅粉色，记住呀。\n🐈 我们约好了。';
function fixture(){
 const source={id:'u1',role:'user',createdAt:'2026-12-24T10:00:00Z',content:quote,segment:quote};
 const result={summary:'完整摘要',memoryReview:{status:'reviewed',candidates:[{message_id:'u1',quote}]}};
 const thread={id:'test',messages:[source],contextSummary:result.summary};
 thread.compactionMemoryReview=buildCompactionMemoryReview(thread,result,[source]);return thread;
}
async function journal(t,thread,write){
 const directory=await mkdtemp(join(tmpdir(),'lumi-memory-review-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 return {directory,store:createCompactionMemory({directory,readThread:async()=>thread,write})};
}
test('same paid request returns summary and memory judgment, without another model call',async()=>{
 let calls=0;
 const r=await distillContextBatch(async args=>{
  calls++;assert.match(args.messages[0].content,/compaction_memories/);
  assert.match(args.messages[1].content,/source_message_id:u1/);
  return {finishReason:'stop',content:`<context_summary>完整摘要</context_summary>\n<compaction_memories>${JSON.stringify([{message_id:'u1',quote}])}</compaction_memories>`};
 },{summary:'旧概要',chunk:'[source_message_id:u1]\n'+quote,reviewMemory:true});
 assert.equal(calls,1);assert.equal(r.summary,'完整摘要');assert.equal(r.memoryReview.candidates[0].quote,quote);
 for(const tail of ['', '<compaction_memories>bad json</compaction_memories>']){
  const parsed=parseCompactionReview('<context_summary>摘要仍完整</context_summary>'+tail);
  assert.equal(parsed.summary,'摘要仍完整');assert.notEqual(parsed.status,'reviewed');assert.deepEqual(parsed.candidates,[]);
 }
 assert.equal(parseCompactionReview('<context_summary>未完成').summary,null);
 assert.equal(parseCompactionReview('<context_summary>摘要</context_summary><compaction_memories>[]</compaction_memories>').status,'reviewed');
});
test('only exact original quotes from the consumed segment can be written',()=>{
 const source={id:'u',role:'user',content:quote+'未被压缩的后半段',segment:quote};
 const privateSource={id:'a',role:'assistant',content:'可见原话足够八个字<thinking>隐藏推理不能入库</thinking>',segment:'可见原话足够八个字<thinking>隐藏推理不能入库</thinking>'};
 const candidates=[{message_id:'u',quote},{message_id:'u',quote:'未被压缩的后半段'}, {message_id:'u',quote:'改写后的偏好浅粉色'}, {message_id:'no',quote}, {message_id:'a',quote:'隐藏推理不能入库'}, {message_id:'u',quote}];
 assert.deepEqual(selectCompactionMemories(candidates,[source,privateSource]).map(x=>x.quote),[quote]);
});
test('committed review writes verbatim and deduplicates simultaneous calls and restart',async t=>{
 const thread=fixture(),writes=[];const {store,directory}=await journal(t,thread,async content=>{writes.push(content);return true;});
 await Promise.all([store.flush('test'),store.flush('test')]);
 await createCompactionMemory({directory,readThread:async()=>thread,write:async c=>{writes.push(c);return true;}}).flush('test');
 assert.equal(writes.length,1);assert.ok(writes[0].endsWith(quote));assert.match(writes[0],/说话人：言言/);
 assert.ok(!writes[0].includes('完整摘要'));
 const files=await readdir(directory);assert.equal(files.length,2);
 const serialized=await Promise.all(files.map(f=>readFile(join(directory,f),'utf8')));assert.ok(serialized.some(s=>JSON.parse(s).status==='saved'));
});
test('only a committed current summary may write; fresh exclusions and context reset win',async t=>{
 for(const change of [thread=>{thread.contextSummary='已变更摘要';},thread=>{thread.contextExcludedMessageIDs=['u1'];},thread=>{thread.messages=[];},thread=>{thread.contextResetAt='2026-12-25T00:00:00Z';},thread=>{thread.messages[0].content='原文已被用户修改';}]){
  const thread=fixture();let writes=0;const {store}=await journal(t,thread,async()=>{writes++;return true;});change(thread);await store.flush('test');assert.equal(writes,0);
 }
});
test('uncertain network outcomes never repeat a write or the summary request',async t=>{
 const thread=fixture();let writes=0;const {store,directory}=await journal(t,thread,async()=>{writes++;throw Error('timeout after possible save');});
 assert.equal((await store.flush('test')).uncertain,1);
 const restart=createCompactionMemory({directory,readThread:async()=>thread,write:async()=>{writes++;return true;}});
 await restart.flush('test');assert.equal(writes,1);
});
test('normal chat memory writes and successful historical tools suppress duplicate entries',async t=>{
 const thread=fixture();let writes=0;const {store}=await journal(t,thread,async()=>{writes++;return true;});
 await store.noteExisting(quote);await store.flush('test');assert.equal(writes,0);
 const s=thread.messages[0];
 assert.deepEqual(selectCompactionMemories([{message_id:s.id,quote}],[{...s,toolCalls:[{name:'memory_write',succeeded:true,arguments:JSON.stringify({content:quote})}]}]),[]);
});

test('actual compaction stages memory until the fresh background summary commits',async t=>{
 const vm=await import('node:vm');
 const {contextSummaryMessages}=await import('../src/context-summary.js');
 const {requestInputTokens}=await import('../src/context-budget.js');
 const {userMessageTimeLabel}=await import('../src/user-message-timing.js');
 const source=await readFile(new URL('../src/index.js',import.meta.url),'utf8');
 const original={id:'live',contextSummary:'旧概要',messages:[{id:'u1',role:'user',createdAt:'2026-12-24T10:00:00Z',content:quote}]};
 let saved=structuredClone(original),modelCalls=0,writes=0;
 const directory=await mkdtemp(join(tmpdir(),'lumi-compaction-commit-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const store=createCompactionMemory({directory,readThread:async()=>saved,write:async text=>{writes++;assert.ok(text.endsWith(quote));return true;}});
 const context={console,URL,process:{env:{}},contextLimitTokens:380000,requestInputTokens,contextSummaryMessages,userMessageTimeLabel,
  historicalModelContent:x=>x,estimateTokens:x=>requestInputTokens({system:x})-1,buildCompactionMemoryReview,distillContextBatch,
  chatPersistenceQueues:new Map(),readThreads:async()=>({live:structuredClone(saved)}),saveThreads:async all=>{saved=structuredClone(all.live);},
  callModel:async args=>{modelCalls++;assert.equal(args.model,'selected-chat-model');assert.equal(args.singleAttempt,true);return {finishReason:'end_turn',content:'<context_summary>新摘要</context_summary><compaction_memories>'+JSON.stringify([{message_id:'u1',quote}])+'</compaction_memories>'};}};
 vm.createContext(context);
 const start=source.indexOf('function compactionMessageBody('),end=source.indexOf('\nconst backgroundCompactionJobs',start);
 vm.runInContext(source.slice(start,end),context);
 const commitStart=source.indexOf('async function commitBackgroundCompaction('),commitEnd=source.indexOf('\nfunction scheduleBackgroundCompaction(',commitStart);
 vm.runInContext(source.slice(commitStart,commitEnd),context);
 const snapshot=structuredClone(original);
 assert.equal(await context.compactContext(snapshot,{olderMessages:snapshot.messages},{model:'selected-chat-model',customProvider:{}}),true);
 assert.equal(modelCalls,1);assert.equal(writes,0);
 assert.equal(await store.flush('live',snapshot.compactionMemoryReview),null,'uncommitted review cannot write');
 saved.contextSummary='用户在压缩期间更改了概要';
 assert.equal(await context.commitBackgroundCompaction('live','旧概要','',0,snapshot),false);
 assert.equal(writes,0);
 saved=structuredClone(original);
 assert.equal(await context.commitBackgroundCompaction('live','旧概要','',0,snapshot),true);
 await store.flush('live',snapshot.compactionMemoryReview);
 assert.equal(writes,1);assert.equal(modelCalls,1);assert.equal(saved.contextSummary,'新摘要');assert.deepEqual(saved.messages,original.messages);
 assert.ok(!saved.contextSummary.includes('compaction_memories'));
});

test('two journal instances atomically claim a quote only once',async t=>{
 const thread=fixture();let writes=0;
 const {store,directory}=await journal(t,thread,async()=>{writes++;return true;});
 const other=createCompactionMemory({directory,readThread:async()=>thread,write:async()=>{writes++;return true;}});
 await Promise.all([store.flush('test'),other.flush('test')]);assert.equal(writes,1);
});
