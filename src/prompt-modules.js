import {mkdir,readFile,writeFile,rename,unlink,lstat} from 'node:fs/promises';
import {join,dirname} from 'node:path';import {createHash,randomUUID} from 'node:crypto';
import {CHAT_PROMPT_SEPARATOR} from './chat-system-prompt.js';
export const PROMPT_SDK_VERSION='0.3.330';
export const promptModuleCatalog=[
 {id:'system',title:'System Prompt',native:true,injection:'query.options.systemPrompt（custom / snapshot:false）',timing:'下一次 CC Harness 请求；恢复原 Session，不自动换窗',hint:'现有系统提示词原文完整保存在此；服务端功能协议仍独立管理。编辑原文沿用原保存入口，启停仅作用于 SDK。'},
 {id:'outputStyle',title:'Output Styles',native:true,injection:'.claude/output-styles/lumi-managed-style.md + settings.outputStyle',timing:'下一次 SDK 进程启动 / 恢复时加载',hint:'编辑输出风格正文，由 SDK 原生加载为附加指令上下文；当前版本的线上消息结构中不属于 system 字段。'},
 {id:'claude',title:'CLAUDE.md',native:true,injection:'CLAUDE.md → @prompts/lumi-user-claude.md',timing:'settingSources:[project]；下一次 SDK 启动 / 恢复时加载',hint:'仅加载此分类中启用的正文，不自动复制 System Prompt 或人设原文。'},
 {id:'rules',title:'Rules',native:true,injection:'.claude/rules/lumi-managed.md',timing:'下一次 SDK 启动 / 恢复时原生加载',hint:'默认无 paths 条件；可写入原生 paths frontmatter。本聊天环境不开放文件工具，带路径条件的规则可能不会触发。'},
 {id:'skills',title:'Skills',native:true,injection:'.claude/skills/<名称>/SKILL.md + options.skills + Skill 工具',timing:'启动时加载名称和描述；模型调用 Skill 时按需加载正文',hint:'正文为 SKILL.md 的指令部分，名称和描述单独填写。只开放此技能，不开放 Bash / Read 等文件或命令工具。'},
 {id:'hooks',title:'Hooks',native:true,injection:'options.hooks[event] → hookSpecificOutput.additionalContext',timing:'由所选 SDK 事件触发；不会运行用户脚本',hint:'支持 UserPromptSubmit、SessionStart 和 PostToolUse。只注入这里写的文字，已有保护 Hooks 保留。'},
 {id:'persona',title:'Persona',native:false,injection:'自定义模块 → UserPromptSubmit.additionalContext',timing:'每次正常聊天 / 自主唤醒提交用户轮次时',hint:'不是 SDK 原生 Persona 字段。通过原生 UserPromptSubmit Hook 注入，不冒充系统提示词或记忆库。'}
];
const hash=x=>createHash('sha256').update(typeof x==='string'?x:JSON.stringify(x)).digest('hex');
export const defaultPromptModules=()=>Object.fromEntries(promptModuleCatalog.map(m=>[m.id,{enabled:m.id==='system',content:'',...(m.id==='hooks'?{event:'UserPromptSubmit'}:{}),...(m.id==='skills'?{name:'lumi-user',description:''}:{})}]));
const error=(message,statusCode=400)=>Object.assign(new Error(message),{statusCode});
async function atomic(path,text){await mkdir(dirname(path),{recursive:true,mode:0o700});const temp=path+'.'+randomUUID()+'.tmp';await writeFile(temp,text,{mode:0o600});try{await rename(temp,path);}finally{await unlink(temp).catch(()=>{});}}
export async function readPromptModuleState(directory){try{const d=JSON.parse(await readFile(join(directory,'modules.json'),'utf8'));return {...defaultPromptModules(),...d.modules};}catch(e){if(e.code!=='ENOENT')throw e;return defaultPromptModules();}}
export function effectivePromptModules(modules){return Object.fromEntries(Object.entries(modules).filter(([id,m])=>id==='system'?!m.enabled:m.enabled&&m.content.trim()).map(([id,m])=>[id,m]));}
export const promptModulesRevision=modules=>Object.keys(effectivePromptModules(modules)).length?hash(effectivePromptModules(modules)):null;
export async function openPromptModules({directory,readSystem,saveSystem}){
 await mkdir(directory,{recursive:true,mode:0o700});
 const initial=await readSystem();try{await writeFile(join(directory,'original-system-prompt.txt'),initial,{flag:'wx',mode:0o600});}catch(e){if(e.code!=='EEXIST')throw e;}
 let queue=Promise.resolve();
 async function moduleView(id){const info=promptModuleCatalog.find(m=>m.id===id);if(!info)throw error('未知提示词分类',404);const modules=await readPromptModuleState(directory);const m={...modules[id],...(id==='system'?{content:await readSystem()}:{} )};return {...info,...m,revision:hash(m)};}
 return {directory,
  async list(){return {sdkVersion:PROMPT_SDK_VERSION,scope:'CC Harness SDK（正常聊天及自主唤醒）',notice:'默认保留现有行为。启停不会重建会话或删除上下文；已经进入旧对话的指令不会从历史中消失。修改静态原生指令可能使相应缓存前缀重新建立。',modules:await Promise.all(promptModuleCatalog.map(m=>moduleView(m.id)))};},
  get:moduleView,
  save(id,input){const job=queue.catch(()=>{}).then(async()=>{
   if(!input||typeof input!=='object')throw error('无效的提示词配置');
   const old=await moduleView(id);if(input.revision!==old.revision)throw error('此分类已更新，请重新读取最新版本后再保存。',409);
   if(typeof input.enabled!=='boolean'||typeof input.content!=='string'||Buffer.byteLength(input.content)>3_000_000)throw error('提示词内容或启用状态无效。');
   const next={enabled:input.enabled,content:id==='system'?'':input.content};
   if(id!=='system'&&input.enabled&&!input.content.trim())throw error('请先填写内容，再启用此分类。');
   if(id==='hooks'){if(!['UserPromptSubmit','SessionStart','PostToolUse'].includes(input.event))throw error('不支持此 Hook 事件');next.event=input.event;}
   if(id==='skills'){
    if(typeof input.name!=='string'||!/^lumi-[a-z0-9-]{1,55}$/.test(input.name)||typeof input.description!=='string'||input.description.length>1000)throw error('技能名称需以 lumi- 开头，只能使用小写字母、数字和短横线；描述最长 1000 字符。');
    if(input.enabled&&!input.description.trim())throw error('启用技能前请填写描述，供 SDK 按需发现。');
    if(/!\s*`/.test(input.content))throw error('此入口只管理技能指令，不执行 Skill 的内联 Shell 预处理。');
    next.name=input.name;next.description=input.description;
   }
   if(id==='system'&&input.content!==old.content){const saved=await saveSystem(input.content,hash(old.content));if(!saved)throw error('系统提示词已更新，请重新读取。',409);}
   const modules=await readPromptModuleState(directory);modules[id]=next;
   await atomic(join(directory,'modules.json'),JSON.stringify({version:1,modules}));return moduleView(id);
  });queue=job.catch(()=>{});return job;}
 };
}
async function ownedFile(path,text){
 await mkdir(dirname(path),{recursive:true,mode:0o700});
 try{if((await lstat(path)).isSymbolicLink())throw error('提示词目标不可为符号链接');if(await readFile(path,'utf8')===text)return;}catch(e){if(e.code!=='ENOENT')throw e;}
 await atomic(path,text);
}
async function removeOwned(path){await unlink(path).catch(e=>{if(e.code!=='ENOENT')throw e;});}
export function nativePromptHooks(data={}){
 const result={};
 for(const [event,parts] of Object.entries(data))if(parts.length)result[event]=[{hooks:[async()=>({hookSpecificOutput:{hookEventName:event,additionalContext:parts.join('\n\n')}})]}];
 return result;
}
export async function prepareNativePrompts({directory,cwd,system,persona,modules:provided}){
 const modules=provided||await readPromptModuleState(directory);const revision=promptModulesRevision(modules);let effectiveSystem=system;
 const rawPersona=persona??'';
 if(!modules.system.enabled){const prefix=rawPersona+CHAT_PROMPT_SEPARATOR;if(effectiveSystem.startsWith(prefix))effectiveSystem=effectiveSystem.slice(prefix.length);else if(effectiveSystem===rawPersona)effectiveSystem='';else throw error('系统提示词边界不一致，未修改原文或会话。',409);}
 const active=id=>modules[id].enabled&&Boolean(modules[id].content.trim());
 const skillName=modules.skills.name;
 if(!/^lumi-[a-z0-9-]{1,55}$/.test(skillName))throw error('无效的技能名称');
 const skillMarker=join(cwd,'prompts/managed-skill-name.txt');
 let previousSkill;try{previousSkill=await readFile(skillMarker,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;}
 if(previousSkill&&/^lumi-[a-z0-9-]{1,55}$/.test(previousSkill)&&(!active('skills')||previousSkill!==skillName))await removeOwned(join(cwd,'.claude/skills',previousSkill,'SKILL.md'));
 const files={claude:join(cwd,'prompts/lumi-user-claude.md'),rules:join(cwd,'.claude/rules/lumi-managed.md'),outputStyle:join(cwd,'.claude/output-styles/lumi-managed-style.md'),skills:join(cwd,'.claude/skills',skillName,'SKILL.md')};
 // System Prompt already carries the original persona. Only the user's
 // independent CLAUDE.md module belongs in project instructions.
 await ownedFile(join(cwd,'CLAUDE.md'),active('claude')?'@prompts/lumi-user-claude.md\n':'');
 await removeOwned(join(cwd,'prompts/effective-persona.md'));
 for(const id of Object.keys(files)){
  if(!active(id)){await removeOwned(files[id]);continue;}
  let text=modules[id].content;
  if(id==='outputStyle')text='---\nname: lumi-managed-style\ndescription: User configured response style\nkeep-coding-instructions: false\n---\n'+text;
  if(id==='skills')text='---\nname: '+JSON.stringify(modules.skills.name)+'\ndescription: '+JSON.stringify(modules.skills.description)+'\n---\n'+text;
  await ownedFile(files[id],text);
 }
 await ownedFile(skillMarker,active('skills')?skillName:'');
 const hookData={};
 if(active('persona'))hookData.UserPromptSubmit=[`<lumi_persona source="user-configured">\n${modules.persona.content}\n</lumi_persona>`];
 if(active('hooks'))(hookData[modules.hooks.event]??=[]).push(modules.hooks.content);
 const skills=active('skills')?[modules.skills.name]:[];
 const promptOptions={skills,tools:skills.length?['Skill']:[],settings:active('outputStyle')?{outputStyle:'lumi-managed-style'}:{},hookData};
 return {system:effectiveSystem,systemEnabled:modules.system.enabled,revision,active:Object.keys(effectivePromptModules(modules)),promptOptions,hooks:nativePromptHooks(hookData),extraTokens:Object.entries(modules).filter(([id])=>id!=='system'&&active(id)).reduce((n,[,m])=>n+Math.ceil(Buffer.byteLength(m.content+(m.description||''))/3)+64,0)};
}
