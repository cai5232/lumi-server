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
test('existing callModel exposes identical iCloud schemas in chat and wake and executes autonomous writes through SDK bridge',async t=>{
 const dataDir=await mkdtemp(join(tmpdir(),'icloud-wake-'));t.after(()=>rm(dataDir,{recursive:true,force:true}));
 const dav=mockIcloud(),icloudCalendar=createIcloudCalendar({dataDir,config:{enabled:true,username:'mock@example.test',password:'fake-app-password',serverUrl:dav.origin,writeName:'沈屿的留言',readNames:[]},fetchImpl:dav.fetch});
 const captures=[];
 const context={URL,console,process:{env:{}},serverZenMuxRoute:null,modelTemperature:()=>1,relayEndpoint:()=>'',removeMalformedAnthropicThinkingBlocks,
  mcpClientStore:{read:async()=>({servers:[]})},calendarTools:[],foodTools:[],lubdubTools:[],chibiTools:[],hereabouts:{configured:false},hereaboutsTools:[],eventideStore:{enabled:false},eventideTools:[],icloudCalendar,icloudCalendarTools,
  appControl:{get:async()=>({apps:[]})},ENGAWA_SERVER_ID:'engawa',cacheMessages:m=>m,cacheDiagnosticCapture:()=>null,
  createNocturneTools:()=>({tools:[]}),readChatPersona:async()=>'unchanged persona',sentinelGenerationControllers:new Map(),
  cacheUsage:()=>({read:0,created:0}),cacheStats:{modelCalls:0,cacheReadTokens:0,cacheWriteTokens:0},saveCacheStats:async()=>{},recordModelRequest:async()=>{},randomUUID:()=> 'id',modelRequestLogJSON:JSON.stringify,
  sdkRuntime:()=>({run:async options=>{captures.push(options);const result=await options.executeTool('calendar_create',{operation_id:'create-'+options.scope,title:'自主时间的留言 💕',starts_at:'2037-12-01',all_day:true});assert.equal(result.confirmed,true,JSON.stringify(result));return {content:'已留好',usage:{},diagnostic:{calls:1}};}})};
 vm.createContext(context);vm.runInContext(source.slice(start,end),context);
 for(const proactive of [false,true])await context.callModel({messages:[{role:'user',content:'test'}],mcpThreadId:'default',proactive,autonomous:proactive,provider:'custom',model:'kimi-for-coding',customProvider:{url:'https://model.invalid/v1/messages',key:'fake-key',apiFormat:'anthropic',runtime:'kimi-harness'},harnessContext:{scope:proactive?'wake':'chat',persona:'unchanged persona'}});
 assert.equal(captures.length,2);assert.equal(dav.objects.size,2);
 assert.equal(JSON.stringify(captures[0].tools),JSON.stringify(captures[1].tools),'schema prefix stable between chat and autonomous wake');
 assert.equal(captures[0].tools.filter(t=>icloudCalendarTools.some(c=>c.name===t.name)).length,6);assert.equal(captures[0].ephemeral,false);assert.equal(captures[1].ephemeral,false);
 assert.equal(JSON.stringify(captures).includes('fake-app-password'),false);
});
