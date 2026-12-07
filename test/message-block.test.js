import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { createMessageBlockStore, createMessageBlockRoute } from '../src/message-block.js';

async function fixture(run) {
  const dir = await mkdtemp(join(tmpdir(), 'lumi-message-block-'));
  let time = Date.parse('2026-12-07T10:00:00Z');
  const store = createMessageBlockStore(dir, () => time);
  try { await run(store, dir, value => { time = Date.parse(value); }); }
  finally { await rm(dir, { recursive: true, force: true }); }
}

test('blocking persists per chat, toggles idempotently, and suppresses old messages after unblock', () => fixture(async (store, dir, at) => {
  assert.deepEqual(await store.status('default'), { blocked: false, updatedAt: null });
  assert.equal(await store.context('default'), '');
  await store.set('default', true);
  at('2026-12-07T10:05:00Z');
  await store.set('default', true);
  assert.equal(await store.suppresses('default'), true);
  assert.equal(await store.suppresses('other'), false);
  for (const options of [{kind:'incoming_call'}, {voip:true}, {background:true}]) assert.equal(await store.suppresses('default', options), false);
  assert.match(await store.context('default'), /你被拉黑了，我不会收到你的消息，当然，你也可以尝试别的方法联系言言/);
  at('2026-12-07T10:10:00Z');
  await store.set('default', false);
  const restored = createMessageBlockStore(dir);
  assert.equal((await restored.status('default')).blocked, false);
  assert.equal(await restored.suppresses('default', {createdAt:'2026-12-07T10:06:00Z'}), true);
  assert.equal(await restored.suppresses('default', {createdAt:'2026-12-07T09:59:00Z'}), false);
  assert.equal(await restored.suppresses('default', {createdAt:'2026-12-07T10:11:00Z'}), false);
  assert.match(await restored.context('default'), /已解除拉黑/);
  const saved = JSON.parse(await readFile(join(dir,'message-block.json')));
  assert.equal(saved.threads.default.intervals.length, 1);
  await assert.rejects(store.set('default', 'true'), /invalid_blocked/);
}));

test('concurrent toggles serialize, preserve independent chats and multiple blocked intervals', () => fixture(async (store, dir, at) => {
  await Promise.all([store.set('a',true),store.set('b',true),store.set('a',false)]);
  assert.equal((await store.status('a')).blocked,false);
  assert.equal((await store.status('b')).blocked,true);
  at('2026-12-07T11:00:00Z'); await store.set('a',true);
  at('2026-12-07T12:00:00Z'); await store.set('a',false);
  const restored=createMessageBlockStore(dir);
  assert.equal(await restored.suppresses('a',{createdAt:'2026-12-07T11:30:00Z'}),true);
  assert.equal(await restored.suppresses('a',{createdAt:'2026-12-07T10:30:00Z'}),false);
}));

test('API authenticates reads and writes, validates strict boolean, and never changes state on invalid requests', () => fixture(async store => {
  const replies=[];
  const route=createMessageBlockRoute(store, {authorized:req=>req.auth,send:(_res,status,body)=>replies.push({status,body}),readJSON:async req=>req.body});
  const url=new URL('https://example.test/v1/chats/default/message-block');
  assert.equal(await route({method:'PUT',auth:false,body:{blocked:true}},null,url),true);
  assert.equal(replies.at(-1).status,401);
  await route({method:'PUT',auth:true,body:{blocked:'true'}},null,url);
  assert.equal(replies.at(-1).status,400);
  assert.equal((await store.status('default')).blocked,false);
  await route({method:'PUT',auth:true,body:{blocked:true}},null,url);
  assert.equal(replies.at(-1).body.blocked,true);
  await route({method:'GET',auth:true},null,url);
  assert.equal(replies.at(-1).body.blocked,true);
  await route({method:'PUT',auth:true,body:{blocked:false}},null,url);
  assert.equal(replies.at(-1).body.blocked,false);
  assert.equal(await route({auth:true},null,new URL('https://example.test/unrelated')),false);
}));

test('actual APNs entry stops blocked alerts before transport; calls and background sync retain their path', () => fixture(async messageBlocks => {
  const source=await readFile(new URL('../src/index.js',import.meta.url),'utf8');
  const start=source.indexOf('async function sendAPNs(');
  const end=source.indexOf('\nlet nextAlarmPushAt',start);
  const sendAPNs=vm.runInNewContext(`(${source.slice(start,end).trim()})`, {
    messageBlocks,
    notificationIdentity:{sender:async()=>{throw new Error('transport reached');}},
    readThreads:async()=>({}),
    apnsBearerToken:()=>{throw new Error('transport reached');}
  });
  const device={threadId:'default',environment:'sandbox'};
  await messageBlocks.set('default',true);
  assert.equal((await sendAPNs(device,'hello')).suppressed,true);
  for(const args of [[{kind:'incoming_call'},false,false],[{},true,false],[{},false,true]]) {
    await assert.rejects(sendAPNs(device,'hello',...args),/transport reached/);
  }
  await messageBlocks.set('default',false);
  await assert.rejects(sendAPNs(device,'hello'),/transport reached/);
}));
