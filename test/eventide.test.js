import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEventideStore,eventideTools} from '../src/eventide.js';
import {visibleResponse} from '../src/visible-response.js';

test('real upstream engine persists, advances time, clamps settlement and deduplicates retries across restart',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'eventide-test-')),path=join(dir,'state.json');
 const context={now:'2026-12-02T12:00:00Z',threadId:'default',lastUserAt:'2026-12-02T11:59:00Z'};
 try {
  const store=createEventideStore(path),initial=await store.tick(context);
  assert.equal(initial.enabled,true);assert.match(initial.card,/<ephemeral_state/);
  const settlement={settlement_reason:'合成测试互动',settlement_result:'continued',ejaculated:false,...Object.fromEntries(Object.keys(initial.payload).map(k=>[k+'_delta',0])),heat_delta:99};
  const applied=await store.run('settle',{operation_id:'test-1',settlement},context);
  assert.ok(applied.payload.heat.value-initial.payload.heat.value<=4,'upstream caps ordinary interaction deltas');
  const persisted=await readFile(path,'utf8');
  const duplicate=await createEventideStore(path).run('settle',{operation_id:'test-1',settlement},context);
  assert.equal(duplicate.deduplicated,true);assert.deepEqual(duplicate.payload,applied.payload);assert.equal(await readFile(path,'utf8'),persisted);
  await assert.rejects(store.run('cycle',{operation_id:'bad',cycle_key:'not-real'},context));assert.equal(await readFile(path,'utf8'),persisted);
  await assert.rejects(store.run('settle',{settlement},context),/operation_id_required/);
  const advanced=await store.tick({...context,now:'2026-12-04T12:00:00Z'});
  assert.ok(advanced.card);assert.notEqual(await readFile(path,'utf8'),persisted);
  assert.equal(JSON.parse(await readFile(path,'utf8')).lastUserAt,context.lastUserAt);
  await writeFile(path,'invalid-json');await assert.rejects(store.tick(context));assert.equal(await readFile(path,'utf8'),'invalid-json','corrupt state fails closed');
 } finally {await rm(dir,{recursive:true,force:true});}
});
test('optional disable does not spawn Python or write state; internal cards stay hidden',async()=>{
 assert.deepEqual(await createEventideStore('/not-used',{enabled:false}).tick(),{enabled:false,card:''});
 assert.equal(eventideTools.length,1);assert.ok(eventideTools[0].inputSchema.properties.action.enum.includes('settle'));
 assert.equal(visibleResponse('你好<ephemeral_state kind="body_cycle">内部状态</ephemeral_state>呀'),'你好呀');
});
