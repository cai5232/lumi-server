import { publicChatMessage } from '../src/chat-history-reader.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {modelTemperature,relayEndpoint,requestRelay} from '../src/relay-transport.js';
import {removeMalformedAnthropicThinkingBlocks} from '../src/anthropic-messages.js';
import {assertChatContextBudget} from '../src/context-budget.js';
import {responseThinking} from '../src/response-thinking.js';
const source=await readFile(new URL('../src/index.js',import.meta.url),'utf8');
const start=source.indexOf('async function callModel('),end=source.indexOf('\nasync function zenMuxSubscriptionUsage',start);
for(const format of ['openai','anthropic'])test(`real callModel ${format} route keeps chosen endpoint, auth, usage and thinking without connecting unavailable MCP`,async()=>{
 let captured,usage;
 const context={URL,Date,Math,Map,JSON,Number,String,Array,Boolean,console,process:{env:{}},serverZenMuxRoute:null,modelTemperature,relayEndpoint,responseThinking,removeMalformedAnthropicThinkingBlocks,assertChatContextBudget,contextLimitTokens:200000,
  mcpClientStore:{read:async()=>({servers:[{enabled:true,tools:[],name:'offline'}]})},modelToolsForServer:()=>[],
  connectPendingMcpServers:()=>{throw new Error('chat must not wait for MCP discovery')},calendarTools:[],foodTools:[],lubdubTools:[],chibiTools:[],icloudCalendar:{status:async()=>({enabled:false})},icloudCalendarTools:[],hereabouts:{configured:false},hereaboutsTools:[],eventideStore:{enabled:false},eventideTools:[],appControl:{get:async()=>({apps:[]})},ENGAWA_SERVER_ID:'engawa',
  cacheMessages:messages=>messages,cacheDiagnosticCapture:()=>null,recordModelRequest:async()=>{},randomUUID:()=> 'test-id',modelRequestLogJSON:JSON.stringify,
  cacheUsage:()=>({read:0,created:0}),cacheStats:{modelCalls:0,cacheReadTokens:0,cacheWriteTokens:0},saveCacheStats:async()=>{},
  requestRelay:options=>requestRelay({...options,fetchImpl:async(url,request)=>{
   captured={url,headers:request.headers,body:JSON.parse(request.body)};
   return new Response(JSON.stringify(format==='anthropic'?{content:[{type:'thinking',thinking:'实际返回的心声'},{type:'text',text:'你好'}],usage:{input_tokens:12,output_tokens:2}}:{choices:[{message:{content:'你好',reasoning_content:'实际返回的心声'}}],usage:{prompt_tokens:12,completion_tokens:2}}));
  }})};
 vm.createContext(context);vm.runInContext(source.slice(start,end),context);
 const content=await context.callModel({provider:'custom',model:'claude-test',customProvider:{url:format==='anthropic'?'https://custom.test/v1/messages':'https://custom.test/v1/chat/completions',key:'test-key',apiFormat:format,chatPath:format==='anthropic'?'/messages':'/chat/completions'},messages:[{role:'system',content:'设定'},{role:'user',content:'你好'}],mcpThreadId:'default',onUsage:value=>{usage=value}});
 assert.equal(content,'<thinking>实际返回的心声</thinking>\n你好');assert.ok(usage);assert.equal(captured.headers.authorization,'Bearer test-key');assert.equal(captured.headers.accept,'text/event-stream');assert.equal(captured.body.stream,true);assert.equal(captured.body.temperature,1);
 assert.equal(captured.url,format==='anthropic'?'https://custom.test/v1/messages':'https://custom.test/v1/chat/completions');
 if(format==='anthropic'){assert.equal(captured.headers['x-api-key'],'test-key');assert.equal(captured.body.messages[0].role,'user');assert.equal(captured.body.system[0].text,'设定')}
 else assert.equal(captured.body.messages[0].role,'system');
 if(format==='anthropic') {
  await context.callModel({provider:'custom',model:'claude-test',customProvider:{url:'https://custom.test/v1',key:'test-key',apiFormat:'anthropic'},messages:[{role:'user',content:'summarize'}],disableThinkingRetry:true,returnMetadata:true});
  assert.equal(captured.body.thinking.type,'disabled','summary requests must explicitly disable default provider thinking');
  for(const [summaryModel,mode] of [['anthropic/claude-sonnet-5.5','between_tools'],['claude-sonnet-5-5','between_tools'],['claude-opus-5-5-thinking',null]]) {
   await context.callModel({provider:'custom',model:summaryModel,customProvider:{url:'https://custom.test/v1',key:'test-key',apiFormat:'anthropic'},messages:[{role:'user',content:'summarize'}],disableThinkingRetry:true,returnMetadata:true});
   assert.equal(captured.body.thinking?.type||null,mode);
   if(mode==='between_tools') assert.deepEqual(captured.body.thinking,{type:'between_tools'});
  }

 }

});
test('ZenMux Kimi chat records automatically cached tokens from the final SSE frame', async () => {
 const cacheUsageSource = source.slice(source.indexOf('function cacheUsage('), source.indexOf('// Opt-in, process-local cache diagnostics.'));
 const records = [];
 const requests = [];
 const usage = { prompt_tokens: 2048, prompt_tokens_details: { cached_tokens: 1536 }, completion_tokens: 2 };
 const context = {
  URL, console, process: { env: {} }, serverZenMuxRoute: null, modelTemperature, relayEndpoint, responseThinking, contextLimitTokens: 200000,
  mcpClientStore: { read: async () => ({ servers: [] }) }, ENGAWA_SERVER_ID: 'engawa',
  cacheMessages: messages => messages, cacheDiagnosticCapture: () => null,
  recordModelRequest: async record => records.push(record), randomUUID: () => 'test-id', modelRequestLogJSON: JSON.stringify,
  cacheStats: { modelCalls: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }, saveCacheStats: async () => {},
  requestRelay: options => requestRelay({ ...options, fetchImpl: async (url, request) => {
   const body = JSON.parse(request.body);
   requests.push({ url, body });
   if (!body.stream) return Response.json({ choices: [{ message: { content: '你好' } }], usage });
   const frames = [
    { choices: [{ delta: { content: '你好' }, finish_reason: 'stop' }], usage: null },
    ...(body.stream_options?.include_usage ? [{ choices: [], usage }] : [])
   ];
   return new Response(frames.map(frame => `data: ${JSON.stringify(frame)}\n\n`).join('') + 'data: [DONE]\n\n');
  } })
 };
 vm.createContext(context);
 vm.runInContext(cacheUsageSource + source.slice(start, end), context);

 const options = {
  provider: 'custom', model: 'moonshotai/kimi-k3.1-pro',
  customProvider: { url: 'https://zenmux.ai/api/v1', key: 'test-key', apiFormat: 'openai' },
  messages: [{ role: 'system', content: '固定设定' }, { role: 'user', content: '你好' }]
 };
 assert.equal(await context.callModel(options), '你好');
 assert.equal(requests[0].url, 'https://zenmux.ai/api/v1/chat/completions');
 assert.deepEqual(requests[0].body.stream_options, { include_usage: true });
 assert.deepEqual(requests[0].body.messages, options.messages);
 assert.equal(records[0].cachedTokens, 1536);
 assert.equal(context.cacheStats.cacheReadTokens, 1536);
 assert.equal(context.cacheStats.cacheWriteTokens, 0);

 assert.equal(await context.callModel({ ...options, stream: false }), '你好');
 assert.equal(requests[1].body.stream_options, undefined);
 assert.equal(records[1].cachedTokens, 1536);
});

test('public messages exclude persisted context while retaining actual saved thinking',()=>{
 const result=publicChatMessage({id:'1',role:'assistant',content:'正文',modelContent:'<thinking>保存的心声</thinking>private context',requestId:'retry-key'});
 assert.equal(result.content,'正文');assert.equal(result.thinking,'保存的心声');assert.ok(!('modelContent'in result));assert.ok(!('requestId'in result));
});
test('real callModel identifies disabled upstream credentials and preserves upstream service status',async()=>{
 for(const [status,message,expected] of [[503,'auth_unavailable: no auth available; service has been disabled',503],[429,'quota exhausted',429],[502,'upstream unavailable',502],[401,'invalid provider key',502]]){
  const context={URL,Date,Math,Map,JSON,Number,String,Array,Boolean,Error,console,process:{env:{}},serverZenMuxRoute:null,modelTemperature,relayEndpoint,
   mcpClientStore:{read:async()=>({servers:[]})},calendarTools:[],foodTools:[],lubdubTools:[],chibiTools:[],icloudCalendar:{status:async()=>({enabled:false})},icloudCalendarTools:[],hereabouts:{configured:false},hereaboutsTools:[],eventideStore:{enabled:false},eventideTools:[],appControl:{get:async()=>({apps:[]})},ENGAWA_SERVER_ID:'engawa',
   cacheMessages:messages=>messages,cacheDiagnosticCapture:()=>null,recordModelRequest:async()=>{},randomUUID:()=> 'test-id',modelRequestLogJSON:JSON.stringify,
   cacheUsage:()=>({read:0,created:0}),requestRelay:async options=>({response:new Response('{}',{status}),data:{error:{message}},requestBody:options.body})};
  vm.createContext(context);vm.runInContext(source.slice(start,end),context);
  await assert.rejects(context.callModel({provider:'custom',model:'chosen-model',customProvider:{url:'https://relay.test/v1',key:'test-key',apiFormat:'openai'},messages:[{role:'user',content:'test'}]}),error=>{
   assert.equal(error.statusCode,expected);
   if(status===503){assert.ok(error.message.includes('chosen-model'));assert.ok(error.message.includes('上游渠道不可用'));}
   return true;
  });
 }
});

for (const format of ['openai', 'anthropic']) test(`oversized ${format} chat is blocked before contacting the relay`, async () => {
 let calls = 0;
 const context = { URL, console, process: { env: {} }, serverZenMuxRoute: null, modelTemperature, relayEndpoint, removeMalformedAnthropicThinkingBlocks,
  mcpClientStore: { read: async () => ({ servers: [] }) }, calendarTools: [], foodTools: [], lubdubTools: [], chibiTools: [], icloudCalendar:{status:async()=>({enabled:false})},icloudCalendarTools:[],hereabouts:{configured:false},hereaboutsTools:[],eventideStore:{enabled:false}, eventideTools:[], appControl: {get: async()=>({apps:[]})}, ENGAWA_SERVER_ID: 'engawa',
  cacheMessages: messages => messages, assertChatContextBudget, contextLimitTokens: 200000,
  requestRelay: async () => { calls++; throw Error('must not reach upstream'); } };
 vm.createContext(context); vm.runInContext(source.slice(start, end), context);
 for (const knownInputTokens of [0, 600000]) {
  await assert.rejects(context.callModel({ provider: 'custom', model: 'chosen',
   customProvider: {url:'https://relay.test/v1',key:'test',apiFormat:format}, mcpThreadId: 'default',
   knownInputTokens, messages: [{role:'user',content: knownInputTokens ? 'small local estimate' : '大'.repeat(200001)}] }),
   error => error.code === 'context_compaction_required' && error.statusCode === 503);
 }
 assert.equal(calls, 0);
});

for(const format of ['anthropic','openai'])for(const recover of [true,false])test(`${format} empty reply retries once as JSON and ${recover?'recovers':'stops after two attempts'}`,async()=>{
 const attempts=[],records=[],usage=[];
 const controller=new AbortController();
 const context={URL,Date,Math,Map,JSON,Number,String,Array,Boolean,Error,console,process:{env:{}},serverZenMuxRoute:null,modelTemperature,relayEndpoint,responseThinking,removeMalformedAnthropicThinkingBlocks,assertChatContextBudget,contextLimitTokens:200000,
  mcpClientStore:{read:async()=>({servers:[]})},calendarTools:[],foodTools:[],lubdubTools:[],chibiTools:[],icloudCalendar:{status:async()=>({enabled:false})},icloudCalendarTools:[],hereabouts:{configured:false},hereaboutsTools:[],eventideStore:{enabled:false},eventideTools:[],appControl:{get:async()=>({apps:[]})},ENGAWA_SERVER_ID:'engawa',
  cacheMessages:messages=>messages,cacheDiagnosticCapture:()=>null,recordModelRequest:async record=>records.push(record),randomUUID:()=>String(records.length),modelRequestLogJSON:JSON.stringify,
  cacheUsage:()=>({read:0,created:0}),cacheStats:{modelCalls:0,cacheReadTokens:0,cacheWriteTokens:0},saveCacheStats:async()=>{},
  requestRelay:options=>requestRelay({...options,fetchImpl:async(url,request)=>{
   assert.equal(request.headers.authorization,'Bearer test-key');
   assert.equal(url,`https://retry-${format}-${recover}.test/v1/${format==='anthropic'?'messages':'chat/completions'}`);
   const body=JSON.parse(request.body);attempts.push(body);
   assert.equal(request.headers.accept,body.stream?'text/event-stream':'application/json');
   const text=recover&&attempts.length===2?'恢复后的正文':'';
   return new Response(JSON.stringify(format==='anthropic'
    ?{content:[{type:'text',text}],stop_reason:'end_turn',usage:{input_tokens:123,output_tokens:text?8:0}}
    :{choices:[{message:{content:text},finish_reason:'stop'}],usage:{prompt_tokens:123,completion_tokens:text?8:0}}));
  }})};
 vm.createContext(context);vm.runInContext(source.slice(start,end),context);
 const promise=context.callModel({provider:'custom',model:'claude-opus-test',customProvider:{url:`https://retry-${format}-${recover}.test/v1`,key:'test-key',apiFormat:format},messages:[{role:'user',content:'原始问题'}],signal:controller.signal,returnMetadata:true,onUsage:value=>usage.push(value)});
 if(recover){const result=await promise;assert.equal(result.content,'恢复后的正文');assert.equal(result.finishReason,format==='anthropic'?'end_turn':'stop');}
 else await assert.rejects(promise,error=>error.code==='empty_model_response');
 assert.equal(attempts.length,2);assert.equal(records.length,2);assert.equal(usage.length,2);
 assert.equal(attempts[0].stream,true);assert.equal(attempts[1].stream,false);
 assert.deepEqual(attempts[1].messages,attempts[0].messages);assert.equal(attempts[1].model,attempts[0].model);
});
