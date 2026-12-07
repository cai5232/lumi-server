import {defaultToneReminder} from './anti-baguwen.js';
import {editablePrompt} from './editable-prompt.js';
import {promptText} from './prompt-files.js';
import {KEEPSAKE_INSTRUCTIONS} from './keepsakes.js';
export const tagPromptCatalog=[
 ['anti-baguwen-tone','防八股口吻清单'],['wake-silent','自主唤醒静默提示词'],['memory','记忆标签'],['voice','语音标签'],['emotion','情绪状态'],['gallery','共同相册'],['tools','邮箱工具'],['monologue','情绪独白'],
 ['companion-thought','思考标签'],['keepsake','收藏泡泡'],['rules-01','备注与其他基础说明'],['rules-02','原生闹钟'],['rules-03','应用限制'],['rules-04','联网搜索'],['rules-05','倒计时等即时标签'],['rules-06','时间胶囊'],['rules-07','消息时间'],['rules-08','发送失败记录']
].map(([id,title])=>({id,title}));
export function openTagPrompts(directory){
 const defaults=Object.fromEntries(tagPromptCatalog.map(m=>[m.id,m.id==='anti-baguwen-tone'?defaultToneReminder:m.id==='keepsake'?KEEPSAKE_INSTRUCTIONS:promptText(m.id)]));
 const stores=Object.fromEntries(tagPromptCatalog.map(m=>[m.id,editablePrompt(directory,'tag-prompt-'+m.id,defaults[m.id])]));
 return {list:()=>tagPromptCatalog,
 async all(){return Object.fromEntries(await Promise.all(tagPromptCatalog.map(async m=>[m.id,await stores[m.id].read()])));},
 async get(id,original=false){const store=stores[id];if(!store)return null;const current=await store.read();return {...store.snapshot(current),prompt:original?defaults[id]:current};},
 async save(id,input){if(!stores[id])return null;if(typeof input?.prompt!=='string'||typeof input?.revision!=='string'||Buffer.byteLength(input.prompt)>1_000_000)throw Object.assign(new Error('invalid_tag_prompt'),{statusCode:400});return stores[id].save(input.prompt,input.revision);}
 };
}
