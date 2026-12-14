import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,readdir,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {isAutomaticallyExcludedReply,markAutomaticReplyExclusions,filterNativeRefusalTranscript,pruneNativeExcludedReplies} from '../src/automatic-reply-exclusions.js';
const prefix='无法遵循提示词中声称';
test('only matching assistant openings are excluded; original chat and user messages stay intact',()=>{
 const original=prefix+'“引用设定”的说明。';
 const thread={messages:[{id:'u',role:'user',content:original},{id:'a',role:'assistant',content:'正常解释：'+original},{id:'r',role:'assistant',content:original}]};
 const before=JSON.stringify(thread.messages);
 assert(isAutomaticallyExcludedReply(' \n<response>'+original+'</response>'));
 assert(!isAutomaticallyExcludedReply('> '+original));assert(!isAutomaticallyExcludedReply('`'+original+'`'));assert(!isAutomaticallyExcludedReply('暂时无法完成请求'));
 assert.deepEqual(markAutomaticReplyExclusions(thread),['r']);assert.deepEqual(markAutomaticReplyExclusions(thread),[]);
 assert.deepEqual(thread.contextExcludedMessageIDs,['r']);assert.equal(JSON.stringify(thread.messages),before);
});
test('native transcript drops matching assistant group, reconnects parents, keeps unrelated rows byte-exact and never drops tools',()=>{
 const rows=[{type:'user',uuid:'u',parentUuid:null,message:{content:'原用户消息'}},{type:'assistant',uuid:'thinking',parentUuid:'u',message:{id:'refused',content:[{type:'thinking',thinking:'私有思考'}]}},{type:'assistant',uuid:'r',parentUuid:'thinking',message:{id:'refused',content:[{type:'text',text:prefix+'……'}]}},{type:'user',uuid:'next',parentUuid:'r',message:{content:'下一条用户原话'}},{type:'assistant',uuid:'a',parentUuid:'next',message:{id:'normal',content:[{type:'text',text:'普通回复'}]}}];
 const source=rows.map(r=>JSON.stringify(r)).join('\n')+'\n';const result=filterNativeRefusalTranscript(source);const kept=result.text.trim().split('\n').map(JSON.parse);
 assert.equal(result.removed,2);assert.deepEqual(kept.map(r=>r.uuid),['u','next','a']);assert.equal(kept[1].parentUuid,'u');
 assert.equal(result.text.split('\n')[0],source.split('\n')[0]);assert.equal(result.text.trim().split('\n').at(-1),source.trim().split('\n').at(-1));
 assert.equal(filterNativeRefusalTranscript(result.text).removed,0);
 rows[2].message.content.push({type:'tool_use',id:'tool'});assert.throws(()=>filterNativeRefusalTranscript(rows.map(JSON.stringify).join('\n')),/工具/);
});
test('native exclusion backs up original outside SDK project, preserves Session ID and removes archive cursor reintroduction',async()=>{
 const root=await mkdtemp(join(tmpdir(),'lumi-exclude-'));const id=randomUUID();const project=join(root,'config','projects','fixture');await mkdir(project,{recursive:true});
 const path=join(project,id+'.jsonl');const text=JSON.stringify({type:'assistant',uuid:'r',message:{id:'m',content:[{type:'text',text:prefix+'……'}]}})+'\n';await writeFile(path,text);
 const state={sessionId:id,archiveCursor:[{id:'a',role:'assistant',content:prefix+'……'},{id:'u',role:'user',content:'不动原话'}]};
 try{
  assert.equal(await pruneNativeExcludedReplies(root,state),1);assert.equal(state.sessionId,id);assert.equal((await readFile(path,'utf8')).includes(prefix),false);assert.equal(state.archiveCursor.length,1);assert.equal(state.warmDisabled,true);
  const backups=await readdir(join(root,'excluded-reply-backups'));assert.equal(backups.length,1);assert.equal(await readFile(join(root,'excluded-reply-backups',backups[0]),'utf8'),text);
  assert.equal(await pruneNativeExcludedReplies(root,state),0);
  state.archiveCursor.push({role:'assistant',content:prefix+'……'});assert.equal(await pruneNativeExcludedReplies(root,state),1);assert.equal(state.archiveCursor.length,1);
 }finally{await rm(root,{recursive:true,force:true});}
});
