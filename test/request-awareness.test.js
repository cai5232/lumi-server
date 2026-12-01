import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { RequestFailureStore, incrementalFailureDelivery } from "../src/request-awareness.js";

test("keep the most recent distinct sends prominent and surface quoted older messages", async () => {
  const directory = await mkdtemp(join(tmpdir(), "lumi-request-awareness-"));
  try {
    const store = new RequestFailureStore(join(directory, "failures.json"));
    const threadId = "default";
    const now = Date.UTC(2026, 10, 20, 6);
    const older = Array.from({ length: 45 }, (_, i) => {
      const at = new Date(Date.UTC(2026, 10, 20, 4, i)).toISOString();
      return { threadId, requestId: "old-" + i, source: "server", message: "较早发送的消息 " + i,
        error: "连接失败", requestedAt: at, failedAt: at };
    });
    await store.recordAll(older);
    await store.acknowledge(threadId, (await store.read()).map(event => event.id));
    await store.recordAll([
      { threadId, requestId: "send-a", source: "server", message: "第一次没发成", error: "服务端 502",
        requestedAt: "2026-11-20T05:34:10Z", failedAt: "2026-11-20T05:36:00Z" },
      { threadId, requestId: "send-a", source: "client", message: "第一次没发成", error: "手机提示生成失败",
        requestedAt: "2026-11-20T05:34:10Z", failedAt: "2026-11-20T05:36:00Z" },
      { threadId, requestId: "send-b", source: "server", message: "第二次没发成", error: "线路超时",
        requestedAt: "2026-11-20T05:35:14Z", failedAt: "2026-11-20T05:35:14Z" }
    ]);
    const regular = await store.timeline(threadId, null, { userInput: "接着说", now });
    assert.equal(regular.length, 2);
    assert.match(regular[0].content, /第一次没发成.*服务端 502.*手机提示生成失败/);
    assert.match(regular[1].content, /第二次没发成/);
    assert.equal(regular[0].ids.length, 2);
    const question = await store.timeline(threadId, null, { userInput: "「较早发送的消息 0」是什么报错？", now });
    assert.match(question[0].content, /较早发送的消息 0/);
    assert.match(question.at(-1).content, /第二次没发成/);
    await store.acknowledge(threadId, question.flatMap(entry => entry.ids));
    const restarted = new RequestFailureStore(store.path);
    const afterExpiry = await restarted.timeline(threadId, null, { now: now + 48 * 60 * 60_000 });
    assert.deepEqual(afterExpiry, question.map(entry => ({ ...entry, ids: [] })));
    const compacted = await restarted.timeline(threadId, null, {
      now: now + 48 * 60 * 60_000, historyStart: regular[1].at, compacted: true
    });
    assert.deepEqual(compacted, [{ ...regular[1], ids: [] }]);
    assert.deepEqual(await store.timeline(threadId, "2026-11-20T05:40:00Z", { now }), []);
    const archived = await store.read();
    assert.equal(archived.length, 48);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});


test("incremental SDK delivery recovers recent legacy acknowledgements once and bounds the payload", async () => {
 const directory=await mkdtemp(join(tmpdir(),'lumi-sdk-failures-'));
 try {
  const store=new RequestFailureStore(join(directory,'failures.json')), now=Date.now();
  const old=new Date(now-3*86400000).toISOString(), recent=new Date(now-1000).toISOString();
  await store.recordAll([{threadId:'default',requestId:'legacy-old',source:'server',message:'很旧的错误',error:'HTTP 502',requestedAt:old,failedAt:old},
   {threadId:'default',requestId:'legacy-recent',source:'client',message:'没发出去的原话',error:'HTTP 502 Bad Gateway',requestedAt:recent,failedAt:recent}]);
  await store.acknowledge('default',(await store.read()).map(row=>row.id));
  const first=incrementalFailureDelivery(await store.timeline('default',null,{incremental:true,now}));
  assert.match(first.content,/没发出去的原话.*HTTP 502 Bad Gateway/);assert.doesNotMatch(first.content,/很旧的错误/);assert.equal(first.ids.length,1);
  await store.acknowledge('default',first.ids,{incremental:true});
  const restored=new RequestFailureStore(store.path);
  assert.equal(incrementalFailureDelivery(await restored.timeline('default',null,{incremental:true,now})).content,'');
  const bounded=incrementalFailureDelivery(Array.from({length:20},(_,i)=>({ids:[String(i)],content:'x'.repeat(2000)})));
  assert.equal(bounded.ids.length,3);assert.ok(bounded.content.length<6300);assert.deepEqual(bounded.ids,['17','18','19']);
 } finally {await rm(directory,{recursive:true,force:true});}
});

test('failed messages are independently selectable; exclusions cover pinned, pending, late duplicate reports and restart', async () => {
 const directory=await mkdtemp(join(tmpdir(),'lumi-failure-context-'));
 try {
  const store=new RequestFailureStore(join(directory,'failures.json')), at=new Date().toISOString();
  const rejected={threadId:'default',requestId:'rejected-request',source:'server',message:'被拒绝的原话',error:'Kimi 上游 HTTP 400：request rejected',status:400,requestedAt:at,failedAt:at};
  await store.recordAll([rejected,{...rejected,source:'client',status:null,error:'HTTP 400'},{...rejected,threadId:'other',requestId:'other-request'},{...rejected,requestId:'unselected-request',message:'其他失败记录'}]);
  const rows=await store.editableMessages('default',null);
  assert.equal(rows.length,2);assert.equal(rows[0].id,'request_failure:rejected-request');assert.match(rows[0].content,/发送失败 · HTTP 400.*\n被拒绝的原话/);
  await store.timeline('default',null,{incremental:true}); // Pin history entries as the live path does.
  const excludedMessageIDs=[rows[0].id];
  const restarted=new RequestFailureStore(store.path);
  assert.equal((await restarted.editableMessages('default',null,{excludedMessageIDs})).length,1);
  for(const incremental of [false,true]) {
   const timeline=await restarted.timeline('default',null,{incremental,excludedMessageIDs});
   assert.doesNotMatch(JSON.stringify(timeline),/被拒绝的原话/);assert.match(JSON.stringify(timeline),/其他失败记录/);
  }
  await restarted.recordAll([{...rejected,source:'late-client'}]);
  assert.equal((await restarted.editableMessages('default',null,{excludedMessageIDs})).length,1);
  assert.equal((await restarted.read()).length,5,'exclusion preserves original diagnostics');
  assert.equal((await restarted.editableMessages('other',null,{excludedMessageIDs})).length,1);
  assert.equal((await restarted.editableMessages('default',new Date(Date.now()+1000).toISOString())).length,0);
 } finally {await rm(directory,{recursive:true,force:true});}
});
