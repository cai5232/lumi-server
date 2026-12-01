import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prepareCleanCompaction,cleanSummaryMessages,failureContextResetAt,createManualCompactionJobs} from '../src/manual-context-compaction.js';

test('clean compaction excludes visual-only messages and rejected originals without mutating the archive',()=>{
 const at='2026-12-01T00:00:00Z';
 const events=[{id:'e',threadId:'one',requestId:'r',requestedAt:at,status:400,error:'high risk request rejected',message:'被拦截的完整原话内容'}];
 const original={id:'one',contextSummary:'重要约定\n被拦截的完整原话内容\n情感原话保留',contextExcludedMessageIDs:['already'],messages:[
  {id:'image',role:'user',content:'（发送了图片）',modelImageIDs:['image1'],imageAttachmentCount:1,captionProvided:false},
  {id:'caption',role:'user',content:'窗外很美',modelImageIDs:['image2'],imageAttachmentCount:1,captionProvided:true},
  {id:'blocked',role:'user',requestId:'r',content:'被拦截的完整原话内容'},
  {id:'unrelated',role:'user',requestId:'unrelated',content:'被拦截的完整原话内容'},
  {id:'normal',role:'assistant',content:'原话',modelContent:'private cached context',toolCalls:[{image:'old'}]}]};
 const saved=JSON.stringify(original);const {thread,counts}=prepareCleanCompaction(original,events,'2026-12-01T01:00:00Z');
 assert.equal(JSON.stringify(original),saved);assert.deepEqual(counts,{imageMessages:2,blockedMessages:1,failureGroups:1});
 assert.ok(thread.contextExcludedMessageIDs.includes('image'));assert.ok(thread.contextExcludedMessageIDs.includes('blocked'));assert.ok(!thread.contextExcludedMessageIDs.includes('caption'));assert.ok(!thread.contextExcludedMessageIDs.includes('unrelated'));
 assert.equal(thread.contextSummary,'重要约定\n情感原话保留');
 const clean=cleanSummaryMessages(original.messages);assert.ok(clean.every(m=>!m.modelImageIDs.length&&!m.images.length&&!m.toolCalls.length&&m.modelContent===undefined));assert.equal(clean[1].content,'窗外很美');
 assert.equal(failureContextResetAt(thread),'2026-12-01T01:00:00Z');
});

test('manual jobs persist idempotency and never replay a paid operation after restart',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'lumi-manual-window-'));let calls=0,release;const wait=new Promise(r=>release=r);
 try {
  const jobs=createManualCompactionJobs(dir);
  await jobs.start('one','test-1234',async()=>{calls++;await wait;return {ok:true};});
  await jobs.start('one','test-1234',async()=>{calls++;});assert.equal(calls,1);
  const restarted=createManualCompactionJobs(dir);assert.equal((await restarted.read('one','test-1234')).status,'interrupted');
  assert.equal((await restarted.start('one','test-1234',async()=>{calls++;})).status,'interrupted');assert.equal(calls,1);
  release();let state;
  for(let i=0;i<50;i++){state=await jobs.read('one','test-1234');if(state.status==='completed')break;await new Promise(r=>setTimeout(r,5));}
  assert.equal(state.status,'completed');assert.equal((await restarted.read('one','test-1234')).status,'completed');
 } finally {release();await rm(dir,{recursive:true,force:true});}
});
