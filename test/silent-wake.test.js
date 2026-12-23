import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { DEFAULT_WAKE_MINUTES, SILENT_WAKE_TOKEN, wakeOutcome, wakeSessionScope, wakeIntervalMinutes, requiresWakeMessage, wakeScheduleInstruction, REQUIRED_WAKE_INSTRUCTION } from '../src/sentinel-follow-up.js';
const source = await readFile(new URL('../src/index.js', import.meta.url), 'utf8');
const extract = name => {
  const start = source.indexOf(`async function ${name}(`);
  return source.slice(start, source.indexOf('\nasync function ', start + 1));
};
function fixture(response = {content:SILENT_WAKE_TOKEN}) {
  const thread = {id:'default', messages:[{id:'old',role:'user',content:'原文'}],activity:{mode:'sentinel',lastUserActivityAt:new Date().toISOString(),nextWakeAt:new Date(Date.now()-1000).toISOString(),nextWakeSource:'ai'}};
  const pushes=[], finalized=[], persisted=[], events=[], compactions=[];
  const settings={enabled:true,threadId:'default',intervalMin:18,intervalMax:18,actions:{message:true,phone:false,screen:false}};
  const receipt={key:'default:chat',runId:'turn'};
  let generations=0;
  const context={
    Date, AbortController, console, DEFAULT_WAKE_MINUTES,wakeOutcome,wakeIntervalMinutes,requiresWakeMessage,SILENT_WAKE_TOKEN,
    runDueLightInteractionReplies:async()=>{},runDueMoonFeltTurns:async()=>{},
    healthThreadReader:{get:async()=>({threadIDs:["default"]})},
    backgroundPulseInFlight:false,proactiveSettings:settings, proactiveDiagnostics:{checks:0,attempts:0},
    activeChatThreads:new Set(),pendingForegroundChats:new Set(),foregroundCalls:new Set(),sentinelGenerationControllers:new Map(),
    sharedEmotionState:{drives:{}},soloSettings:{enabled:false},screenPeekRequests:new Map(),
    ensureActivity:t=>t.activity,ensureProactive:()=>settings,availableChatHistory:t=>t.messages,
    activeWakeScenes:()=>[],isFarewell:()=>false,canPlaceProactiveCall:()=>false,
    readThreads:async()=>({default:thread}),persistChatThread:async(id,t)=>persisted.push(structuredClone(t)),
    resolveMurmurRoute:async()=>({provider:'custom',model:'test',customProvider:{runtime:'kimi-harness'}}),
    generateReply:async opts=>{generations++;assert.equal(opts.sentinelActions.includes('none'),!opts.wakeDeliveryRequired);return {...response,harnessReceipt:receipt,measuredInputTokens:1234};},
    randomUUID:()=> 'wake-message',
    recordActivityEvent:(t,kind,title,content)=>{const event={kind,title,content};events.push(event);return event;},
    finishWakeRecord:()=>{},completeWakeScenes:s=>s,
    kimiHarness:{finalize:async(...args)=>finalized.push(args)},
    modelChatMessages:t=>t.messages,historyFingerprint:()=> 'unchanged-checkpoint',
    scheduleBackgroundCompaction:(...args)=>compactions.push(args),
    saveProactiveSettings:async()=>{},sendProactivePush:async(...args)=>pushes.push(args)
  };
  vm.createContext(context);
  vm.runInContext(extract('generateSentinelWake')+'\n'+extract('runBackgroundPulse'),context);
  return {context,thread,pushes,finalized,persisted,events,compactions,settings,generations:()=>generations};
}

test('silent protocol accepts codeword or none, ignores thinking mentions, fixes interval and disables model follow-ups',()=>{
  for(const generated of [{silentWake:true,content:'',htmlContent:SILENT_WAKE_TOKEN},{content:SILENT_WAKE_TOKEN},{content:'正文'+SILENT_WAKE_TOKEN,sentinelDecision:{action:'message'}},{content:'ignored',sentinelDecision:{action:'none',nextWakeMinutes:999,followUpMinutes:1,followUpAction:'message'}}]) {
    assert.deepEqual(wakeOutcome(generated,['message','none']),{action:'none',nextWakeMinutes:18,nextWakeSource:'settings',followUp:null,silent:true});
  }
  assert.equal(wakeOutcome({content:'想给你看看',modelContent:`<thinking>${SILENT_WAKE_TOKEN}</thinking>想给你看看`},['message','none']).action,'message');
  assert.equal(wakeOutcome({content:'不要打扰'},['none']).action,'none');
});

test('quiet wake persists and finalizes existing Session without a chat message, fallback greeting or push; next pulse does not generate again',async()=>{
  const f=fixture();const original=structuredClone(f.thread.messages);
  const now=Date.now();await f.context.runBackgroundPulse();
  assert.equal(f.generations(),1);assert.deepEqual(f.thread.messages,original);
  assert.equal(f.pushes.length,0);assert.equal(f.persisted.length,1);assert.equal(f.finalized.length,1);
  assert.equal(f.finalized[0][0].key,'default:chat');
  assert.ok(Date.parse(f.thread.activity.nextWakeAt)>=now+18*60000);
  assert.ok(Date.parse(f.thread.activity.nextWakeAt)<=Date.now()+18*60000);
  assert.equal(f.context.proactiveDiagnostics.lastReason,'silent_wake');
  assert.ok(!JSON.stringify(f.persisted).includes(SILENT_WAKE_TOKEN));
  assert.equal(f.compactions.length,1,'keep normal application compaction checks after silent turns');
  await f.context.runBackgroundPulse();assert.equal(f.generations(),1);
  // A restored scheduler reads the persisted due time rather than resetting it.
  const restarted=fixture();Object.assign(restarted.thread,f.persisted[0]);
  await restarted.context.runBackgroundPulse();assert.equal(restarted.generations(),0);
});

test('normal wake still delivers one real message and ignores model-proposed time/follow-up',async()=>{
  const f=fixture({content:'刚刚看到了好看的云。',sentinelDecision:{action:'message',nextWakeMinutes:2,followUpMinutes:1,followUpAction:'message'}});
  await f.context.runBackgroundPulse();
  assert.equal(f.thread.messages.length,2);assert.equal(f.thread.messages.at(-1).content,'刚刚看到了好看的云。');
  assert.equal(f.pushes.length,1);assert.equal(f.thread.activity.followUp,null);
  assert.ok(Date.parse(f.thread.activity.nextWakeAt)>Date.now()+17*60000);
  assert.equal(f.finalized.length,1);
});

test('foreground requests and sleep suppress overlapping wakes; DND warms silently without delivering',async()=>{
  for(const blocked of ['foreground','sleep']) {
    const f=fixture();if(blocked==='foreground')f.context.activeChatThreads.add('default');else f.thread.activity.mode='sleeping';
    await f.context.runBackgroundPulse();assert.equal(f.generations(),0);
  }
  const f=fixture({content:'想发消息',sentinelDecision:{action:'message'}});f.settings.dnd=true;
  await f.context.runBackgroundPulse();assert.equal(f.generations(),1);assert.equal(f.thread.messages.length,1);assert.equal(f.pushes.length,0);
});

test('provider failure retains history and waits 18 minutes without a paid fallback',async()=>{
  const f=fixture();f.context.generateReply=async()=>{throw Error('selected-provider-failed');};
  await f.context.runBackgroundPulse();assert.equal(f.thread.messages.length,1);assert.equal(f.pushes.length,0);
  assert.ok(Date.parse(f.thread.activity.nextWakeAt)>Date.now()+17*60000);
});

test('SDK wake shares primary chat Session scope; calls, desktop and native ACP retain their scopes',()=>{
  assert.equal(wakeSessionScope({proactive:true,runtime:'kimi-harness'}),'chat');
  assert.equal(wakeSessionScope({proactive:false,runtime:'kimi-harness'}),'chat');
  assert.equal(wakeSessionScope({proactive:true,runtime:'kimi-acp'}),'wake');
  assert.equal(wakeSessionScope({callMode:true,runtime:'kimi-harness'}),'call');
  assert.equal(wakeSessionScope({desktopCompanion:true,runtime:'kimi-harness'}),'desktop');
});

test('AI-selected cadence schedules both visible and quiet wakes and survives scheduler restart',async()=>{
  for(const silent of [true,false]){
    const f=fixture({content:silent?SILENT_WAKE_TOKEN:'想分享一件事。',sentinelDecision:{action:silent?'none':'message',nextWakeMinutes:43}});
    Object.assign(f.settings,{scheduleMode:'ai',intervalMin:29,intervalMax:29});
    f.thread.activity.nextWakeSource='settings';
    const now=Date.now();await f.context.runBackgroundPulse();
    assert.equal(f.generations(),1);assert.equal(f.thread.activity.nextWakeSource,'ai');
    assert.ok(Date.parse(f.thread.activity.nextWakeAt)>=now+43*60000);
    assert.ok(Date.parse(f.thread.activity.nextWakeAt)<=Date.now()+43*60000);
    assert.equal(f.pushes.length,silent?0:1);
    const restored=fixture();Object.assign(restored.thread,f.persisted[0]);Object.assign(restored.settings,f.settings);
    await restored.context.runBackgroundPulse();assert.equal(restored.generations(),0);
  }
});

test('custom fixed cadence ignores AI time and failure uses configured fallback without model retry',async()=>{
  const fixed=fixture({content:'看看这个。',sentinelDecision:{nextWakeMinutes:777}});
  Object.assign(fixed.settings,{scheduleMode:'fixed',intervalMin:11,intervalMax:11});
  await fixed.context.runBackgroundPulse();
  assert.ok(Date.parse(fixed.thread.activity.nextWakeAt)>Date.now()+10*60000);
  assert.ok(Date.parse(fixed.thread.activity.nextWakeAt)<=Date.now()+11*60000);
  assert.equal(fixed.thread.activity.nextWakeSource,'settings');
  const failed=fixture();Object.assign(failed.settings,{scheduleMode:'ai',intervalMin:37,intervalMax:37});
  failed.context.generateReply=async()=>{throw Error('synthetic outage');};
  await failed.context.runBackgroundPulse();
  assert.ok(Date.parse(failed.thread.activity.nextWakeAt)>Date.now()+36*60000);
  assert.equal(failed.thread.activity.nextWakeSource,'ai_required_retry');assert.equal(failed.pushes.length,0);
});


test('only a due AI-chosen deadline requires a message, not early scenes, initial timers or DND',()=>{
 const thread={activity:{nextWakeSource:'ai',nextWakeAt:new Date(1000).toISOString()}};
 assert.equal(requiresWakeMessage(thread,{scheduleMode:'ai'},2000),true);
 assert.equal(requiresWakeMessage(thread,{scheduleMode:'fixed'},2000),false);
 assert.equal(requiresWakeMessage(thread,{scheduleMode:'ai',dnd:true},2000),false);
 assert.equal(requiresWakeMessage(thread,{scheduleMode:'ai'},500),false);
 assert.equal(requiresWakeMessage({...thread,activity:{...thread.activity,nextWakeSource:'settings'}},{scheduleMode:'ai'},2000),false);
 assert.equal(requiresWakeMessage({...thread,wakeScenes:{snoozedUntil:3000}},{scheduleMode:'ai'},2000),false);
 assert.ok(!wakeScheduleInstruction({scheduleMode:'ai'},{requireMessage:true}).includes('选择静默时仍'));
 assert.ok(REQUIRED_WAKE_INSTRUCTION.includes('必须输出一条正常消息'));
});

test('an AI promise delivers real text even when the model incorrectly marks it silent',async()=>{
 const f=fixture({content:'我按自己定的时间来找你了。'+SILENT_WAKE_TOKEN,silentWake:true,sentinelDecision:{action:'none',nextWakeMinutes:27}});
 f.settings.scheduleMode='ai';
 await f.context.runBackgroundPulse();
 assert.equal(f.generations(),1);assert.equal(f.pushes.length,1);
 assert.equal(f.thread.messages.at(-1).content,'我按自己定的时间来找你了。');
 assert.equal(f.context.proactiveDiagnostics.lastReason,'generated');
 assert.equal(f.thread.activity.nextWakeSource,'ai');
 assert.equal(f.thread.messages.length,2);
});

test('silent-only AI promise fails explicitly without fake greeting or pulse retry; retry stays mandatory',async()=>{
 const f=fixture();f.settings.scheduleMode='ai';
 await f.context.runBackgroundPulse();
 assert.equal(f.generations(),1);assert.equal(f.pushes.length,0);assert.equal(f.thread.messages.length,1);
 assert.equal(f.context.proactiveDiagnostics.lastReason,'generation_failed');
 assert.match(f.context.proactiveDiagnostics.lastError,/不能按静默完成/);
 assert.equal(f.thread.activity.nextWakeSource,'ai_required_retry');
 assert.equal(f.finalized.length,1,'invalid delivery must release the completed SDK turn');
 await f.context.runBackgroundPulse();assert.equal(f.generations(),1,'no rapid paid retry');
 const restored=fixture({content:'这次按时来了。',sentinelDecision:{action:'message',nextWakeMinutes:20}});
 Object.assign(restored.thread,f.persisted[0]);Object.assign(restored.settings,f.settings);
 restored.thread.activity.nextWakeAt=new Date(Date.now()-1000).toISOString();
 await restored.context.runBackgroundPulse();assert.equal(restored.pushes.length,1);
 assert.equal(restored.thread.activity.nextWakeSource,'ai');
});

test('required output rejects codeword-only artifacts but accepts actual image messages',()=>{
 assert.throws(()=>wakeOutcome({content:SILENT_WAKE_TOKEN,htmlContent:'<span>'+SILENT_WAKE_TOKEN+'</span>'},['message'],{},{requireMessage:true}),/不能按静默完成/);
 assert.equal(wakeOutcome({content:'真实正文',silentWake:true,sentinelDecision:{action:'none'}},['message','none'],{},{requireMessage:true}).action,'message');
 assert.equal(wakeOutcome({content:'',htmlContent:'<img src="/private.png">',silentWake:true},['message'],{},{requireMessage:true}).action,'message');
});
