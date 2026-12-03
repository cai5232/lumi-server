import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createIcloudCalendar,icloudCalendarTools} from '../src/icloud-calendar.js';
import {removeMalformedAnthropicThinkingBlocks} from '../src/anthropic-messages.js';
import {mockIcloud} from './helpers/icloud-caldav.js';
const source=await readFile(new URL('../src/index.js',import.meta.url),'utf8');
const start=source.indexOf('async function callModel('),end=source.indexOf('\nasync function zenMuxSubscriptionUsage',start);
test('Hereabouts uses the existing SDK tool bridge in both normal chat and wake with identical schemas',async()=>{
 const {createHereabouts,hereaboutsTools}=await import('../src/hereabouts.js');
 const hereabouts=createHereabouts({baseURL:'http://127.0.0.1:18765',token:'private-test',fetchImpl:async()=>new Response('[位置] 最后已知位置；时间 09:00，精度 10米；[天气] 晴')});
 const captures=[];
 const context={URL,console,process:{env:{}},serverZenMuxRoute:null,modelTemperature:()=>1,relayEndpoint:()=>'',removeMalformedAnthropicThinkingBlocks,
  mcpClientStore:{read:async()=>({servers:[]})},calendarTools:[],foodTools:[],lubdubTools:[],chibiTools:[],eventideStore:{enabled:false},eventideTools:[],icloudCalendar:{status:async()=>({enabled:false})},icloudCalendarTools:[],hereabouts,hereaboutsTools,
  appControl:{get:async()=>({apps:[]})},ENGAWA_SERVER_ID:'engawa',cacheMessages:m=>m,cacheDiagnosticCapture:()=>null,
  createNocturneTools:()=>({tools:[]}),readChatPersona:async()=>'unchanged persona',sentinelGenerationControllers:new Map(),
  cacheUsage:()=>({read:0,created:0}),cacheStats:{modelCalls:0,cacheReadTokens:0,cacheWriteTokens:0},saveCacheStats:async()=>{},recordModelRequest:async()=>{},randomUUID:()=> 'id',modelRequestLogJSON:JSON.stringify,
  sdkRuntime:()=>({run:async options=>{captures.push(options);const result=await options.executeTool('hereabouts_location',{});assert.equal(result.ok,true);assert.match(result.context,/最后已知/);return {content:'已看到',usage:{},diagnostic:{calls:1}};}})};
 vm.createContext(context);vm.runInContext(source.slice(start,end),context);
 for(const proactive of [false,true])await context.callModel({messages:[{role:'system',content:'unchanged persona'},{role:'user',content:'test'+await hereabouts.context()}],mcpThreadId:'default',proactive,autonomous:proactive,provider:'custom',model:'kimi-for-coding',customProvider:{url:'https://model.invalid/v1/messages',key:'fake-key',apiFormat:'anthropic',runtime:'kimi-harness'},harnessContext:{scope:proactive?'wake':'chat',persona:'unchanged persona'}});
 assert.equal(captures.length,2);assert.equal(JSON.stringify(captures[0].tools),JSON.stringify(captures[1].tools));assert.equal(captures[0].tools.filter(t=>t.name==='hereabouts_location').length,1);assert.equal(captures[0].ephemeral,false);assert.equal(captures[1].ephemeral,false);assert.equal(captures[0].persona,'unchanged persona');assert.ok(!JSON.stringify(captures).includes('private-test'));
});
