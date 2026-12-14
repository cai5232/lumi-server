import {test} from 'node:test';
import {visibleResponse} from '../src/visible-response.js';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {createLightInteractions,interactionBubbleID,createLightInteractionRoute,executeLightInteraction,processLightInteractionJob} from '../src/light-interactions.js';
const makeThread=()=>({id:'default',messages:[
 {id:randomUUID(),role:'assistant',content:'旧的原话',createdAt:'2026-12-12T00:00:00Z'},
 {id:randomUUID(),role:'user',content:'用户原话',createdAt:'2026-12-12T00:01:00Z'},
 {id:randomUUID(),role:'assistant',content:'第一条\n第二条',speechScript:'语音原话',speechDuration:8,createdAt:'2026-12-12T00:02:00Z'}]});
const action=(m,kind,extra={})=>({kind,messageId:m.id,bubbleId:m.id,requestId:randomUUID(),...extra});
test('real HTTP entry enforces auth, ownership, actor, idempotency, collection permission and never stores drafts',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'lumi-light-'));const thread=makeThread();const store=createLightInteractions(dir,{now:()=>Date.parse('2026-12-13T00:00:00Z')});
 const route=createLightInteractionRoute({store,readThread:async id=>id===thread.id?thread:null,authorized:req=>req.headers.authorization==='Bearer fixture',readBody:async req=>{let s='';for await(const x of req)s+=x;return JSON.parse(s)},send:(res,status,body)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(body));}});
 const server=createServer(async(req,res)=>{if(!await route(req,res,new URL(req.url,'http://fixture'))){res.writeHead(404);res.end()}});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const root='http://127.0.0.1:'+server.address().port+'/v1/chats/default/interactions';
 const send=async(events,auth=true)=>fetch(root,{method:'POST',headers:{'content-type':'application/json',...(auth?{authorization:'Bearer fixture'}:{})},body:JSON.stringify({events})});
 try{
  const m=thread.messages[2],event=action(m,'read',{bubbleId:interactionBubbleID(m.id,2)});
  assert.equal((await send([event],false)).status,401);
  assert.equal((await send([event])).status,200);
  assert.equal((await (await send([event])).json()).results[0].duplicate,true);
  assert.equal((await send([action(m,'read',{messageId:randomUUID()})])).status,404);
  assert.equal((await send([action(thread.messages[1],'read')])).status,403);
  assert.equal((await send([action(m,'read',{bubbleId:randomUUID()})])).status,404);
  await send([{kind:'draft_cleared',requestId:randomUUID(),text:'私密草稿绝不能出现',actor:'assistant'}]);
  const state=JSON.parse(await readFile(join(dir,'light-interactions.json'),'utf8'));assert(!JSON.stringify(state).includes('私密草稿'));assert.equal(state.events.at(-1).actor,'user');
  const first=action(m,'reaction',{value:'❤️',active:true});await send([first]);await send([action(m,'reaction',{value:'❤️',active:false})]);await send([action(m,'reaction',{value:'❤️',active:true})]);await send([first]);
  assert.equal((await store.snapshot(thread)).states.find(x=>x.kind==='reaction').value.active,true);
  const other={...first,value:'😂'};assert.equal((await send([other])).status,409);
  await store.permission(thread.id,false);assert.equal((await send([action(m,'read')])).status,403);
  assert.equal((await store.snapshot(thread)).collect,false);
 }finally{await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});}
});
test('voice sessions, latest read projection, exact original text lookup and restart-safe batches/jobs',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'lumi-light-'));let now=Date.parse('2026-12-13T00:00:00Z');const thread=makeThread();const original=JSON.stringify(thread);
 let store=createLightInteractions(dir,{now:()=>now});const m=thread.messages[2],playId=randomUUID();
 try{
  await assert.rejects(store.record(thread,'user',action(m,'voice_ended',{playId})),/开始/);
  const start=action(m,'voice_started',{playId});await store.record(thread,'user',start);await store.record(thread,'user',start);
  await store.record(thread,'user',action(m,'voice_ended',{playId}));
  const secondPlay=randomUUID();await store.record(thread,'user',action(m,'voice_started',{playId:secondPlay}));
  const played=(await store.snapshot(thread)).states;assert.equal(played.filter(x=>x.kind==='voice_started').length,2);assert.equal(played.find(x=>x.kind==='voice_ended').playId,playId);
  await store.record(thread,'user',action(m,'transcript_viewed'));
  await store.record(thread,'user',action(thread.messages[0],'read'));await store.record(thread,'user',action(m,'read'));
  const context=await store.context(thread);assert(context.content.includes('voice_started'));assert(context.content.includes('voice_ended'));assert(context.content.includes('transcript_viewed'));
  assert(!context.content.includes(thread.messages[0].id));assert(context.content.includes(m.id));assert.equal(JSON.stringify(thread),original);
  assert.equal((await executeLightInteraction(store,thread,'lumi_interaction_message',{messageId:m.id})).content,m.content);
  await executeLightInteraction(store,thread,'lumi_interact',action(thread.messages[1],'favorite',{active:true}));
  await assert.rejects(store.record(thread,'assistant',action(m,'read')),/前端/);
  await assert.rejects(store.settle(thread.id,context.batchId,'pending','yesterday','稍后'),/未来/);
  const due=new Date(now+1000).toISOString(),job=await store.settle(thread.id,context.batchId,'pending',due,'稍后再说');
  assert.equal((await store.settle(thread.id,context.batchId,'pending',due,'重试')).jobId,job.jobId);
  store=createLightInteractions(dir,{now:()=>now});assert.equal((await store.jobs()).length,1);assert.equal(await store.claim(job.jobId),null);
  now+=2000;const claims=await Promise.all([store.claim(job.jobId),store.claim(job.jobId)]);assert.equal(claims.filter(Boolean).length,1);
  // A persisted message receipt settles delivery after restart; a delivered job cannot be claimed again.
  store=createLightInteractions(dir,{now:()=>now});assert.equal((await store.jobs())[0].status,'running');
  await store.finish(job.jobId,'delivered',job.jobId);assert.equal(await store.claim(job.jobId),null);assert.deepEqual(await store.jobs(),[]);
  await store.record(thread,'user',action(m,'reaction',{value:'🫂',active:true}));const silent=await store.context(thread);await store.settle(thread.id,silent.batchId,'silent');
  assert.equal((await store.batch(thread.id,silent.batchId)).status,'silent');assert.equal(JSON.stringify(thread),original);
  thread.messages[2].withdrawn=true;await assert.rejects(store.record(thread,'user',action(m,'favorite',{active:true})),/撤回/);
  thread.contextResetAt='2026-12-14T00:00:00Z';assert.equal((await store.context(thread)).content,'');
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('deferred worker claims once and reconciles a committed receipt after restart without generating or delivering again',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'lumi-light-worker-'));let now=Date.parse('2026-12-13T00:00:00Z');let thread=makeThread();let store=createLightInteractions(dir,{now:()=>now});let generated=0;
 try{
  await store.record(thread,'user',action(thread.messages[2],'read'));
  const ctx=await store.context(thread);const scheduled=await store.settle(thread.id,ctx.batchId,'pending',new Date(now+1000).toISOString(),'稍后');now+=2000;
  const job=(await store.jobs())[0];const dependencies={loadThread:async()=>thread,deliver:async(t,j)=>{generated++;t.messages.push({id:j.id,role:'assistant',content:'真正回复',interactionJobID:j.id});return {messageID:j.id};}};
  await Promise.all([processLightInteractionJob(store,job,dependencies),processLightInteractionJob(store,job,dependencies)]);
  assert.equal(generated,1);assert.equal(thread.messages.filter(m=>m.interactionJobID===scheduled.jobId).length,1);
  store=createLightInteractions(dir,{now:()=>now});await processLightInteractionJob(store,{...job,status:'running'},dependencies);assert.equal(generated,1);assert.equal((await store.batch(thread.id,ctx.batchId)).status,'delivered');
  // An uncertain running job with no receipt never repeats external tools.
  const before=thread.messages.length;thread=makeThread();await store.record(thread,'user',action(thread.messages[2],'read'));const next=await store.context(thread);await store.settle(thread.id,next.batchId,'pending',new Date(now+1000).toISOString(),'稍后');now+=2000;const other=(await store.jobs())[0];await store.claim(other.id);store=createLightInteractions(dir,{now:()=>now});await processLightInteractionJob(store,{...other,status:'running'},dependencies);assert.equal(generated,1);assert.equal((await store.batch(thread.id,next.batchId)).status,'interrupted');assert.equal(thread.messages.length,3);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('interaction context envelopes stay private even if echoed by a model',()=>{
 assert.equal(visibleResponse('正常回复<light_interactions>{"events":[]}</light_interactions><interaction_message_ids>{"current":123}</interaction_message_ids>'),'正常回复');
 assert.equal(visibleResponse('`<light_interactions>`'),'`<light_interactions>`');
});

test('the actual chat request assembler sends interaction data once in the new suffix and leaves historical text intact',async()=>{
 const {runInNewContext}=await import('node:vm');
 const {withUserMessageTimestamp}=await import('../src/user-message-timing.js');
 const source=await readFile(new URL('../src/index.js',import.meta.url),'utf8');
 const statement=source.split('\n').find(line=>line.trim().startsWith('const userModelContent = withUserMessageTimestamp('));
 assert(statement,'test must exercise the production assembly expression');
 const dir=await mkdtemp(join(tmpdir(),'lumi-light-request-'));const thread=makeThread(),original=JSON.stringify(thread.messages);
 try{
  const store=createLightInteractions(dir);await store.record(thread,'user',action(thread.messages[2],'read'));
  const context=await store.context(thread);
  const variables=Object.fromEntries(['systemContext','hereaboutsContext','friendCircleDirective','widgetDirective','emotionDirective','sleepingMessages','proactiveDirective','autonomousMailDirective','phoneActivityDirective','sentinelActionRule','engawaDirective','nativeAlarmState','alarmDirective','calendarDirective','appControlState','nativeLockDirective','commandFeedbackContext','desktopContext','messageDeliveryContext','keepsakeDirective','wakeSceneDirective','interactionNotice'].map(k=>[k,'']));
  Object.assign(variables,{withUserMessageTimestamp,incomingAlreadyInHistory:false,incomingUserMessage:{id:randomUUID(),role:'user',content:'新的发言',createdAt:'2026-12-13T00:00:00Z'},liveAttentionContext:{content:''},capsuleDelivery:null,postcardContext:null,selectedDreamContext:null,incrementalFailures:{content:''},input:'新的发言',interactionContext:context});
  const user=runInNewContext(statement+'\nuserModelContent;',variables);
  const request={messages:[...structuredClone(thread.messages),{role:'user',content:user}]};
  assert(user.includes('<light_interactions>'));assert.equal((user.match(/<light_interactions>/g)||[]).length,1);
  assert(user.includes(thread.messages[2].id));assert(user.includes('新的发言'));assert(!user.includes('旧的原话'));
  assert.equal(JSON.stringify(request.messages.slice(0,-1)),original);assert.equal(JSON.stringify(thread.messages),original);
 }finally{await rm(dir,{recursive:true,force:true});}
});
