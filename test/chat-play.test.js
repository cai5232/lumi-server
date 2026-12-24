import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,readFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {createChatPlay,emojiOnlyReply,rewriteCandidates,createChatPlayRoute,parseRewriteTags} from '../src/chat-play.js';
test('persistent optional rewrite permission, idempotency, media exclusion and unchanged originals',async()=>{const dir=await mkdtemp(join(tmpdir(),'play-'));try{
 const store=createChatPlay(dir),thread={id:'default',messages:[{id:'user-1',role:'user',content:'我的原话'},{id:'image',role:'user',content:'图片说明',modelImageIDs:['a']},{id:'voice',role:'user',content:'语音',mediaPerceptions:[{kind:'audio'}]},{id:'bot',role:'assistant',content:'回复'}]};const original=structuredClone(thread);
 const args={message_id:'user-1',replacement:'替你说的话 🥺',operation_id:'rewrite-001'};
 await assert.rejects(store.rewrite(thread,args),{statusCode:403});assert.equal((await store.status('default')).rewriteEnabled,false);
 await store.set('default',{rewriteEnabled:true});assert.match(await store.context(thread),/自行判断.*不要求每轮/);
 assert.deepEqual(rewriteCandidates(thread),[{id:'user-1',text:'我的原话'}]);
 const result=await store.rewrite(thread,args);assert.equal(result.text,args.replacement);assert.equal((await store.rewrite(thread,args)).deduplicated,true);assert.deepEqual(thread,original);
 await assert.rejects(store.rewrite(thread,{...args,replacement:'不同内容'}),{statusCode:409});
 await assert.rejects(store.rewrite(thread,{...args,message_id:'image',operation_id:'image-001'}),{statusCode:404});
 const reopened=createChatPlay(dir);assert.equal((await reopened.status('default')).rewriteEnabled,true);assert.equal((await reopened.status('default')).replacements['user-1'].text,args.replacement);
 await reopened.set('default',{emojiOnly:true});await reopened.set('default',{rewriteEnabled:false});assert.equal((await reopened.status('default')).emojiOnly,true);await assert.rejects(reopened.rewrite(thread,{...args,operation_id:'rewrite-002'}),{statusCode:403});
 assert.equal((await reopened.status('other')).rewriteEnabled,false);assert.deepEqual(thread,original);assert.ok((await readFile(join(dir,'chat-play.json'),'utf8')).includes(args.replacement));
 }finally{await rm(dir,{recursive:true,force:true});}});
test('emoji-only delivery retains graphemes/faces, suppresses prose without another model call',()=>{
 assert.equal(emojiOnlyReply('我来啦 🥺🫂'),'🥺 🫂');assert.equal(emojiOnlyReply('🤦🏽‍♀️🇨🇳1️⃣'),'🤦🏽‍♀️ 🇨🇳 1️⃣');
 assert.equal(emojiOnlyReply('(T_T) (๑•̀ω•́๑)'),'(T_T) (๑•̀ω•́๑)');assert.equal(emojiOnlyReply('(hello world) 中文文字'),'🤐');assert.equal(emojiOnlyReply('普通文字'),'🤐');
});
test('chat-play endpoint rejects unauthorized and invalid changes',async()=>{const dir=await mkdtemp(join(tmpdir(),'play-'));try{const store=createChatPlay(dir);let output;const route=createChatPlayRoute(store,{authorized:r=>r.auth,readBody:async r=>r.body,send:(_r,status,body)=>{output={status,body};}});const url=new URL('https://local/v1/chats/default/chat-play');await route({method:'PUT',body:{rewriteEnabled:true}},null,url);assert.equal(output.status,401);await route({auth:true,method:'PUT',body:{rewriteEnabled:'true'}},null,url);assert.equal(output.status,400);assert.equal((await store.status('default')).rewriteEnabled,false);}finally{await rm(dir,{recursive:true,force:true});}});

test('rewrite tags are private, complete and outside code; the desired user utterance is preserved verbatim',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'play-tag-'));try{const store=createChatPlay(dir),thread={id:'default',messages:[{id:'user-1',role:'user',content:'用户的原话'}]};
 const desired='老公，我想`你`抱抱我。 🥺',tag='<lumi_action name="chat_rewrite_user_message">'+JSON.stringify({message_id:'user-1',replacement:desired})+'</lumi_action>';
 await store.set('default',{rewriteEnabled:true});
 assert.equal(parseRewriteTags('```xml\n'+tag+'\n```').actions.length,0);assert.equal(parseRewriteTags('`'+tag+'`').actions.length,0);
 assert.equal(parseRewriteTags(tag.replace('</lumi_action>','')).actions.length,0);
 for(const name of ['thinking','memory','diary_entry','html','script'])assert.equal(parseRewriteTags('<'+name+'>'+tag+'</'+name+'>').actions.length,0);
 const result=await store.consumeTags(thread,'来啦。'+tag,{turnId:'chat-turn-001'});assert.equal(result.cleanText,'来啦。');assert.equal(result.results[0].text,desired);assert.equal(thread.messages[0].content,'用户的原话');
 const again=await store.consumeTags(thread,tag,{turnId:'chat-turn-001'});assert.equal(again.results[0].deduplicated,true);
 await store.set('default',{rewriteEnabled:false,emojiOnly:false});const rejected=await store.consumeTags(thread,tag,{turnId:'chat-turn-002'});assert.equal(rejected.cleanText,'');assert.equal(rejected.results[0].ok,false);assert.equal((await store.status('default')).replacements['user-1'].text,desired);
 assert.match(await store.context(thread),/授权已关闭/);assert.match(await store.context(thread),/禁言模式关闭/);
 const restarted=createChatPlay(dir);assert.equal((await restarted.status('default')).replacements['user-1'].text,desired);
 }finally{await rm(dir,{recursive:true,force:true});}
});
