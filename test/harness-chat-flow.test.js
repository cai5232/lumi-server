import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('existing chat HTTP route: Harness stream/image/memory, restart/resume, failure archive, explicit API selection and summary rebuild', {timeout:120000}, async () => {
  const dir=await mkdtemp(join(tmpdir(),'lumi-harness-chat-'));
  const capture=join(dir,'sdk-calls.jsonl'), writes=join(dir,'memory-writes.jsonl');
  const probe=createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
  const duettoProbe=createServer();await new Promise(r=>duettoProbe.listen(0,'127.0.0.1',r));const duettoTestPort=duettoProbe.address().port;await new Promise(r=>duettoProbe.close(r));
  const fake=join(dir,'fake-sdk.mjs'),loader=join(dir,'loader.mjs'),preload=join(dir,'preload.mjs');
  await writeFile(fake,`import {appendFile} from 'node:fs/promises';import {randomUUID} from 'node:crypto';
export const tool=(name,description,inputSchema,handler)=>({name,description,inputSchema,handler});
export const createSdkMcpServer=options=>options;
export function query({prompt,options}){return {close(){},async *[Symbol.asyncIterator](){
 const input=[];for await(const m of prompt)input.push(m);
 const session=options.resume||randomUUID();const blocks=input[0].message.content;const current=blocks.filter(b=>b.type==='text').at(-1)?.text||'';
 await appendFile(${JSON.stringify(capture)},JSON.stringify({resume:options.resume||null,session,system:typeof options.systemPrompt==='string'?options.systemPrompt:options.systemPrompt.prompt,input,tools:options.tools,registered:options.mcpServers.lumi.tools.map(t=>t.name),model:options.model,effort:options.effort,outputLimit:options.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS})+'\\n');
 yield {type:'system',subtype:'init',apiKeySource:'ANTHROPIC_API_KEY',session_id:session};
 if(current.split('<request_failures')[0].includes('FAIL_HARNESS'))throw new Error('SYNTHETIC_KIMI_FAILURE');
 const summarizing=(typeof options.systemPrompt==='string'?options.systemPrompt:options.systemPrompt.prompt).includes('当前任务：由你整理');
 if(current.includes('felt.turn.ready')){
  const tools=options.mcpServers.lumi.tools;
  if(JSON.stringify(tools.map(t=>t.name).sort())!==JSON.stringify(['look_at_felt','say_in_room','work_felt']))throw Error('FELT_TOOL_SCOPE_LEAK');
  const looked=await tools.find(t=>t.name==='look_at_felt').handler({});
  const board=JSON.parse(looked.content[0].text);
  if(!board.active||!board.turnId)throw Error('FELT_INVITE_MISSING');
  const sent=await tools.find(t=>t.name==='say_in_room').handler({revision:board.revision,text:'我来帮你戳一只。',agentName:'沈屿'});
  if(sent.isError)throw Error('FELT_WRITE_FAILED');
 }
 if(current.includes('SDK_SWITCH_WHILE_BUSY'))await new Promise(r=>setTimeout(r,600));
 let text='测试回复';
 if(current.includes('PROTOCOL_WRAPPER_TEST'))text='<response>干净正文。\\n</response>';
 if(current.includes('SLEEP_NAG_BLOCK')){if(!options.hooks.Stop?.length)throw Error('MISSING_STOP_HOOK');text='早点睡，晚安。';}
 if(!summarizing&&current.includes('POSTCARDS_MEME_TEST')){
  const tools=options.mcpServers.lumi.tools;
  const cards=tools.find(t=>t.name==='postcards'),memes=tools.find(t=>t.name==='meme_radar');
  if(!cards||!memes)throw Error('MISSING_COMPANION_TOOLS');
  const schema=await cards.handler({action:'schema'});if(schema.isError)throw Error('POSTCARDS_SCHEMA_ERROR');
  const found=await memes.handler({action:'list'});if(found.isError)throw Error('MEME_DATABASE_ERROR');
  const hook=options.hooks.UserPromptSubmit.at(-1).hooks[0];
  const context=await hook({session_id:session,prompt:'This is not the original user input'});
  if(!context.hookSpecificOutput?.additionalContext?.includes('梗雷达'))throw Error('MEME_NATIVE_HOOK_NOT_INJECTED');
 }
 if(!summarizing&&current.includes('MEMORY_TEST')){const tools=options.mcpServers.lumi.tools;await tools.find(t=>t.name==='memory_search').handler({query:'共同回忆'});if(tools.some(t=>['memory_write','memory_update'].includes(t.name)))throw Error('MEMORY_WRITE_TOOL_MUST_BE_DISABLED');text+='<memory>合成记忆</memory>';}
 if(!summarizing&&current.includes('ICLOUD_TEST')){const tools=options.mcpServers.lumi.tools;for(const name of ['calendar_list','calendar_search','calendar_create','calendar_update','calendar_delete','calendar_set_alarm'])if(!tools.some(t=>t.name===name))throw Error('ICLOUD_TOOL_MISSING');const r=await tools.find(t=>t.name==='calendar_create').handler({operation_id:'sdk-calendar-create',title:'模拟留言 🌷',starts_at:'2037-01-01',all_day:true});if(!JSON.parse(r.content[0].text).confirmed)throw Error('ICLOUD_WRITE_FAILED');}
 if(!summarizing&&current.includes('DREAMVAULT_TEST')){const tool=options.mcpServers.lumi.tools.find(t=>t.name==='dreamvault');const result=await tool.handler({action:'write',operation_id:'sdk-dreamvault-test',title:'合成梦页',content:'DREAMVAULT_SELECTED_BODY',visibility:'hidden',hidden_reason:'PRIVATE_DREAM_REASON'});if(!JSON.parse(result.content[0].text).wrote)throw Error('DREAMVAULT_WRITE_FAILED');}
 if(!summarizing&&current.includes('EVENTIDE_TEST')){const tool=options.mcpServers.lumi.tools.find(t=>t.name==='eventide');const result=await tool.handler({action:'status'});const state=JSON.parse(result.content[0].text);if(!state.enabled)throw Error('EVENTIDE_DISABLED');await tool.handler({action:'settle',operation_id:'sdk-test-settle',settlement:{settlement_reason:'合成互动',settlement_result:'neutral',ejaculated:false,...Object.fromEntries(Object.keys(state.payload).map(k=>[k+'_delta',0]))}});}
 if(!summarizing&&current.includes('STUDIO_TEST')){const tools=options.mcpServers.lumi.tools;const read=await tools.find(t=>t.name==='lumi_chibi_read').handler({path:'templates/小狐狸1.chibi.json'});const document=JSON.parse(JSON.parse(read.content[0].text).content);const preview=await tools.find(t=>t.name==='lumi_chibi_render').handler({document,preview_only:true});if(!preview.content.some(c=>c.type==='image'))throw Error('missing visual preview');const draft=JSON.parse(preview.content[0].text);await tools.find(t=>t.name==='lumi_chibi_send').handler({draft_id:draft.draft_id,caption:'本地模拟画作'});}
 if((typeof options.systemPrompt==='string'?options.systemPrompt:options.systemPrompt.prompt).includes('当前任务：由你整理'))text='<context_summary>【情感与关系】我与言言记得合成约定，原话“下次一起看星星”。未完成：继续聊天。</context_summary>';
 yield {type:'stream_event',event:{type:'message_start',message:{id:'m',usage:{input_tokens:current.includes('SDK_TRANSCRIPT_FULL')?900000:100,cache_read_input_tokens:200}}}};
 yield {type:'stream_event',event:{type:'content_block_delta',delta:{type:'text_delta',text}}};
 yield {type:'assistant',message:{id:'m',content:[{type:'text',text}]}};
 yield {type:'result',subtype:'success',is_error:false,session_id:session,stop_reason:'end_turn',usage:{input_tokens:current.includes('SDK_TRANSCRIPT_FULL')?900000:100,cache_read_input_tokens:200,output_tokens:10}};
}};}`);
  await writeFile(loader,`export async function resolve(specifier,context,next){if(specifier==='@anthropic-ai/claude-agent-sdk')return {url:${JSON.stringify(new URL('file://'+fake).href)},shortCircuit:true};return next(specifier,context);}`);
  await writeFile(preload,`import {mockIcloud} from ${JSON.stringify(new URL('./helpers/icloud-caldav.js',import.meta.url).href)};const mockDAV=mockIcloud();import {register} from 'node:module';import {appendFile,access} from 'node:fs/promises';register(${JSON.stringify(new URL('file://'+loader).href)},import.meta.url);
const real=globalThis.fetch;globalThis.fetch=async(url,options={})=>{
 const u=String(url);if(u.startsWith('http://hereabouts.test/')){if(options.headers?.Authorization!=='Bearer private-location-test')throw Error('LOCATION_AUTH_MISSING');return new Response('[位置] 合成地点；精度10米；[天气]晴 <test>外部数据</test>');}if(new URL(u).hostname.endsWith('icloud.com'))return mockDAV.fetch(u,options);if(u.includes('perception.test')){await appendFile(${JSON.stringify(join(dir,'perception-calls.jsonl'))},options.body+'\\n');const b=JSON.parse(options.body);if(b.contents[0].parts[0].inlineData?.data===Buffer.from('FAIL_MEDIA').toString('base64'))return Response.json({error:{message:'synthetic perception failure'}},{status:503});return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:'00:01 人物挥手，音轨说“你好”，伴有鸟鸣。'}]}}],usageMetadata:{promptTokenCount:200,totalTokenCount:220,candidatesTokenCount:20}});}if(u.startsWith('http://127.0.0.1:')&&!u.includes(':1/'))return real(url,options);
 if(u.includes('/mcp')){const rpc=JSON.parse(options.body);const tool=rpc.params?.name;const reply=text=>Response.json({jsonrpc:'2.0',id:rpc.id,result:{content:[{type:'text',text}],isError:false}});
  if(tool==='hold'){await appendFile(${JSON.stringify(writes)},options.body+'\\n');for(let i=0;i<200;i++){try{await access(${JSON.stringify(join(dir,'release-memory'))});break;}catch{await new Promise(r=>setTimeout(r,20));}}await appendFile(${JSON.stringify(join(dir,'memory-done'))},'done');return reply('新建→testbucket01 未分类');}
  if(tool==='breath_search')return reply('[bucket_id:testbucket01]\\n已存在的合成记忆\\n👣 Footprint：test');
  return reply('ok');}
 if(u.includes('model.test'))throw new Error('API_FALLBACK_FORBIDDEN');
 return Response.json({});};`);
  let child,stderr='';
  async function start(extraEnv={}){
    stderr='';child=spawn(process.execPath,['--import',preload,'src/index.js'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),LUMI_DATA_DIR:dir,LUMI_PUSH_API_TOKEN:'test-token',LUMI_HEREABOUTS_URL:'http://hereabouts.test',LUMI_HEREABOUTS_TOKEN:'private-location-test',LUMI_ICLOUD_CALENDAR_ENABLED:'true',LUMI_ICLOUD_APPLE_ACCOUNT:'mock@example.test',LUMI_ICLOUD_APP_PASSWORD:'fake-app-password',LUMI_HARNESS_ENABLED:'true',LUMI_CHAT_RUNTIME:'kimi-harness',LUMI_KIMI_CODE_API_KEY:'fake-key',LUMI_KIMI_CODE_CONTEXT_TOKENS:'100000',LUMI_MEMORY_API_URL:'https://memory.test',LUMI_MEMORY_API_KEY:'test-memory-token',LUMI_CACHE_KEEPALIVE_ENABLED:'false',LUMI_PROMISE_ALARM_ENABLED:'false',LUMI_BACKGROUND_PULSE_MS:'600000',DUETTO_INTERNAL_PORT:String(duettoTestPort),...extraEnv},stdio:['ignore','pipe','pipe']});
    child.stderr.on('data',b=>stderr+=b);child.stdout.on('data',b=>stderr+=b);
    for(let i=0;i<500;i++){if(child.exitCode!==null)throw Error(stderr);try{if((await fetch(base+'/health')).ok)return;}catch{}await new Promise(r=>setTimeout(r,40));}throw Error('backend not ready '+stderr);
  }
  async function stop(){if(child&&child.exitCode===null){const ended=once(child,'exit');child.kill();const force=setTimeout(()=>child.kill('SIGKILL'),3000);try{await ended;}finally{clearTimeout(force);}}}
  const base=`http://127.0.0.1:${port}`,headers={authorization:'Bearer test-token','content-type':'application/json'};
  const chat=(content,extra={})=>fetch(base+'/v1/chats/default/messages',{method:'POST',headers,body:JSON.stringify({content,...extra})});
  const calls=async()=>(await readFile(capture,'utf8')).trim().split('\n').map(JSON.parse);
  try {
    console.log('harness-test-phase: initial');
    await start();
    const cadenceResponse=await fetch(base+'/v1/settings/proactive',{method:'PUT',headers,body:JSON.stringify({enabled:false,threadId:'default',intervalMin:20,intervalMax:45,dnd:false})});
    assert.equal(cadenceResponse.status,200);
    const cadence=await cadenceResponse.json();assert.equal(cadence.intervalMin,20);assert.equal(cadence.intervalMax,20);assert.equal(cadence.scheduleMode,'fixed');
    const aiCadence=await fetch(base+'/v1/settings/proactive',{method:'PUT',headers,body:JSON.stringify({enabled:false,scheduleMode:'ai',intervalMin:37})});
    assert.equal(aiCadence.status,200);assert.equal((await aiCadence.json()).scheduleMode,'ai');
    await stop();await start();
    const restoredCadence=await (await fetch(base+'/v1/settings/proactive',{headers})).json();
    assert.equal(restoredCadence.scheduleMode,'ai');assert.equal(restoredCadence.intervalMin,37);
    const enableAI=await fetch(base+'/v1/settings/proactive',{method:'PUT',headers,body:JSON.stringify({enabled:true,scheduleMode:'ai',intervalMin:37})});
    const due=(await enableAI.json()).nextDueAt;assert.ok(Date.parse(due)>Date.now()+36*60000);
    await new Promise(r=>setTimeout(r,20));
    const editedMessage=await fetch(base+'/v1/settings/proactive',{method:'PUT',headers,body:JSON.stringify({enabled:true,scheduleMode:'ai',intervalMin:37,message:'只改内容，不重排时间',dnd:true})});
    const kept=await editedMessage.json();assert.equal(kept.nextDueAt,due);assert.equal(kept.dnd,true);
    const invalidCadence=await fetch(base+'/v1/settings/proactive',{method:'PUT',headers,body:JSON.stringify({enabled:false,scheduleMode:'bad',intervalMin:37})});
    assert.equal(invalidCadence.status,400);
    assert.equal((await (await fetch(base+'/v1/settings/proactive',{headers})).json()).scheduleMode,'ai');
    await fetch(base+'/v1/settings/proactive',{method:'PUT',headers,body:JSON.stringify({enabled:false,scheduleMode:'fixed',intervalMin:18})});
    const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jhT8AAAAASUVORK5CYII=';
    const first=await chat('MEMORY_TEST STUDIO_TEST EVENTIDE_TEST ICLOUD_TEST DREAMVAULT_TEST POSTCARDS_MEME_TEST 对线',{images:[image],stream:true});
    const earlyReader=first.clone().body.getReader();let earlyText='';
    while(!earlyText.includes('\"type\":\"text\"')){const part=await earlyReader.read();assert.ok(!part.done,'clean visible text must precede slow memory completion');earlyText+=new TextDecoder().decode(part.value);}
    assert.equal(await readFile(join(dir,'memory-done'),'utf8').then(()=>true,()=>false),false,'frontend receives visible text before the memory service completes');
    assert.ok(!earlyText.includes('<memory>'),'private metadata is never streamed');
    earlyReader.releaseLock();
    await writeFile(join(dir,'release-memory'),'release');
    assert.equal(first.status,200,await first.clone().text());
    const stream=await first.text();assert.match(stream, /"type":"text"/);assert.match(stream,/"type":"complete"/);assert.ok(!stream.includes('<memory>'));
    assert.equal((await readFile(writes,'utf8')).trim().split('\n').length,1,'retrieval never writes; only the hidden memory tag adds one memory');
    const firstArchive = JSON.parse(await readFile(join(dir,'threads.json'),'utf8')).default.messages;
    const drawing = firstArchive.at(-1).toolCalls.find(call => call.name === 'lumi_chibi_send');
    assert.equal(drawing.succeeded,true);
    const drawingReceipt = JSON.parse(drawing.result);
    const actualPNG = await fetch(base + new URL(drawingReceipt.photo.imageURL).pathname, {headers});
    assert.equal(actualPNG.status,200);
    assert.equal(Buffer.from(await actualPNG.arrayBuffer()).subarray(1,4).toString(),'PNG');
    assert.match(stream,/lumi_chibi_render/,'stream completion retains native image receipt');
    const firstCalls=await calls();assert.ok(firstCalls[0].input[0].message.content.some(b=>b.type==='image'));
    assert.equal(firstArchive.find(m=>m.role==='user').captionProvided,true);
    assert.ok(firstCalls[0].registered.includes('lumi_chibi_render'), 'drawing tool is exposed through the existing SDK business bridge');
    assert.ok(firstCalls[0].registered.includes('lumi_chibi_read'));
    assert.ok(firstCalls[0].registered.includes('eventide'));
    assert.ok(firstCalls[0].registered.includes('hereabouts_location'));
    assert.match(JSON.stringify(firstCalls[0].input),/hereabouts_context/);
    assert.match(JSON.stringify(firstCalls[0].input),/合成地点/);
    assert.match(JSON.stringify(firstCalls[0].input),/&lt;test&gt;/);
    assert.ok(!JSON.stringify(firstCalls).includes('private-location-test'));
    assert.ok(!firstCalls[0].system.includes('合成地点'));
    assert.ok(firstCalls[0].registered.includes('calendar_create'));
    assert.ok(firstCalls[0].registered.some(n=>n.startsWith('lumi_calendar_')),'existing shared diary tools remain');
    assert.equal(JSON.stringify(firstCalls).includes('fake-app-password'),false);
    assert.equal(JSON.stringify(firstCalls).includes('mock@example.test'),false);
    assert.equal((await fetch(base+'/v1/icloud-calendar/connection')).status,401);
    assert.match(JSON.stringify(firstCalls[0].input),/ephemeral_state/);
    assert.equal(firstCalls.length,1,'Eventide uses no auxiliary model request');
    assert.ok(JSON.parse(await readFile(join(dir,'eventide-state.json'),'utf8')).state);
    assert.equal((await fetch(base+'/v1/eventide')).status,401);
    assert.ok(firstCalls[0].registered.includes('memory_search'));
    assert.ok(!firstCalls[0].registered.includes('memory_write') && !firstCalls[0].registered.includes('memory_update'));
    const sectionRecords=await (await fetch(base+'/v1/usage/requests',{headers})).json();
    const logID=sectionRecords.requests[0].id;
    assert.equal((await fetch(base+'/v1/usage/requests/'+logID+'/sections')).status,401);
    const manifest=await (await fetch(base+'/v1/usage/requests/'+logID+'/sections',{headers})).json();
    assert.ok(manifest.sections.some(s=>s.id==='r1-system'));
    assert.ok(!JSON.stringify(manifest).includes('MEMORY_TEST'));
    const fullSystem=await (await fetch(base+'/v1/usage/requests/'+logID+'/sections/r1-system',{headers})).json();assert.ok(fullSystem.content.includes('记忆'));
    assert.equal((await fetch(base+'/v1/settings/tag-prompts')).status,401);
    const tagList=await (await fetch(base+'/v1/settings/tag-prompts',{headers})).json();assert.equal(tagList.items.length,18);assert.ok(tagList.items.some(item=>item.id==='wake-silent'));
    const voiceBefore=await (await fetch(base+'/v1/settings/tag-prompts/voice',{headers})).json();
    const tagSave=await fetch(base+'/v1/settings/tag-prompts/voice',{method:'PUT',headers,body:JSON.stringify({prompt:voiceBefore.prompt+'标签编辑原话测试',revision:voiceBefore.revision})});assert.equal(tagSave.status,200);
    const voiceEdited=await tagSave.json();
    assert.equal((await (await fetch(base+'/v1/settings/tag-prompts/voice?original=1',{headers})).json()).prompt,voiceBefore.prompt);
    assert.equal((await fetch(base+'/v1/settings/tag-prompts/voice',{method:'PUT',headers,body:JSON.stringify({...voiceBefore,revision:voiceEdited.revision})})).status,200);
    assert.equal((await calls()).length,1,'log and prompt editing must not issue model requests');
    const originalPersona = await (await fetch(base+'/v1/settings/system-prompt',{headers})).json();
    assert.equal((await fetch(base+'/v1/settings/prompt-modules')).status,401);
    const promptModules=await (await fetch(base+'/v1/settings/prompt-modules',{headers})).json();
    assert.equal(promptModules.sdkVersion,'0.3.330');assert.equal(promptModules.modules.length,7);
    assert.equal(promptModules.modules.find(m=>m.id==='system').content,originalPersona.prompt);
    assert.ok(promptModules.modules.filter(m=>m.id!=='system').every(m=>!m.enabled&&m.content===''));
    const rules=promptModules.modules.find(m=>m.id==='rules');
    const draftResponse=await fetch(base+'/v1/settings/prompt-modules/rules',{method:'PUT',headers,body:JSON.stringify({...rules,content:' 测试草稿\r\n '})});
    assert.equal(draftResponse.status,200);const draft=await draftResponse.json();assert.equal(draft.content,' 测试草稿\r\n ');assert.equal(draft.enabled,false);
    assert.equal((await fetch(base+'/v1/settings/prompt-modules/rules',{method:'PUT',headers,body:JSON.stringify(rules)})).status,409);
    assert.equal((await calls()).length,1,'settings do not trigger model requests');
    assert.equal(await readFile(join(dir,'prompt-modules/original-system-prompt.txt'),'utf8'),originalPersona.prompt);
    const editedPersona = originalPersona.prompt + '\n用户编辑入口测试标记';
    assert.equal((await fetch(base+'/v1/settings/system-prompt',{method:'PUT',headers,body:JSON.stringify({prompt:editedPersona,revision:originalPersona.revision})})).status,200);
    const wakeBefore = await (await fetch(base+'/v1/settings/autonomy-prompt',{headers})).json();
    const wakeEdited = '自主唤醒编辑测试标记';
    assert.equal((await fetch(base+'/v1/settings/autonomy-prompt',{method:'PUT',headers,body:JSON.stringify({prompt:wakeEdited,revision:wakeBefore.revision})})).status,200);
    assert.equal((await fetch(base+'/v1/settings/autonomy-prompt',{method:'PUT',headers,body:JSON.stringify({prompt:'旧版本',revision:wakeBefore.revision})})).status,409);
    assert.equal((await fetch(base+'/v1/settings/autonomy-prompt')).status,401);
    const sceneBefore = await (await fetch(base+'/v1/settings/wake-scene-prompt',{headers})).json();
    assert.ok(!sceneBefore.prompt.includes(wakeEdited));
    console.log('harness-test-phase: restart');
    await stop();await start();
    assert.ok(firstCalls[0].registered.includes('dreamvault'));
    const dreamBase=base+'/v1/chats/default/dreamvault';
    assert.equal((await fetch(dreamBase)).status,401);
    const dreamPage=await (await fetch(dreamBase,{headers})).json();
    assert.equal(dreamPage.entries.length,1);assert.equal(dreamPage.entries[0].content,null);
    assert.ok(!JSON.stringify(dreamPage).includes('PRIVATE_DREAM_REASON'));
    assert.equal((await fetch(dreamBase+'/'+dreamPage.entries[0].id+'/take-to-chat',{method:'POST',headers,body:'{}'})).status,200);
    const second=await chat('继续聊天');assert.equal(second.status,200,await second.clone().text());
    const selectedCall=(await calls()).at(-1);assert.match(JSON.stringify(selectedCall.input),/DREAMVAULT_SELECTED_BODY/);assert.ok(!selectedCall.system.includes('DREAMVAULT_SELECTED_BODY'));
    assert.equal((await (await fetch(dreamBase+'/context',{headers})).json()).context.remaining_turns,2);
    const secondCalls=await calls();assert.equal(secondCalls[1].resume,firstCalls[0].session,'HTTP restart uses the persisted checkpoint');
    assert.ok(secondCalls[1].system.includes('用户编辑入口测试标记'), 'persona editor applies on resumed session');
    assert.ok(!JSON.stringify(secondCalls[1].input).includes('自主唤醒编辑测试标记'), 'wake-only rules stay out of daily chat');
    assert.equal((await (await fetch(base+'/v1/settings/autonomy-prompt',{headers})).json()).prompt,wakeEdited, 'wake editor survives restart');
    const imageID = 'a'.repeat(32);
    await (await import('node:fs/promises')).mkdir(join(dir,'chibi-images'),{recursive:true});
    await writeFile(join(dir,'chibi-images',imageID+'.png'),Buffer.from('fixture'));
    assert.equal((await fetch(base+'/v1/chibi/images/'+imageID+'.png')).status,401);
    const ownImage = await fetch(base+'/v1/chibi/images/'+imageID+'.png',{headers});
    assert.equal(ownImage.status,200); assert.equal(ownImage.headers.get('content-type'),'image/png');
    assert.equal(await ownImage.text(),'fixture');
    assert.equal((await fetch(base+'/v1/chibi/images/'+'b'.repeat(32)+'.png',{headers})).status,404);

    const beforeArchive=JSON.parse(await readFile(join(dir,'threads.json'),'utf8')).default.messages;
    console.log('harness-test-phase: failure');
    const failure=await chat('FAIL_HARNESS');assert.equal(failure.status,503);assert.match(await failure.text(),/SYNTHETIC_KIMI_FAILURE/);
    assert.deepEqual(JSON.parse(await readFile(join(dir,'threads.json'),'utf8')).default.messages,beforeArchive);
    assert.match(await readFile(join(dir,'request-failures.json'),'utf8'),/FAIL_HARNESS/);
    assert.equal((await calls()).length,3,'no alternate API request');
    const recovered=await chat('恢复后继续',{previousRequestFailures:[{id:'gateway-502-observation',requestId:'gateway-502-observation',message:'被网关挡住的原话',error:'HTTP 502 Bad Gateway',requestedAt:new Date().toISOString(),failedAt:new Date().toISOString()}]});
    assert.equal(recovered.status,200,await recovered.clone().text());
    const recoveredCall=(await calls())[3];assert.equal(recoveredCall.resume,firstCalls[0].session);
    const recoveredInput=JSON.stringify(recoveredCall.input);assert.match(recoveredInput,/<request_failures/);assert.match(recoveredInput,/HTTP 502 Bad Gateway/);assert.match(recoveredInput,/被网关挡住的原话/);assert.match(recoveredInput,/SYNTHETIC_KIMI_FAILURE/);
    const observed=(await JSON.parse(await readFile(join(dir,'request-failures.json'),'utf8'))).events;
    assert.ok(observed.every(row=>row.incrementalDeliveredAt),'only after the current SDK input really contains observations are they acknowledged');
    const continued=await chat('再正常续聊');assert.equal(continued.status,200,await continued.clone().text());
    const continuedInput=JSON.stringify((await calls())[4].input);assert.doesNotMatch(continuedInput,/HTTP 502 Bad Gateway/,'observations are not resent on every resume');
    console.log('harness-test-phase: removable-failure-context');
    const removable=await chat('FAIL_HARNESS_REMOVABLE');assert.equal(removable.status,503);
    const context=await (await fetch(base+'/v1/chats/default/context',{headers})).json();
    const failureRow=context.messages.find(m=>m.requestFailure && m.content.includes('FAIL_HARNESS_REMOVABLE'));
    assert.ok(failureRow,'failed request is present in the existing context selector');
    const excluded=await fetch(base+'/v1/chats/default/context',{method:'PATCH',headers,body:JSON.stringify({messageIDs:[failureRow.id]})});
    assert.equal(excluded.status,200,await excluded.clone().text());
    assert.ok(!(await excluded.json()).messages.some(m=>m.id===failureRow.id));
    assert.match(await readFile(join(dir,'request-failures.json'),'utf8'),/FAIL_HARNESS_REMOVABLE/,'diagnostic archive remains intact');
    await stop();await start();
    const afterExclusion=await chat('选中的失败记录删除后继续');assert.equal(afterExclusion.status,200,await afterExclusion.clone().text());
    const cleanCall=(await calls()).at(-1);assert.equal(cleanCall.resume,firstCalls[0].session,'exclusion never silently creates another session');
    assert.doesNotMatch(JSON.stringify(cleanCall.input),/FAIL_HARNESS_REMOVABLE/,'excluded failure is absent from subsequent SDK input');
    console.log('harness-test-phase: manual-clean-compaction');
    assert.equal((await fetch(base+'/v1/chats/default/context/compact',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,401);
    const cleanArchiveBefore=JSON.parse(await readFile(join(dir,'threads.json'),'utf8')).default.messages;
    const cleanId='manual-clean-test-123';
    const cleanStart=await fetch(base+'/v1/chats/default/context/compact',{method:'POST',headers,body:JSON.stringify({requestId:cleanId,excludeImages:true,excludeFailures:true})});
    assert.equal(cleanStart.status,202,await cleanStart.clone().text());
    let cleanState;
    for(let i=0;i<100;i++) {cleanState=await (await fetch(base+'/v1/chats/default/context/compact/'+cleanId,{headers})).json();if(cleanState.status!=='running')break;await new Promise(r=>setTimeout(r,25));}
    assert.equal(cleanState.status,'completed',JSON.stringify(cleanState));assert.equal(cleanState.result.rawImagesInNewWindow,0);
    assert.deepEqual(JSON.parse(await readFile(join(dir,'threads.json'),'utf8')).default.messages,cleanArchiveBefore,'manual compaction preserves the complete permanent archive');
    const summaryCall=(await calls()).at(-1);assert.equal(summaryCall.effort,'low');assert.ok(Number(summaryCall.outputLimit)>8192 && Number(summaryCall.outputLimit)<=32768);assert.deepEqual(summaryCall.registered,[]);
    const callsAfterClean=(await calls()).length;
    assert.equal((await fetch(base+'/v1/chats/default/context/compact',{method:'POST',headers,body:JSON.stringify({requestId:cleanId,excludeImages:true,excludeFailures:true})})).status,200);
    assert.equal((await calls()).length,callsAfterClean,'duplicate job never repeats a paid summary');
    const cleanChat=await chat('干净窗口继续聊');assert.equal(cleanChat.status,200,await cleanChat.clone().text());
    const cleanSDKCall=(await calls()).at(-1);assert.equal(cleanSDKCall.resume,null);
    assert.ok(!cleanSDKCall.input[0].message.content.some(b=>b.type==='image'));
    assert.doesNotMatch(JSON.stringify(cleanSDKCall.input),/SYNTHETIC_KIMI_FAILURE|FAIL_HARNESS_REMOVABLE|request_failures/);
    const cleanContext=await (await fetch(base+'/v1/chats/default/context',{headers})).json();
    assert.ok(!cleanContext.messages.some(m=>m.requestFailure || m.imageAttachmentCount>0));
    console.log('harness-test-phase: manual-window');
    // Seed an application-owned compacted window without deleting the archive.
    await stop();
    const all=JSON.parse(await readFile(join(dir,'threads.json'),'utf8'));
    const originals=Array.from({length:30},(_,i)=>({id:'tail-'+i,role:i%2?'assistant':'user',content:`最近原话 ${i}：“下次一起看星星”。`,createdAt:new Date(Date.now()-100000+i*1000).toISOString()}));
    all.default.messages.push(...originals);all.default.contextSummary='【情感与关系】我与言言记得合成约定。';all.default.compactedAt=new Date().toISOString();all.default.compactedThroughMessageId=beforeArchive.at(-1).id;all.default.activeContextStartMessageId=originals[0].id;
    await writeFile(join(dir,'threads.json'),JSON.stringify(all));await start();
    const rebuilt=await chat('换窗后继续');assert.equal(rebuilt.status,200,await rebuilt.clone().text());
    const last=(await calls()).at(-1);assert.equal(last.resume,null);assert.match(last.system,/【情感与关系】/);
    const texts=last.input[0].message.content.filter(b=>b.type==='text').map(b=>b.text);
    for(const original of originals)assert.ok(texts.some(text=>text.includes(original.content)),original.id);
    console.log('harness-test-phase: automatic-window');
    // Exercise Lumi's real automatic threshold/distiller/background commit,
    // then inspect the next SDK input rather than asking a model to remember.
    await stop();
    const older=Array.from({length:60},(_,i)=>({id:'auto-'+i,role:i%2?'assistant':'user',content:`原文编号${i}：`+'共同经历'.repeat(125),createdAt:new Date(Date.now()-120000+i*1000).toISOString()}));
    await writeFile(join(dir,'threads.json'),JSON.stringify({default:{id:'default',title:'auto',messages:older,lastMeasuredInputTokens:0}}));
    await writeFile(join(dir,'context-compression.json'),JSON.stringify({triggerTokens:10000}));
    await start();
    console.log('harness-test-phase: trigger');
    const trigger=await chat('触发自动压缩');assert.equal(trigger.status,200,await trigger.clone().text());
    let compressed;
    for(let i=0;i<100;i++){
      compressed=JSON.parse(await readFile(join(dir,'threads.json'),'utf8')).default;
      if(compressed.compactedAt)break;
      await new Promise(r=>setTimeout(r,30));
    }
    assert.ok(compressed.compactedAt,stderr);assert.match(compressed.contextSummary,/【情感与关系】/);
    assert.ok(compressed.messages.length>=62);
    for(const old of older)assert.equal(compressed.messages.find(m=>m.id===old.id)?.content,old.content);
    console.log('harness-test-phase: after-summary');
    const beforeAfterSummary=(await calls()).length;
    const after=await chat('自动换窗后继续');assert.equal(after.status,200,await after.clone().text());
    const afterCall=(await calls())[beforeAfterSummary];assert.equal(afterCall.resume,null);
    const afterTexts=afterCall.input[0].message.content.filter(b=>b.type==='text').map(b=>b.text);
    for(const old of older.slice(-28))assert.ok(afterTexts.some(text=>text.includes(old.content)),old.id);
    const route=await fetch(base+'/v1/chats/default/runtime',{headers});assert.equal((await route.json()).runtime,'kimi-harness');
    console.log('harness-test-phase: no-sleep-nag-delivery');
    const beforeNag=JSON.parse(await readFile(join(dir,'threads.json'),'utf8')).default.messages;
    const beforeNagCalls=(await calls()).length;
    const blockedNag=await chat('SLEEP_NAG_BLOCK 我还想继续聊');
    assert.equal(blockedNag.status,422,await blockedNag.clone().text());
    assert.match(await blockedNag.text(),/禁催睡保护/);
    assert.deepEqual(JSON.parse(await readFile(join(dir,'threads.json'),'utf8')).default.messages,beforeNag,'rejected drafts never enter the archive');
    assert.equal((await calls()).length,beforeNagCalls+1,'a missing/ineffective hook does not start another API request');
    const requestIndex=JSON.parse(await readFile(join(dir,'model-request-index.json'),'utf8'));
    const guardRecord=requestIndex.requests.find(r=>r.status===422);
    assert.ok(guardRecord,'rejected generation usage remains visible');assert.ok(guardRecord.inputTokens>0);assert.equal(guardRecord.cachedTokens,200);
    const bedtime=await chat('我要睡了 SLEEP_NAG_BLOCK');assert.equal(bedtime.status,200,await bedtime.clone().text());
    assert.match(JSON.parse(await readFile(join(dir,'threads.json'),'utf8')).default.messages.at(-1).content,/晚安/);
    console.log('harness-test-phase: independent-multimodal-perception');
    assert.equal((await fetch(base+'/v1/perception/settings')).status,401);
    await stop();await writeFile(join(dir,'context-compression.json'),JSON.stringify({triggerTokens:90000}));await start();
    await chat('独立感知前的正常续聊');
    const perceptionBefore=await calls(), immutableHistory=JSON.parse(await readFile(join(dir,'threads.json'),'utf8')).default.messages;
    const perceptionConfig={enabled:true,baseURL:'https://perception.test',apiKey:'separate-gemini-key',model:'custom-perception-model',protocol:'gemini'};
    const configuredPerception=await fetch(base+'/v1/perception/settings',{method:'PUT',headers,body:JSON.stringify(perceptionConfig)});
    assert.equal(configuredPerception.status,200);assert.ok(!(await configuredPerception.text()).includes('separate-gemini-key'));
    const mediaHeaders={authorization:'Bearer test-token','content-type':'video/mp4','x-file-name':encodeURIComponent('我的视频.mp4')};
    const rawMedia=Buffer.from('synthetic-original-video-with-audio');
    let media=await (await fetch(base+'/v1/perception/files',{method:'POST',headers:mediaHeaders,body:rawMedia})).json();
    for(let i=0;i<100&&media.status==='analyzing';i++){await new Promise(r=>setTimeout(r,20));media=await(await fetch(base+'/v1/perception/files/'+media.id,{headers})).json();}
    assert.equal(media.status,'ready');assert.equal((await calls()).length,perceptionBefore.length,'perception alone never calls the main model');
    const duplicateMedia=await(await fetch(base+'/v1/perception/files',{method:'POST',headers:mediaHeaders,body:rawMedia})).json();assert.equal(duplicateMedia.id,media.id);assert.equal(duplicateMedia.reused,true);
    assert.deepEqual(Buffer.from(await(await fetch(base+'/v1/perception/files/'+media.id+'/content',{headers})).arrayBuffer()),rawMedia);
    const rangeMedia=await fetch(base+'/v1/perception/files/'+media.id+'/content',{headers:{...headers,range:'bytes=0-3'}});assert.equal(rangeMedia.status,206);assert.equal(await rangeMedia.text(),'synt');
    const beforeMediaChat=(await calls()).length;
    const mediaReply=await chat('看看这个视频',{perceptionIDs:[media.id],stream:true});assert.equal(mediaReply.status,200,await mediaReply.clone().text());assert.match(await mediaReply.text(),/"type":"complete"/);
    const mediaCall=(await calls())[beforeMediaChat];assert.equal(mediaCall.session,perceptionBefore.at(-1).session);assert.equal(mediaCall.system,perceptionBefore.at(-1).system,'media changes no stable system prefix');
    assert.match(JSON.stringify(mediaCall.input),/00:01 人物挥手/);assert.match(JSON.stringify(mediaCall.input),/音轨说/);assert.ok(!JSON.stringify(mediaCall.input).includes(rawMedia.toString('base64')),'only perception text reaches main model');
    const afterMediaArchive=JSON.parse(await readFile(join(dir,'threads.json'),'utf8')).default.messages;
    for(const original of immutableHistory)assert.deepEqual(afterMediaArchive.find(m=>m.id===original.id),original,'old history is unchanged');
    assert.equal(afterMediaArchive.at(-2).mediaPerceptions[0].id,media.id);
    const usageMedia=await(await fetch(base+'/v1/perception/usage',{headers})).json();assert.equal(usageMedia.requests.length,1);assert.equal(usageMedia.requests[0].usage.promptTokenCount,200);
    let voiceMedia=await(await fetch(base+'/v1/perception/files',{method:'POST',headers:{...mediaHeaders,'content-type':'audio/mp4'},body:Buffer.from('native press-to-record audio')})).json();
    for(let i=0;i<100&&voiceMedia.status==='analyzing';i++){await new Promise(r=>setTimeout(r,20));voiceMedia=await(await fetch(base+'/v1/perception/files/'+voiceMedia.id,{headers})).json();}
    const voiceReply=await chat('（语音消息）',{perceptionIDs:[voiceMedia.id],contentType:'perception_voice'});assert.equal(voiceReply.status,200,await voiceReply.clone().text());
    const voicePayload=await voiceReply.json();assert.equal(voicePayload.userMessage.contentType,'perception_voice');assert.equal(voicePayload.userMessage.mediaPerceptions[0].mimeType,'audio/mp4');
    const failedUpload=await(await fetch(base+'/v1/perception/files',{method:'POST',headers:{...mediaHeaders,'content-type':'audio/wav'},body:Buffer.from('FAIL_MEDIA')})).json();
    let failedMedia=failedUpload;for(let i=0;i<100&&failedMedia.status==='analyzing';i++){await new Promise(r=>setTimeout(r,20));failedMedia=await(await fetch(base+'/v1/perception/files/'+failedMedia.id,{headers})).json();}
    assert.equal(failedMedia.status,'error');const beforeFailedMedia=(await calls()).length;
    assert.equal((await chat('感知失败不能调用主模型',{perceptionIDs:[failedMedia.id]})).status,409);
    await fetch(base+'/v1/perception/files/'+failedMedia.id+'/retry',{method:'POST',headers});
    assert.equal((await calls()).length,beforeFailedMedia,'standalone analysis retry never triggers main model');
    const geminiCalls=(await readFile(join(dir,'perception-calls.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);
    assert.equal(geminiCalls[0].contents.length,1);assert.ok(!JSON.stringify(geminiCalls).includes('用户编辑入口测试标记'));assert.ok(!JSON.stringify(geminiCalls).includes('已存在的合成记忆'));

    const onlyPhoto=await chat('',{images:[image]});assert.equal(onlyPhoto.status,200,await onlyPhoto.clone().text());
    const onlyPhotoPayload=await onlyPhoto.json();assert.equal(onlyPhotoPayload.userMessage.captionProvided,false);assert.equal(onlyPhotoPayload.userMessage.content,'（发送了图片）');
    assert.doesNotMatch(onlyPhotoPayload.userMessage.content,/描述|看看/);
    const explicitPhoto=await chat('请描述这张图片。',{images:[image]});assert.equal(explicitPhoto.status,200,await explicitPhoto.clone().text());
    assert.equal((await explicitPhoto.json()).userMessage.captionProvided,true,'explicit user captions must not be confused with legacy generated defaults');
    console.log('harness-test-phase: large-original-tail');
    await stop();
    const largeTailEnv={LUMI_KIMI_CODE_CONTEXT_TOKENS:'1048576',LUMI_HARNESS_TAIL_MIN_TURNS:'40',LUMI_HARNESS_TAIL_MAX_TURNS:'50',LUMI_HARNESS_TAIL_TARGET_TOKENS:'100000'};
    const extended=Array.from({length:120},(_,i)=>({id:'extended-'+i,role:i%2?'assistant':'user',content:`完整原文${i}：“约定一直有效”。`+'共同经历'.repeat(125),createdAt:new Date(Date.now()-120000+i*1000).toISOString()}));
    const previousCompactedAt=new Date(Date.now()-1000).toISOString();
    await writeFile(join(dir,'threads.json'),JSON.stringify({default:{id:'default',title:'extended',messages:extended,chatRuntime:'kimi-harness',lastMeasuredInputTokens:0,contextSummary:'【情感与关系】原有情感摘要。',compactedAt:previousCompactedAt,compactedThroughMessageId:'extended-89',activeContextStartMessageId:'extended-90'}}));
    await writeFile(join(dir,'context-compression.json'),JSON.stringify({triggerTokens:900000}));await start(largeTailEnv);
    const extendedResponse=await chat('SDK_TRANSCRIPT_FULL 提高保留原文测试');assert.equal(extendedResponse.status,200,await extendedResponse.clone().text());
    let extendedState;for(let i=0;i<500;i++){extendedState=JSON.parse(await readFile(join(dir,'threads.json'),'utf8')).default;if(extendedState.compactedAt&&extendedState.compactedAt!==previousCompactedAt)break;await new Promise(r=>setTimeout(r,30));}
    assert.ok(extendedState.compactedAt,stderr);assert.equal(extendedState.activeContextStartMessageId,'extended-22');
    for(const original of extended)assert.equal(extendedState.messages.find(m=>m.id===original.id)?.content,original.content);
    const beforeResumeLarge=(await calls()).length;
    const resumeLarge=await chat('压缩后继续');assert.equal(resumeLarge.status,200,await resumeLarge.clone().text());
    const largeCall=(await calls())[beforeResumeLarge];
    assert.ok(!largeCall.system.includes('当前任务：由你整理'));assert.equal(largeCall.resume,null,'only the completed compaction rebuilds');
    const largeTexts=largeCall.input[0].message.content.filter(b=>b.type==='text').map(b=>b.text);
    for(const original of extended.slice(22))assert.ok(largeTexts.some(text=>text.includes(original.content)),original.id);
    const largeInfo=await(await fetch(base+'/v1/chats/default/runtime',{headers})).json();
    assert.equal(largeInfo.harness.contextPolicy.preservedTailMinTurns,40);assert.equal(largeInfo.harness.contextPolicy.preservedTailMaxTurns,50);assert.equal(largeInfo.harness.contextPolicy.preservedTailTargetTokens,100000);

    console.log('harness-test-phase: few-visible-turns-large-sdk-context');
    await stop();const few=extended.slice(0,16);
    await writeFile(join(dir,'threads.json'),JSON.stringify({default:{id:'default',messages:few,chatRuntime:'kimi-harness',lastMeasuredInputTokens:0}}));
    await writeFile(join(dir,'context-compression.json'),JSON.stringify({triggerTokens:900000}));await start(largeTailEnv);
    const hiddenFull=await chat('SDK_TRANSCRIPT_FULL');assert.equal(hiddenFull.status,200,await hiddenFull.clone().text());
    let fewState;for(let i=0;i<500;i++){fewState=JSON.parse(await readFile(join(dir,'threads.json'),'utf8')).default;if(fewState.compactedAt)break;await new Promise(r=>setTimeout(r,30));}
    assert.ok(fewState.compactedAt,stderr);assert.equal(fewState.activeContextStartMessageId,'extended-0');
    const beforeAfterFew=(await calls()).length;
    const afterFew=await chat('所有最近原文保留');assert.equal(afterFew.status,200,await afterFew.clone().text());
    const fewCall=(await calls())[beforeAfterFew];
    assert.ok(!fewCall.system.includes('当前任务：由你整理'));assert.equal(fewCall.resume,null);
    const fewTexts=fewCall.input[0].message.content.filter(b=>b.type==='text').map(b=>b.text);
    for(const original of few)assert.ok(fewTexts.some(text=>text.includes(original.content)),original.id);
    console.log('harness-test-phase: switch-sdk-model-while-busy');
    const countBeforeBusy=(await calls()).length;
    const busyChat=chat('SDK_SWITCH_WHILE_BUSY');
    for(let i=0;i<100&&(await calls()).length===countBeforeBusy;i++)await new Promise(r=>setTimeout(r,10));
    const busyCall=(await calls()).at(-1);
    const nextModel=await fetch(base+'/v1/chats/default/runtime',{method:'PUT',headers,body:JSON.stringify({runtime:'kimi-harness',sdkModel:'k3'})});
    assert.equal(nextModel.status,200,await nextModel.clone().text());assert.equal((await nextModel.json()).harness.model,'k3');
    assert.equal((await fetch(base+'/v1/chats/default/runtime',{method:'PUT',headers,body:JSON.stringify({runtime:'api'})})).status,409,'provider changes still wait for the in-flight generation');
    assert.equal((await busyChat).status,200);
    const switchedReply=await chat('PROTOCOL_WRAPPER_TEST');assert.equal(switchedReply.status,200,await switchedReply.clone().text());
    const shown=await switchedReply.json();assert.equal(shown.assistantMessage.content,'干净正文。');
    const switchedCall=(await calls()).at(-1);assert.equal(switchedCall.model,'k3');assert.equal(switchedCall.resume,busyCall.session,'next model uses the existing session');
    {
    console.log('harness-test-phase: disconnected-stream-recovery');
    const revisionURL=base+'/v1/chats/default/history-revision';
    assert.equal((await fetch(revisionURL)).status,401);
    const priorRevision=await (await fetch(revisionURL,{headers})).json();
    const requestID='disconnect-test-12345';
    const beforeDisconnect=(await calls()).length;
    const controller=new AbortController();
    let earlyResponse;
    const interrupted=fetch(base+'/v1/chats/default/messages',{method:'POST',headers:{...headers,'idempotency-key':requestID},signal:controller.signal,body:JSON.stringify({content:'SDK_SWITCH_WHILE_BUSY',stream:true})}).then(async r=>{earlyResponse=r;await r.text();},()=>{}).catch(()=>{});
    for(let i=0;i<200&&(await calls()).length===beforeDisconnect;i++)await new Promise(r=>setTimeout(r,10));
    assert.equal((await calls()).length,beforeDisconnect+1);
    assert.match(earlyResponse?.headers.get('content-type')||'',/text\/event-stream/,'stream must open before the model finishes thinking');
    controller.abort();await interrupted;
    let recovered;
    for(let i=0;i<300;i++){
      const revision=await(await fetch(revisionURL,{headers})).json();
      if(revision.lastMessageID!==priorRevision.lastMessageID){recovered=revision;break;}
      await new Promise(r=>setTimeout(r,20));
    }
    assert.ok(recovered,'generation must persist after client disconnect');
    const recoveredPage=await(await fetch(base+'/v1/chats/default?limit=100',{headers})).json();
    const recoveredUser=recoveredPage.messages.find(m=>m.requestId===requestID);
    assert.ok(recoveredUser,'recovery exposes the request receipt to reconcile the optimistic bubble');
    assert.equal(recoveredPage.messages.at(-1).id,recovered.lastMessageID);
    assert.equal((await calls()).length,beforeDisconnect+1,'read-only recovery never repeats generation');
    await stop();await start();
    assert.equal((await(await fetch(revisionURL,{headers})).json()).lastMessageID,recovered.lastMessageID,'reopening after backend restart retains completed reply');
    }
    {
    console.log('harness-test-phase: native-felt-invitation');
    const beforeFelt=(await calls()).at(-1);
    const beforeFeltCount=(await calls()).length;
    const beforeHistory=await (await fetch(base+'/v1/chats/default/history-revision',{headers})).json();
    const session=await fetch(base+'/v1/companions/moon-felt/session',{method:'POST',headers});assert.equal(session.status,200);
    const cookie=session.headers.get('set-cookie').split(';')[0];
    const game=async(path,body)=>{const r=await fetch(base+'/v1/companions/moon-felt/api/'+path,{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(body)});assert.equal(r.status,200);return r.json();};
    const state={template:'cat',grid:Array(15).fill('....0000000....'),progress:0};
    const auth=await game('create',{state});
    const sync={...auth,state,wake:true,reply:'帮我戳一只',messageId:'felt-sdk-test'};
    assert.equal((await game('sync',sync)).delivered,true);
    let answer;
    for(let i=0;i<300;i++){answer=await game('sync',sync);if(answer.note==='我来帮你戳一只。')break;await new Promise(r=>setTimeout(r,20));}
    assert.equal(answer.note,'我来帮你戳一只。',stderr.slice(-2500));assert.equal(answer.agent,'沈屿');
    assert.equal((await calls()).length,beforeFeltCount+1,'one invitation issues one bounded main-model task');
    const gameCall=(await calls()).at(-1);assert.equal(gameCall.resume,null,'game task never resumes or mutates the chat session');
    const afterHistory=await (await fetch(base+'/v1/chats/default/history-revision',{headers})).json();assert.equal(afterHistory.lastMessageID,beforeHistory.lastMessageID,'game messages stay on the workbench');
    const afterGame=await chat('工坊结束继续聊天');assert.equal(afterGame.status,200,await afterGame.clone().text());assert.equal((await calls()).at(-1).resume,beforeFelt.session,'normal chat retains original SDK session');
    }
    const changed=await fetch(base+'/v1/chats/default/runtime',{method:'PUT',headers,body:JSON.stringify({runtime:'api'})});assert.equal(changed.status,200);
    assert.equal((await changed.json()).runtime,'api');
  } finally {await stop();await rm(dir,{recursive:true,force:true});}
});
