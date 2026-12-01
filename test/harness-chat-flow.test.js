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
 await appendFile(${JSON.stringify(capture)},JSON.stringify({resume:options.resume||null,session,system:typeof options.systemPrompt==='string'?options.systemPrompt:options.systemPrompt.prompt,input,tools:options.tools,registered:options.mcpServers.lumi.tools.map(t=>t.name)})+'\\n');
 yield {type:'system',subtype:'init',apiKeySource:'ANTHROPIC_API_KEY',session_id:session};
 if(current.split('<request_failures')[0].includes('FAIL_HARNESS'))throw new Error('SYNTHETIC_KIMI_FAILURE');
 const summarizing=(typeof options.systemPrompt==='string'?options.systemPrompt:options.systemPrompt.prompt).includes('当前任务：由你整理');
 let text='测试回复';
 if(current.includes('SLEEP_NAG_BLOCK')){if(!options.hooks.Stop?.length)throw Error('MISSING_STOP_HOOK');text='早点睡，晚安。';}
 if(!summarizing&&current.includes('MEMORY_TEST')){const tools=options.mcpServers.lumi.tools;await tools.find(t=>t.name==='memory_search').handler({query:'共同回忆'});if(tools.some(t=>['memory_write','memory_update'].includes(t.name)))throw Error('MEMORY_WRITE_TOOL_MUST_BE_DISABLED');text+='<memory>合成记忆</memory>';}
 if(!summarizing&&current.includes('STUDIO_TEST')){const tools=options.mcpServers.lumi.tools;const read=await tools.find(t=>t.name==='lumi_chibi_read').handler({path:'templates/小狐狸1.chibi.json'});const document=JSON.parse(JSON.parse(read.content[0].text).content);const preview=await tools.find(t=>t.name==='lumi_chibi_render').handler({document,preview_only:true});if(!preview.content.some(c=>c.type==='image'))throw Error('missing visual preview');const draft=JSON.parse(preview.content[0].text);await tools.find(t=>t.name==='lumi_chibi_send').handler({draft_id:draft.draft_id,caption:'本地模拟画作'});}
 if((typeof options.systemPrompt==='string'?options.systemPrompt:options.systemPrompt.prompt).includes('当前任务：由你整理'))text='<context_summary>【情感与关系】我与言言记得合成约定，原话“下次一起看星星”。未完成：继续聊天。</context_summary>';
 yield {type:'stream_event',event:{type:'message_start',message:{id:'m',usage:{input_tokens:current.includes('SDK_TRANSCRIPT_FULL')?900000:100,cache_read_input_tokens:200}}}};
 yield {type:'stream_event',event:{type:'content_block_delta',delta:{type:'text_delta',text}}};
 yield {type:'assistant',message:{id:'m',content:[{type:'text',text}]}};
 yield {type:'result',subtype:'success',is_error:false,session_id:session,stop_reason:'end_turn',usage:{input_tokens:current.includes('SDK_TRANSCRIPT_FULL')?900000:100,cache_read_input_tokens:200,output_tokens:10}};
}};}`);
  await writeFile(loader,`export async function resolve(specifier,context,next){if(specifier==='@anthropic-ai/claude-agent-sdk')return {url:${JSON.stringify(new URL('file://'+fake).href)},shortCircuit:true};return next(specifier,context);}`);
  await writeFile(preload,`import {register} from 'node:module';import {appendFile} from 'node:fs/promises';register(${JSON.stringify(new URL('file://'+loader).href)},import.meta.url);
const real=globalThis.fetch;globalThis.fetch=async(url,options={})=>{
 const u=String(url);if(u.includes('perception.test')){await appendFile(${JSON.stringify(join(dir,'perception-calls.jsonl'))},options.body+'\\n');const b=JSON.parse(options.body);if(b.contents[0].parts[0].inlineData?.data===Buffer.from('FAIL_MEDIA').toString('base64'))return Response.json({error:{message:'synthetic perception failure'}},{status:503});return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:'00:01 人物挥手，音轨说“你好”，伴有鸟鸣。'}]}}],usageMetadata:{promptTokenCount:200,totalTokenCount:220,candidatesTokenCount:20}});}if(u.startsWith('http://127.0.0.1:')&&!u.includes(':1/'))return real(url,options);
 if(u.includes('/nook/memories')){await appendFile(${JSON.stringify(writes)},options.body+'\\n');return Response.json({ok:true});}
 if(u.includes('/nook/recall'))return Response.json({related:'已存在的合成记忆'});
 if(u.includes('model.test'))throw new Error('API_FALLBACK_FORBIDDEN');
 return Response.json({});};`);
  let child,stderr='';
  async function start(extraEnv={}){
    stderr='';child=spawn(process.execPath,['--import',preload,'src/index.js'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),LUMI_DATA_DIR:dir,LUMI_PUSH_API_TOKEN:'test-token',LUMI_HARNESS_ENABLED:'true',LUMI_CHAT_RUNTIME:'kimi-harness',LUMI_KIMI_CODE_API_KEY:'fake-key',LUMI_KIMI_CODE_CONTEXT_TOKENS:'100000',LUMI_MEMORY_API_URL:'https://memory.test',LUMI_CACHE_KEEPALIVE_ENABLED:'false',LUMI_PROMISE_ALARM_ENABLED:'false',LUMI_BACKGROUND_PULSE_MS:'600000',DUETTO_INTERNAL_PORT:String(duettoTestPort),...extraEnv},stdio:['ignore','pipe','pipe']});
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
    const cadence=await cadenceResponse.json();assert.equal(cadence.intervalMin,18);assert.equal(cadence.intervalMax,18);
    const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jhT8AAAAASUVORK5CYII=';
    const first=await chat('MEMORY_TEST STUDIO_TEST',{images:[image],stream:true});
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
    assert.ok(firstCalls[0].registered.includes('memory_search'));
    assert.ok(!firstCalls[0].registered.includes('memory_write') && !firstCalls[0].registered.includes('memory_update'));
    const originalPersona = await (await fetch(base+'/v1/settings/system-prompt',{headers})).json();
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
    const second=await chat('继续聊天');assert.equal(second.status,200,await second.clone().text());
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
    const changed=await fetch(base+'/v1/chats/default/runtime',{method:'PUT',headers,body:JSON.stringify({runtime:'api'})});assert.equal(changed.status,200);
    assert.equal((await changed.json()).runtime,'api');
  } finally {await stop();await rm(dir,{recursive:true,force:true});}
});
