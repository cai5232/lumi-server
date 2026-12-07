import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHarnessRuntime } from '../src/harness-runtime.js';

test('real SDK injects reminder each turn, rewrites twice then allows, and keeps Session/system/tools', {timeout:120000},async()=>{
 const root=await mkdtemp(join(tmpdir(),'lumi-tone-sdk-'));const bodies=[];let alwaysBad=false;
 const upstream=createServer(async(req,res)=>{
  let raw='';for await(const chunk of req)raw+=chunk;
  if(!req.url.includes('/messages')){res.writeHead(200);res.end('{}');return;}
  const body=JSON.parse(raw);bodies.push(body);
  const rewritten=JSON.stringify(body.messages).includes('[banned_check]');
  const text=alwaysBad||!rewritten?'这次先记一笔。':'明天一起去看电影。';
  const usage={input_tokens:100,output_tokens:10,cache_read_input_tokens:64};
  if(!body.stream){res.setHeader('content-type','application/json');res.end(JSON.stringify({id:'tone'+bodies.length,type:'message',role:'assistant',model:body.model,content:[{type:'text',text}],stop_reason:'end_turn',usage}));return;}
  res.writeHead(200,{'content-type':'text/event-stream'});
  const emit=(type,data)=>res.write(`event: ${type}\ndata: ${JSON.stringify({type,...data})}\n\n`);
  emit('message_start',{message:{id:'tone'+bodies.length,type:'message',role:'assistant',model:body.model,content:[],stop_reason:null,usage:{...usage,output_tokens:0}}});
  emit('content_block_start',{index:0,content_block:{type:'text',text:''}});
  emit('content_block_delta',{index:0,delta:{type:'text_delta',text}});
  emit('content_block_stop',{index:0});emit('message_delta',{delta:{stop_reason:'end_turn',stop_sequence:null},usage});emit('message_stop',{});res.end();
 });
 await new Promise(r=>upstream.listen(0,'127.0.0.1',r));
 const config={root,enabled:true,key:'local-tone-test',baseURL:`http://127.0.0.1:${upstream.address().port}`,model:'kimi-for-coding',contextTokens:262144,maxTurns:6,effort:'max',antiBaguwenEnabled:true};
 const args={threadId:'chat',scope:'chat',persona:'既有人格',historyHash:'archive',archiveMessages:[],messages:[{role:'system',content:'既有人格'},{role:'user',content:'聊聊明天的计划'}]};
 try{
  let runtime=createHarnessRuntime(config);const events=[];
  const clean=await runtime.run({...args,onEvent:event=>events.push(event)});
  assert.equal(clean.content,'明天一起去看电影。');assert.equal(clean.diagnostic.antiBaguwen.rewrites,1);
  assert.equal(bodies.length,2);assert.ok(JSON.stringify(bodies[0].messages).includes('口吻清单'));
  assert.ok(!events.some(e=>e.type==='text'&&e.content.includes('记一笔')),'rejected draft must not be emitted');
  assert.deepEqual(bodies[0].system,bodies[1].system);assert.deepEqual(bodies[0].tools,bodies[1].tools);
  await runtime.finalize(clean.receipt,'archive',[]);
  runtime=createHarnessRuntime(config);alwaysBad=true;const start=bodies.length;
  const third=await runtime.run({...args,messages:[args.messages[0],{role:'user',content:'继续聊'}]});
  assert.equal(third.content,'这次先记一笔。');assert.equal(third.diagnostic.antiBaguwen.rewrites,2);assert.equal(third.diagnostic.antiBaguwen.allowedAfterLimit,1);
  assert.equal(bodies.length-start,3,'two rewrites then fail-open; no loop');assert.equal(third.diagnostic.sessionId,clean.diagnostic.sessionId);
  await runtime.finalize(third.receipt,'archive',[]);
  const aux=await runtime.run({...args,scope:'auxiliary',ephemeral:true,persona:'',effort:'low'});
  assert.equal(aux.diagnostic.antiBaguwen,undefined,'manual summary must not load tone hooks');
 } finally{upstream.closeAllConnections();await new Promise(r=>upstream.close(r));await rm(root,{recursive:true,force:true});}
});

test('tone rewrite preserves private tags and cannot repeat a completed business tool',async()=>{
 const root=await mkdtemp(join(tmpdir(),'lumi-tone-tools-'));let executions=0;
 const sdk={tool:(name,_description,_schema,handler)=>({name,handler}),createSdkMcpServer:o=>o,query({options}){return{close(){},async *[Symbol.asyncIterator](){
  yield{type:'system',subtype:'init',apiKeySource:'ANTHROPIC_API_KEY',session_id:'tone-tool-session'};
  yield{type:'assistant',message:{id:'private',content:[{type:'text',text:'<memory>重要约定</memory>'}]}};
  yield{type:'assistant',message:{id:'bad',content:[{type:'text',text:'确实。'}]}};
  assert.equal((await options.hooks.Stop[0].hooks[0]({last_assistant_message:'确实。',stop_hook_active:false})).decision,'block');
  assert.equal((await options.hooks.PreToolUse[0].hooks[0]({tool_name:'mcp__lumi__mail_send'})).hookSpecificOutput.permissionDecision,'deny');
  assert.equal((await options.mcpServers.lumi.tools[0].handler({})).isError,true);
  yield{type:'assistant',message:{id:'clean',content:[{type:'text',text:'一起去逛书店。'}]}};
  assert.deepEqual(await options.hooks.Stop[0].hooks[0]({last_assistant_message:'一起去逛书店。',stop_hook_active:true}),{});
  yield{type:'result',subtype:'success',is_error:false,session_id:'tone-tool-session',result:'一起去逛书店。',usage:{input_tokens:1}};
 }}}};
 try{
  const runtime=createHarnessRuntime({root,enabled:true,key:'local-only',baseURL:'https://api.kimi.com/coding/',model:'k3',contextTokens:1048576,maxTurns:6},{loadSDK:async()=>sdk});
  const result=await runtime.run({threadId:'one',scope:'chat',messages:[{role:'system',content:'既有人格'},{role:'user',content:'聊聊'}],persona:'既有人格',tools:[{name:'mail_send',input_schema:{type:'object',properties:{}}}],executeTool:()=>{executions++;return 'sent';}});
  assert.equal(executions,0);assert.equal(result.content,'<memory>重要约定</memory>一起去逛书店。');
 }finally{await rm(root,{recursive:true,force:true});}
});
