import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {openPromptModules,defaultPromptModules,prepareNativePrompts,promptModulesRevision} from '../src/prompt-modules.js';
import {CHAT_PROMPT_SEPARATOR} from '../src/chat-system-prompt.js';
import {createHarnessRuntime} from '../src/harness-runtime.js';
const hash=s=>createHash('sha256').update(s).digest('hex');
test('independent persistence, conflicts, disabled drafts and immutable verbatim original',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'lumi-modules-store-'));let original=' 原文\n\n🐈\r\n 不准改 ';const initial=original;
 const options={directory,readSystem:async()=>original,saveSystem:async(text,revision)=>{assert.equal(revision,hash(original));original=text;return true;}};
 try{
  let store=await openPromptModules(options);const list=await store.list();
  assert.equal(list.modules.length,7);assert.equal(list.modules.find(m=>m.id==='system').content,initial);
  assert.ok(list.modules.filter(m=>m.id!=='system').every(m=>!m.enabled&&m.content===''));
  const rules=await store.get('rules');const draft=await store.save('rules',{...rules,content:' 草稿\n'});
  assert.equal(promptModulesRevision(JSON.parse(await readFile(join(directory,'modules.json'))).modules),null);
  await assert.rejects(store.save('rules',{...rules,content:'旧版本'}),e=>e.statusCode===409);
  await store.save('rules',{...draft,enabled:true});
  const system=await store.get('system');await store.save('system',{...system,enabled:false});assert.equal(original,initial);
  const disabled=await store.get('system');await store.save('system',{...disabled,content:' 新原文\r\n '});
  store=await openPromptModules(options);assert.equal((await store.get('system')).content,' 新原文\r\n ');
  assert.equal(await readFile(join(directory,'original-system-prompt.txt'),'utf8'),initial);
  assert.equal((await stat(join(directory,'modules.json'))).mode&0o777,0o600);
  const skill=await store.get('skills');await assert.rejects(store.save('skills',{...skill,content:'!`echo unsafe`'}),/内联 Shell/);
 }finally{await rm(directory,{recursive:true,force:true});}
});
test('native owned files, exact bodies, hooks, toggles and unchanged default prefix',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'lumi-modules-files-')),cwd=join(directory,'workspace');
 const persona=' 原人格\r\n ';const system=persona+CHAT_PROMPT_SEPARATOR+'功能协议';const modules=defaultPromptModules();
 const prepare=()=>prepareNativePrompts({directory,cwd,system,persona,modules});
 try{
  const base=await prepare();assert.equal(base.system,system);assert.equal(base.revision,null);assert.equal(base.extraTokens,0);
  assert.deepEqual(base.promptOptions,{skills:[],tools:[],settings:{},hookData:{}});
  await assert.rejects(readFile(join(cwd,'prompts/effective-persona.md')),e=>e.code==='ENOENT');
  const path=join(cwd,'CLAUDE.md'),mtime=(await stat(path)).mtimeMs;
  assert.equal(await readFile(path,'utf8'),'');
  await prepare();assert.equal((await stat(path)).mtimeMs,mtime);
  for(const id of ['claude','rules','outputStyle','skills','hooks','persona'])modules[id]={...modules[id],enabled:true,content:` ${id}正文\r\n `};
  modules.skills.description='何时使用';
  const active=await prepare();assert.equal(active.system,system);assert.deepEqual(active.promptOptions.tools,['Skill']);
  assert.deepEqual(active.promptOptions.settings,{outputStyle:'lumi-managed-style'});
  assert.equal(await readFile(join(cwd,'CLAUDE.md'),'utf8'),'@prompts/lumi-user-claude.md\n');
  assert.equal(await readFile(join(cwd,'prompts/lumi-user-claude.md'),'utf8'),modules.claude.content);
  assert.equal(await readFile(join(cwd,'.claude/rules/lumi-managed.md'),'utf8'),modules.rules.content);
  assert.ok((await readFile(join(cwd,'.claude/skills/lumi-user/SKILL.md'),'utf8')).endsWith(modules.skills.content));
  const hook=await active.hooks.UserPromptSubmit[0].hooks[0]({});assert.match(hook.hookSpecificOutput.additionalContext,/persona正文/);assert.match(hook.hookSpecificOutput.additionalContext,/hooks正文/);
  modules.skills.name='lumi-renamed';await prepare();
  await assert.rejects(readFile(join(cwd,'.claude/skills/lumi-user/SKILL.md')),e=>e.code==='ENOENT');
  assert.ok((await readFile(join(cwd,'.claude/skills/lumi-renamed/SKILL.md'),'utf8')).endsWith(modules.skills.content));
  await writeFile(join(cwd,'.claude/rules/other.md'),'unowned');
  for(const id of ['claude','rules','outputStyle','skills','hooks','persona'])modules[id].enabled=false;
  modules.system.enabled=false;const disabled=await prepare();assert.equal(disabled.system,'功能协议');
  assert.equal(await readFile(join(cwd,'CLAUDE.md'),'utf8'),'');
  await assert.rejects(readFile(join(cwd,'.claude/rules/lumi-managed.md')),e=>e.code==='ENOENT');
  assert.equal(await readFile(join(cwd,'.claude/rules/other.md'),'utf8'),'unowned');
 }finally{await rm(directory,{recursive:true,force:true});}
});
test('module changes resume same Session; auxiliary prompts unaffected; only managed Skill granted',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'lumi-modules-runtime-')),root=join(directory,'harness'),calls=[];
 const config={enabled:true,key:'dummy',baseURL:'https://api.kimi.com/coding/',model:'kimi-for-coding',contextTokens:262144,maxTurns:8,root};
 const sdk={tool:(...x)=>x,createSdkMcpServer:x=>x,query(args){calls.push(args);return {close(){},async *[Symbol.asyncIterator](){for await(const _ of args.prompt){}yield {type:'system',subtype:'init',apiKeySource:'ANTHROPIC_API_KEY',session_id:args.options.resume||'stable-session'};yield {type:'assistant',message:{id:'m',content:[{type:'text',text:'ok'}]}};yield {type:'result',session_id:args.options.resume||'stable-session',subtype:'success',is_error:false,result:'ok',usage:{input_tokens:2,output_tokens:1}};}};}};
 const runtime=createHarnessRuntime(config,{loadSDK:async()=>sdk});
 const turn={threadId:'one',persona:'人格',historyHash:'h',messages:[{role:'system',content:'人格'+CHAT_PROMPT_SEPARATOR+'功能'},{role:'user',content:'本轮'}]};
 try{
  const first=await runtime.run(turn);await runtime.finalize(first.receipt,'h');
  const modules=defaultPromptModules();modules.rules={enabled:true,content:'规则'};modules.skills={enabled:true,content:'正文',name:'lumi-user',description:'描述'};modules.system.enabled=false;
  await mkdir(join(directory,'prompt-modules'),{recursive:true});await writeFile(join(directory,'prompt-modules/modules.json'),JSON.stringify({modules}));
  assert.equal((await runtime.warm('one')).reason,'prompt_modules_changed');assert.equal(calls.length,1);
  const next=await runtime.run(turn);assert.equal(next.diagnostic.mode,'resume');assert.equal(calls[1].options.resume,'stable-session');assert.equal(calls[1].options.systemPrompt.prompt,'功能');
  const guard=calls[1].options.hooks.PreToolUse[0].hooks[0];
  assert.deepEqual(await guard({tool_name:'Skill',tool_input:{skill:'lumi-user'}}),{});
  for(const input of [{tool_name:'Bash'},{tool_name:'Read'},{tool_name:'Skill',tool_input:{skill:'foreign'}}])assert.equal((await guard(input)).hookSpecificOutput.permissionDecision,'deny');
  await runtime.run({...turn,scope:'auxiliary',ephemeral:true});assert.equal(calls[2].options.systemPrompt.prompt,turn.messages[0].content);assert.deepEqual(calls[2].options.skills,[]);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('migrates duplicate persona project copy without changing system or independent modules',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'lumi-dedupe-prompts-')),cwd=join(directory,'workspace');
 const persona='完整原人设\r\n🐈';const system=persona+CHAT_PROMPT_SEPARATOR+'功能';const modules=defaultPromptModules();
 modules.claude={enabled:true,content:'独立 CLAUDE.md\r\n'};
 try{
  await mkdir(join(cwd,'prompts'),{recursive:true});
  await writeFile(join(cwd,'prompts/effective-persona.md'),persona);
  await writeFile(join(cwd,'CLAUDE.md'),'@prompts/effective-persona.md\n@prompts/lumi-user-claude.md\n');
  const result=await prepareNativePrompts({directory,cwd,system,persona,modules});
  assert.equal(result.system,system);
  assert.equal(await readFile(join(cwd,'CLAUDE.md'),'utf8'),'@prompts/lumi-user-claude.md\n');
  assert.equal(await readFile(join(cwd,'prompts/lumi-user-claude.md'),'utf8'),modules.claude.content);
  await assert.rejects(readFile(join(cwd,'prompts/effective-persona.md')),e=>e.code==='ENOENT');
 }finally{await rm(directory,{recursive:true,force:true});}
});
