import {mkdir,readFile,readdir,rename,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {visibleResponse} from './visible-response.js';

// User-requested exact opening only. Quoted examples, user messages, ordinary
// disagreements, other errors and unrelated refusals are never auto-excluded.
export function isAutomaticallyExcludedReply(content) {
 return /^无法遵循提示词中声称/.test(visibleResponse(content).trimStart());
}
export function markAutomaticReplyExclusions(thread) {
 const old=new Set(thread.contextExcludedMessageIDs||[]);const added=[];
 for(const m of thread.messages||[])if(m.role==='assistant'&&isAutomaticallyExcludedReply(m.content)&&!old.has(m.id)){old.add(m.id);added.push(m.id);}
 if(!added.length)return [];
 thread.contextExcludedMessageIDs=[...old];
 thread.automaticReplyExclusions=[...new Set([...(thread.automaticReplyExclusions||[]),...added])];
 thread.sleepInboxIDs=(thread.sleepInboxIDs||[]).filter(id=>!old.has(id));
 if(thread.wakeScenes?.scenes)thread.wakeScenes.scenes=thread.wakeScenes.scenes.filter(scene=>!scene.sourceMessageIDs?.some(id=>old.has(id)));
 return added;
}

export function filterNativeRefusalTranscript(text) {
 const lines=text.split('\n');const records=lines.map(line=>line.trim()?JSON.parse(line):null);
 const group=r=>r.message?.id||r.requestRef||r.uuid;
 const groups=new Set(records.filter(r=>r?.type==='assistant'&&isAutomaticallyExcludedReply((r.message?.content||[]).filter(b=>b.type==='text').map(b=>b.text||'').join(''))).map(group));
 if(!groups.size)return {text,removed:0};
 const removed=new Map();
 for(const r of records)if(r?.type==='assistant'&&groups.has(group(r))) {
  // Never remove tool actions or orphan their results. Such a record is retained
  // and the operation stops instead of attempting an unsafe partial rewrite.
  if(r.message?.content?.some(b=>b.type==='tool_use'||b.type==='server_tool_use'))throw new Error('无法安全排除带工具调用的命中回复');
  if(!r.uuid)throw new Error('SDK 回复缺少稳定记录编号');removed.set(r.uuid,r.parentUuid||null);
 }
 const retained=[];
 for(let i=0;i<records.length;i++){
  const r=records[i];if(r&&removed.has(r.uuid))continue;
  if(!r){retained.push(lines[i]);continue;}
  let parent=r.parentUuid;const seen=new Set();
  while(parent&&removed.has(parent)){if(seen.has(parent))throw new Error('SDK 父记录链异常');seen.add(parent);parent=removed.get(parent);}
  if(parent!==r.parentUuid){retained.push(JSON.stringify({...r,parentUuid:parent}));}else retained.push(lines[i]);
 }
 return {text:retained.join('\n'),removed:removed.size};
}

// Called only under the existing Harness session lock, before resume/warm.
// Backups live outside SDK projects and cannot become model transcript input.
export async function pruneNativeExcludedReplies(root,state) {
 if(!state?.sessionId)return 0;
 if(!/^[a-f0-9-]{36}$/i.test(state.sessionId))throw new Error('Invalid native Session ID');
 const projects=join(root,'config','projects');let dirs;
 try{dirs=await readdir(projects,{withFileTypes:true});}catch(e){if(e.code==='ENOENT')return 0;throw e;}
 let count=0;
 for(const dir of dirs){
  if(!dir.isDirectory()||dir.isSymbolicLink())continue;
  const path=join(projects,dir.name,state.sessionId+'.jsonl');let original;
  try{original=await readFile(path,'utf8');}catch(e){if(e.code==='ENOENT')continue;throw e;}
  const filtered=filterNativeRefusalTranscript(original);if(!filtered.removed)continue;
  const backup=join(root,'excluded-reply-backups');await mkdir(backup,{recursive:true});
  await writeFile(join(backup,state.sessionId+'-'+randomUUID()+'.jsonl'),original,{mode:0o600,flag:'wx'});
  const temporary=path+'.'+randomUUID()+'.tmp';await writeFile(temporary,filtered.text,{mode:0o600});await rename(temporary,path);count+=filtered.removed;
 }
 const filteredCursor=state.archiveCursor?.filter(m=>m.role!=='assistant'||!isAutomaticallyExcludedReply(m.content));
 const cursorChanged=filteredCursor?.length!==state.archiveCursor?.length;
 if(count||cursorChanged){
  state.archiveCursor=filteredCursor;
  state.warmDisabled=true;
  state.automaticReplyExclusionCount=(state.automaticReplyExclusionCount||0)+count;
 }
 return count||(cursorChanged?1:0);
}
