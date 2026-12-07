import {readableRequestSection} from '../src/readable-request-section.js';
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {requestLogSections} from '../src/request-log-sections.js';
import {createModelRequestStore} from '../src/model-request-store.js';
import {openTagPrompts} from '../src/tag-prompts.js';import {CHAT_FEATURE_PROMPT} from '../src/chat-system-prompt.js';import {promptText} from '../src/prompt-files.js';

test('all final fields and message blocks are retained in independently readable categories',()=>{
 const body={system:[{type:'text',text:'SYSTEM'}],model:'model',cache_control:{type:'ephemeral'},tools:[{name:'tool'}],messages:[{role:'user',content:[{type:'text',text:'<system-reminder>CLAUDE RULES STYLE HOOK</system-reminder>'},{type:'text',text:'HISTORY'}]},{role:'assistant',content:[{type:'thinking',thinking:'THOUGHT'},{type:'tool_use',id:'t',name:'tool',input:{q:'FULL'}}]},{role:'user',content:[{type:'tool_result',tool_use_id:'t',content:'RESULT'},{type:'text',text:'CURRENT'}]}]};
 const sections=requestLogSections({requestJSON:JSON.stringify({source:'sdk_upstream_http',requests:[{body,status:200}]}),responseJSON:'{"content":"REPLY"}'});
 const all=sections.map(s=>s.content).join('\n');for(const marker of ['SYSTEM','CLAUDE RULES STYLE HOOK','HISTORY','THOUGHT','FULL','RESULT','CURRENT','ephemeral','REPLY'])assert.ok(all.includes(marker),marker);
 assert.ok(sections.find(s=>s.id==='r1-native').content.includes('HOOK'));
 assert.ok(sections.find(s=>s.id==='r1-current').content.includes('CURRENT'));
 const blocks=sections.filter(s=>['r1-native','r1-current','r1-history','r1-tools'].includes(s.id)).flatMap(s=>JSON.parse(s.content));
 assert.equal(blocks.length,6);for(const item of blocks)assert.deepEqual(item.content,body.messages[item.messageIndex].content[item.blockIndex]);
});
test('manifest excludes large text; expanding one category reads its complete persisted text',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'lumi-lazy-sections-'));
 try{
  const text='上下文'.repeat(500000),store=createModelRequestStore(dir);
  await store.append({id:'one',createdAt:new Date().toISOString(),requestJSON:JSON.stringify({source:'sdk_upstream_http',requests:[{body:{system:text,messages:[{role:'user',content:'现在'}]}}]}),responseJSON:'{}'});
  const manifest=await store.sections('one');assert.ok(JSON.stringify(manifest).length<3000);
  assert.equal((await store.section('one','r1-system')).content,text);
  assert.equal(await store.section('one','../../escape'),null);assert.equal(await store.sections('missing'),null);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('tag introductions default to exact old bytes; independent edits, conflicts, original reset and persistence',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'lumi-tag-prompts-'));
 try{
  let store=openTagPrompts(dir);let all=await store.all();
  assert.equal(['memory','voice','emotion','gallery','tools','monologue'].map(id=>all[id]).join(''),CHAT_FEATURE_PROMPT);
  for(let i=1;i<=8;i++)assert.equal(all['rules-0'+i],promptText('rules-0'+i));
  const silent=await store.get('wake-silent');
  assert.equal(silent.prompt,'回复 [[LUMI_SILENT_WAKE]] 可选择这次不发消息。');
  assert.ok(store.list().some(item=>item.id==='wake-silent'));
  const editedSilent='自定义说明：可以用 [[LUMI_SILENT_WAKE]]。';
  const changed=await store.save('wake-silent',{prompt:editedSilent,revision:silent.revision});
  const resumed=openTagPrompts(dir);assert.equal((await resumed.get('wake-silent')).prompt,editedSilent);
  assert.equal((await resumed.get('wake-silent',true)).prompt,silent.prompt);
  assert.equal(await store.save('wake-silent',{prompt:'old',revision:silent.revision}),null);
  await store.save('wake-silent',{prompt:silent.prompt,revision:changed.revision});
  assert.equal((await store.get('wake-silent')).prompt,silent.prompt);
  const old=await store.get('voice'),text=' 我的说明\r\n ';
  await store.save('voice',{prompt:text,revision:old.revision});assert.equal(await store.save('voice',{prompt:'stale',revision:old.revision}),null);
  store=openTagPrompts(dir);assert.equal((await store.get('voice')).prompt,text);assert.equal((await store.get('voice',true)).prompt,old.prompt);
  assert.equal((await store.get('memory')).prompt,all.memory);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('display decodes real newlines, preserves literal escapes and every field without changing stored content',()=>{
 const raw=JSON.stringify([{message:{role:'user'},content:{type:'text',text:'第一段\n\n第二段\n字面量\\n不转换'},other:'保留未知字段'}]);
 const shown=readableRequestSection(raw);assert.ok(shown.includes('第一段\n\n第二段'));assert.ok(shown.includes('字面量\\n不转换'));assert.ok(shown.includes('保留未知字段'));assert.ok(shown.includes('角色\nuser'));
 assert.equal(readableRequestSection(' 已经分好段\n\n原样保留 '),' 已经分好段\n\n原样保留 ');
});
