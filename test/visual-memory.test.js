import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm,readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createVisualMemory,visualSourceMessage,visualParts } from '../src/visual-memory.js';
import { TOOL_IMAGES,sdkToolResponse } from '../src/tool-media.js';
const python=process.env.LUMI_TEST_VISUAL_PYTHON;
const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAgUlEQVR4nNXOMREAIBDAsFJxzPhXgQRE/MA1CrLuPpRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMRJnMT5OzD1AMRPAgbHkXdiAAAAAElFTkSuQmCC';
const config={enabled:true,baseURL:'https://fixture.invalid/v1',apiKey:'secret-fixture',protocol:'openai',embeddingModel:'google/gemini-embedding-2',captionModel:'flash-lite',maxRequestsPerDay:100};
async function setup(t){const dir=await mkdtemp(join(tmpdir(),'lumi-visual-'));const threads={default:{id:'default',messages:[]}};const requests=[];
 const vm=createVisualMemory(dir,{python,readThreads:async()=>threads,fetchImpl:async(url,options)=>{const b=JSON.parse(options.body);requests.push({url,b});
 if(url.endsWith('/embeddings')){if(typeof b.input==='object')assert.equal(b.input.content[0].type,'image_url');return Response.json({data:[{embedding:[1,.01,.02]}],usage:{prompt_tokens:16,total_tokens:16}});}
 return Response.json({choices:[{message:{content:'红色杯子样图'}}],usage:{prompt_tokens:32,completion_tokens:8,total_tokens:40}});
 }});t.after(async()=>{await vm.close();await rm(dir,{recursive:true,force:true});});return {vm,threads,requests,dir};}
test('disabled has no provider/process work; source exclusions are authoritative',async t=>{const {vm,requests}=await setup(t);assert.deepEqual(await vm.prepare({id:'default'},null),{text:'',images:[]});assert.equal(requests.length,0);
 const m={id:'m',role:'user',createdAt:'2026-12-15T00:00:00Z',content:'原话',modelImageIDs:['a']};assert.equal(visualSourceMessage({id:'default',messages:[m],contextExcludedMessageIDs:['m']},m).active,false);
 const result=visualParts([{type:'image',data:'base64',mimeType:'image/png'},{type:'text',text:'原话'}]);assert.equal(result.images.length,1);assert.equal(result.text,'原话');});
test('provider caches across identical calls, enforces daily cap, and stores counts without raw images or keys', {skip:!python},async t=>{const {vm,requests,dir}=await setup(t);await vm.save({...config,maxRequestsPerDay:1});
 await vm._provider({kind:'text_embedding',text:'同一查询'});await vm._provider({kind:'text_embedding',text:'同一查询'});assert.equal(requests.length,1);
 await assert.rejects(vm._provider({kind:'text_embedding',text:'另一个查询'}),/上限/);const rows=JSON.parse(await readFile(join(dir,'visual-memory','usage.json')));assert.equal(rows.length,1);assert(!JSON.stringify(rows).includes('secret-fixture'));});
test('real upstream worker indexes image, links followup, opens evidence; removing source prevents reuse', {skip:!python,timeout:30000},async t=>{const {vm,threads,requests}=await setup(t);await vm.save(config);
 const user={id:randomUUID(),role:'user',content:'这张杯子我喜欢',createdAt:new Date().toISOString()};threads.default.messages.push(user);
 await vm.prepare(threads.default,user,[image]);await vm._rpc('drain');
 const first=await vm.status();assert.equal(first.index.events,1);assert.equal(first.index.images,1);
 const reply={id:randomUUID(),role:'assistant',content:'原本的回复',createdAt:new Date().toISOString()};threads.default.messages.push(reply);await vm.record(threads.default,reply);
 const follow={id:randomUUID(),role:'user',content:'最后选第一张',createdAt:new Date().toISOString()};threads.default.messages.push(follow);await vm.prepare(threads.default,follow);await vm._rpc('drain');assert.equal((await vm.status()).index.followups,1);
 const opened=await vm.recall(threads.default,{action:'open',image_id:user.id+':0'});assert.equal(opened[TOOL_IMAGES].length,1);assert(!JSON.stringify(opened).includes('base64'));assert.equal(sdkToolResponse(opened).content.some(p=>p.type==='image'),true);
 const paidImage=requests.filter(r=>typeof r.b.input==='object').length;assert.equal(paidImage,1);
 const again={id:randomUUID(),role:'user',content:'又发同一张',createdAt:new Date().toISOString()};threads.default.messages.push(again);await vm.prepare(threads.default,again,[image]);await vm._rpc('drain');assert.equal(requests.filter(r=>typeof r.b.input==='object').length,paidImage);
 threads.default.contextExcludedMessageIDs=[user.id];const removed=await vm.recall(threads.default,{action:'open',image_id:user.id+':0'});assert.equal((removed[TOOL_IMAGES]||[]).length,0);
});
test('worker startup failure disables the feature rather than reporting an enabled but unusable module',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'lumi-visual-missing-python-'));const vm=createVisualMemory(dir,{python:join(dir,'missing-interpreter')});
 t.after(async()=>{await vm.close();await rm(dir,{recursive:true,force:true});});
 await assert.rejects(vm.save(config),/启动失败|停止/);assert.equal((await vm.settings()).enabled,false);
});
