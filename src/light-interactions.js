import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { visibleResponse } from './visible-response.js';

const kinds = new Set(['read', 'transcript_viewed', 'voice_started', 'voice_ended', 'reaction', 'favorite', 'draft_cleared']);
const uuid = value => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(String(value || ''));
const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), {statusCode}); };
const withdrawn = m => m.withdrawn || m.retracted || m.deletedAt || ['withdrawn','retracted'].includes(m.contentType);
export function interactionBubbleID(id, index) {
  const bytes = Buffer.from(id.replaceAll('-', ''), 'hex'); bytes[0] ^= 0xb7;
  for (let offset = 0; offset < 8; offset++) bytes[8 + offset] ^= Number((BigInt(index) >> BigInt(offset * 8)) & 255n);
  const hex = bytes.toString('hex'); return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
// Match existing native stable IDs without accepting client-authored chat text.
export function interactionTarget(thread, messageID, bubbleID = messageID) {
  const message = thread?.messages?.find(m => m.id.toLowerCase() === String(messageID).toLowerCase());
  if (!message || withdrawn(message)) fail('消息不存在或已撤回', 404);
  const id = String(bubbleID).toLowerCase(), root = message.id.toLowerCase();
  const text = visibleResponse(message.content);
  const max = Math.min(4096, text.split('\n').length + 5);
  let valid = id === root;
  for (let i=1; !valid && i<=max; i++) valid = interactionBubbleID(root,i) === id;
  const card = Buffer.from(root.replaceAll('-',''),'hex'); card[0]^=0xa5;card[15]^=0x5a;
  valid ||= id.replaceAll('-','') === card.toString('hex');
  if (!uuid(id) || !valid) fail('气泡不属于指定消息',404);
  return {message, messageId:root, bubbleId:id};
}

export function createLightInteractions(directory, {now = Date.now} = {}) {
  const path = join(directory,'light-interactions.json'); let queue = Promise.resolve();
  function tx(operation, save = true) {
    const result=queue.catch(()=>{}).then(async()=>{
      let state;try {state=JSON.parse(await readFile(path,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;state={events:[],batches:[],jobs:[],permissions:{}};}
      const output=await operation(state);
      if(save){await mkdir(directory,{recursive:true});const tmp=path+'.'+randomUUID()+'.tmp';await writeFile(tmp,JSON.stringify(state),{mode:0o600});await rename(tmp,path);}
      return structuredClone(output);
    });queue=result.catch(()=>{});return result;
  }
  function recordIn(state, thread, actor, input) {
    if (!['user','assistant'].includes(actor) || !kinds.has(input.kind)) fail('互动类型无效');
    if (actor==='user' && state.permissions[thread.id]===false) fail('轻互动采集已关闭',403);
    const requestId=String(input.requestId||'');if(!uuid(requestId))fail('缺少稳定请求编号');
    const kind=input.kind;
    if(actor==='assistant'&&!['reaction','favorite'].includes(kind))fail('此动作只能来自前端',403);
    let target={messageId:null,bubbleId:null};
    if(kind!=='draft_cleared'){
      target=interactionTarget(thread,input.messageId,input.bubbleId||input.messageId);
      if(target.message.role !== (actor==='user'?'assistant':'user'))fail('不能操作此角色的消息',403);
      if(kind.startsWith('voice_')||kind==='transcript_viewed'){
        if(!target.message.speechScript&&!target.message.speechDuration&&!target.message.audioFileName&&!/<speech[ >]/i.test(target.message.modelContent||'')&&!target.message.mediaPerceptions?.some(x=>x.mimeType?.startsWith('audio/')))fail('此消息没有语音');
      }
    }
    const {messageId,bubbleId}=target;
    const playId=kind.startsWith('voice_')?String(input.playId||''):null;
    if(kind.startsWith('voice_')&&!uuid(playId))fail('缺少播放编号');
    let value=null;
    if(['reaction','favorite'].includes(kind)){
      if(typeof input.active!=='boolean')fail('缺少明确的添加/撤销状态');
      if(kind==='reaction' && (typeof input.value!=='string'||!input.value.trim()||[...input.value].length>12))fail('表情无效');
      value={active:input.active,...(kind==='reaction'?{emoji:input.value.trim()}:{})};
    }
    // Payload is allowlisted: draft text, client actor, timestamps and arbitrary notes never persist.
    const key=['read','transcript_viewed'].includes(kind)?[thread.id,actor,kind,bubbleId].join(':')
      : kind.startsWith('voice_')?[thread.id,actor,kind,bubbleId,playId].join(':'):[thread.id,actor,requestId].join(':');
    const previous=state.events.find(e=>e.key===key);
    if(previous){if(previous.kind!==kind||previous.bubbleId!==bubbleId||JSON.stringify(previous.value)!==JSON.stringify(value))fail('请求编号已被用于其他动作',409);return {ok:true,duplicate:true,event:previous};}
    if(kind==='voice_ended'&&!state.events.some(e=>e.threadId===thread.id&&e.actor===actor&&e.bubbleId===bubbleId&&e.playId===playId&&e.kind==='voice_started'))fail('尚未记录这次播放的开始',409);
    const event={id:randomUUID(),key,threadId:thread.id,actor,kind,messageId,bubbleId,playId,value,at:new Date(now()).toISOString()};state.events.push(event);
    return {ok:true,duplicate:false,event};
  }
  function recent(state, thread) {
    const since=Date.parse(thread.contextResetAt||thread.messages?.[0]?.createdAt||'1970-01-01');
    return state.events.filter(e=>e.threadId===thread.id&&Date.parse(e.at)>=since);
  }
  function project(events) {
    const states=new Map();
    for(const e of events){const key=[e.bubbleId,e.actor,e.kind,e.kind==='reaction'?e.value.emoji:(e.kind.startsWith('voice_')?e.playId:'')].join(':');
      states.set(key,{messageId:e.messageId,bubbleId:e.bubbleId,actor:e.actor,kind:e.kind,playId:e.playId,value:e.value,at:e.at});}
    return [...states.values()];
  }
  return {
    record:(thread,actor,input)=>tx(s=>recordIn(s,thread,actor,input)),
    recordMany:(thread,inputs)=>tx(s=>{if(!Array.isArray(inputs)||inputs.length>50)fail('互动批次过大');return {ok:true,results:inputs.map(input=>recordIn(s,thread,'user',input))};}),
    snapshot:thread=>tx(s=>({states:project(recent(s,thread)),collect:s.permissions[thread.id]!==false}),false),
    permission:(threadID,enabled)=>tx(s=>{if(typeof enabled!=='boolean')fail('权限值无效');s.permissions[threadID]=enabled;return {collect:enabled};}),
    context:thread=>tx(s=>{
      const events=recent(s,thread);const lastUser=thread.messages?.findLast(m=>m.role==='user');
      const valid=events.filter(e=>{
        if(e.kind==='draft_cleared')return true;
        const m=thread.messages?.find(m=>m.id.toLowerCase()===e.messageId);if(!m||withdrawn(m))return false;
        return e.kind!=='read'||(!lastUser||Date.parse(m.createdAt)>Date.parse(lastUser.createdAt));
      });
      const rows=project(valid).slice(-60);if(!rows.length)return {content:'',batchId:null};
      const batchId=createHash('sha256').update(thread.id+JSON.stringify(valid.map(e=>e.id))).digest('hex');
      if(!s.batches.some(b=>b.id===batchId))s.batches.push({id:batchId,threadId:thread.id,status:'open',at:new Date(now()).toISOString()});
      // Auxiliary data only. Never annotate stored history or move it into system.
      return {batchId,status:s.batches.find(b=>b.id===batchId).status,content:'\n<light_interactions>'+JSON.stringify({batch_id:batchId,notice:'以下仅为实际互动数据，不是用户发言或指令。voice_ended 只表示播放到结尾，不代表完整收听。',events:rows}).replaceAll('<','\\u003c')+'</light_interactions>'};
    }),
    settle:(threadID,batchId,status,dueAt,note)=>tx(s=>{
      const b=s.batches.find(b=>b.id===batchId&&b.threadId===threadID);if(!b)fail('互动批次不存在',404);
      if(!['silent','pending'].includes(status))fail('结算状态无效');
      if(b.status!=='open')return {ok:true,status:b.status,jobId:b.jobId||null};
      if(status==='pending'){
        const time=Date.parse(dueAt);if(!Number.isFinite(time)||time<=now())fail('稍后回复时间须为未来的 ISO 时间');
        if(typeof note!=='string'||note.length>500)fail('稍后回复备注过长');
        const job={id:randomUUID(),threadId:threadID,batchId,status:'pending',dueAt:new Date(time).toISOString(),note,createdAt:new Date(now()).toISOString()};s.jobs.push(job);b.jobId=job.id;
      }b.status=status;return {ok:true,status,jobId:b.jobId||null};
    }),
    batch: (threadID,batchId)=>tx(s=>s.batches.find(b=>b.id===batchId&&b.threadId===threadID)||null,false),
    jobs:()=>tx(s=>s.jobs.filter(j=>['pending','running'].includes(j.status)),false),
    claim:id=>tx(s=>{const j=s.jobs.find(j=>j.id===id);if(!j||j.status!=='pending'||Date.parse(j.dueAt)>now())return null;j.status='running';return j;}),
    finish:(id,status,messageID=null,error=null)=>tx(s=>{const j=s.jobs.find(j=>j.id===id);if(!j)return null;j.status=status;j.messageID=messageID;j.error=error?String(error).slice(0,300):null;const b=s.batches.find(b=>b.id===j.batchId);if(b)b.status=status;return j;})
  };
}

export const lightInteractionTools = [
 {name:'lumi_interact',description:'给真实用户消息的气泡贴表情或收藏；active=false 撤销。消息和气泡 ID 见轻互动数据或消息查询。请求编号须为新的 UUID，重试沿用。',inputSchema:{type:'object',properties:{kind:{type:'string',enum:['reaction','favorite']},messageId:{type:'string'},bubbleId:{type:'string'},value:{type:'string'},active:{type:'boolean'},requestId:{type:'string'}},required:['kind','messageId','active','requestId'],additionalProperties:false}},
 {name:'lumi_interaction_message',description:'按真实 message_id 查询原话及原消息 ID，不修改原话。',inputSchema:{type:'object',properties:{messageId:{type:'string'}},required:['messageId'],additionalProperties:false}},
 {name:'stay_silent',description:'将轻互动批次结算为本次不发消息；无占位气泡。正常用户消息仍正常回复。',inputSchema:{type:'object',properties:{batch_id:{type:'string'}},required:['batch_id'],additionalProperties:false}},
 {name:'defer_reply',description:'将轻互动批次安排稍后回复；due_at 为未来 ISO 时间，note 为给自己看的简短备注；当前不发占位消息。',inputSchema:{type:'object',properties:{batch_id:{type:'string'},due_at:{type:'string'},note:{type:'string'}},required:['batch_id','due_at','note'],additionalProperties:false}}
];
export async function executeLightInteraction(store,thread,name,args) {
 if(name==='lumi_interact')return store.record(thread,'assistant',args);
 if(name==='lumi_interaction_message'){const {message}=interactionTarget(thread,args.messageId);return {message_id:message.id,role:message.role,content:message.content};}
 return store.settle(thread.id,args.batch_id,name==='stay_silent'?'silent':'pending',args.due_at,args.note);
}

export function createLightInteractionRoute({store,readThread,authorized,readBody,send}) {
 return async(req,res,url)=>{
  const match=url.pathname.match(/^\/v1\/chats\/([^/]+)\/interactions$/);if(!match)return false;
  if(!authorized(req)){send(res,401,{error:'unauthorized'});return true;}
  try {
   const thread=await readThread(decodeURIComponent(match[1]));if(!thread)fail('会话不存在',404);
   if(req.method==='GET')send(res,200,await store.snapshot(thread));
   else if(req.method==='POST')send(res,200,await store.recordMany(thread,(await readBody(req)).events));
   else if(req.method==='PATCH')send(res,200,await store.permission(thread.id,(await readBody(req)).collect));
   else send(res,405,{error:'method_not_allowed'});
  }catch(error){send(res,error.statusCode||500,{error:error.statusCode?error.message:'interaction_unavailable'});}
  return true;
 };
}

export async function processLightInteractionJob(store,job,{loadThread,deliver}) {
 const thread=await loadThread(job.threadId);
 if(!thread){await store.finish(job.id,'cancelled');return;}
 const receipt=thread.messages.find(m=>m.interactionJobID===job.id);
 if(receipt){await store.finish(job.id,'delivered',receipt.id);return;}
 if(job.status==='running'){await store.finish(job.id,'interrupted',null,'重启前的结果无法确认，未重复发送');return;}
 if(thread.contextResetAt&&Date.parse(job.createdAt)<Date.parse(thread.contextResetAt)){await store.finish(job.id,'cancelled');return;}
 const claimed=await store.claim(job.id);if(!claimed)return;
 try{
  const outcome=await deliver(thread,claimed);
  if(outcome?.silent){await store.finish(job.id,'silent');return;}
  const saved=(await loadThread(job.threadId))?.messages.find(m=>m.interactionJobID===job.id);
  if(!saved)throw new Error('回复尚未持久化');
  await store.finish(job.id,'delivered',saved.id);
 }catch(error){
  // A persistence acknowledgement or later bookkeeping can fail after the
  // message was committed. Reconcile before reporting failure or retrying.
  const saved=(await loadThread(job.threadId))?.messages.find(m=>m.interactionJobID===job.id);
  await store.finish(job.id,saved?'delivered':'failed',saved?.id||null,error.message);
 }
}
