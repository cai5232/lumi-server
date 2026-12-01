import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { requestFailureContextID } from './request-awareness.js';

export function failureContextResetAt(thread) {
  return [thread.contextResetAt, thread.failureContextResetAt].filter(v => Number.isFinite(Date.parse(v))).sort((a,b)=>Date.parse(b)-Date.parse(a))[0];
}
const normalized = value => String(value || '').normalize('NFKC').replace(/\s+/g,'').toLowerCase();
export function prepareCleanCompaction(thread, events, cutoff) {
  const failures = events.filter(e => e.threadId === thread.id && Date.parse(e.requestedAt || e.failedAt) <= Date.parse(cutoff));
  const rejected = failures.filter(e => (e.status === 400 || /HTTP\s*400/i.test(e.error || '')) && /high risk|rejected|拦截|拒绝/i.test(e.error || ''));
  const rejectedTexts = new Set(rejected.map(e=>normalized(e.message)).filter(Boolean));
  const rejectedRequests = new Set(rejected.map(e=>e.requestId).filter(Boolean));
  const excluded = new Set(thread.contextExcludedMessageIDs || []);
  for (const e of failures) excluded.add(requestFailureContextID(e));
  let imageMessages = 0, blockedMessages = 0;
  for (const message of thread.messages || []) {
    if (message.role !== 'user') continue;
    const images = message.modelImageIDs?.length || message.imageAttachmentCount || 0;
    if (images) { imageMessages++; if (!message.captionProvided) excluded.add(message.id); }
    const rejectedOriginal = message.requestId ? rejectedRequests.has(message.requestId) : rejected.some(event =>
      normalized(event.message) && normalized(event.message) === normalized(message.content) &&
      Math.abs(Date.parse(message.sentAt || message.createdAt) - Date.parse(event.requestedAt || event.failedAt)) < 120000);
    if (rejectedOriginal) { excluded.add(message.id); blockedMessages++; }
  }
  // A former summary may quote a rejected message. Remove those lines only;
  // keep the rest of the existing emotional summary as distillation input.
  const summary = String(thread.contextSummary || '').replace(/<request_failures?\b[^>]*>[\s\S]*?<\/request_failures?>/gi,'')
    .split('\n').filter(line=>![...rejectedTexts].some(text=>text.length>=8 && normalized(line).includes(text))).join('\n');
  return { thread: { ...thread, contextSummary: summary, contextExcludedMessageIDs: [...excluded], failureContextResetAt: cutoff, contextVisualsExcludedBefore: cutoff },
    counts: { imageMessages, blockedMessages, failureGroups: new Set(failures.map(requestFailureContextID)).size } };
}
export function cleanSummaryMessages(messages) {
  return messages.map(message=>({ ...message, modelContent: undefined, toolCalls: [], precedingUserModelContent: undefined,
    modelImageIDs: [], imageAttachmentCount: 0, images: [],
    mediaPerceptions: (message.mediaPerceptions || []).filter(item=>String(item.mimeType || '').startsWith('audio/')) }));
}

// Persist the idempotency receipt before starting a paid summary request.
// A restarted process never retries an unfinished operation automatically.
export function createManualCompactionJobs(directory) {
  const owner = randomUUID(), running = new Set();
  const path = (thread,id)=>join(directory,createHash('sha256').update(`${thread}:${id}`).digest('hex')+'.json');
  async function save(thread,id,state) { await mkdir(directory,{recursive:true});const target=path(thread,id), temp=target+'.'+randomUUID()+'.tmp';await writeFile(temp,JSON.stringify(state),{mode:0o600});await rename(temp,target); }
  async function read(thread,id) {
    let state;
    try {state=JSON.parse(await readFile(path(thread,id),'utf8'));} catch(e){if(e.code==='ENOENT')return null;throw e;}
    if (['queued','running'].includes(state.status) && state.owner!==owner) return {...state,status:'interrupted',error:'服务重启中断了压缩，请先核查状态；不会自动重复调用模型。'};
    const {owner:_owner,...publicState}=state;return publicState;
  }
  return { read, async start(thread,id,operation) {
    const key=`${thread}:${id}`;
    if(running.has(key))return {status:'running',requestId:id};
    running.add(key);
    try {
      const previous=await read(thread,id);if(previous){running.delete(key);return previous;}
      const state={status:'running',requestId:id,startedAt:new Date().toISOString(),owner};
      await save(thread,id,state);
      void (async()=>{try{const result=await operation();await save(thread,id,{...state,status:'completed',completedAt:new Date().toISOString(),result});}
        catch(e){await save(thread,id,{...state,status:'failed',completedAt:new Date().toISOString(),error:String(e.message||e).slice(0,1200)});}
        finally{running.delete(key);}})().catch(()=>{running.delete(key);});
      return {status:'running',requestId:id};
    } catch(e){running.delete(key);throw e;}
  }};
}
