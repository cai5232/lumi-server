import {mkdir, readFile, writeFile, rename} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {visibleResponse} from './visible-response.js';
import {isAutomaticallyExcludedReply} from './automatic-reply-exclusions.js';

const hash = text => createHash('sha256').update(text).digest('hex');
const quoteKey = text => hash(String(text).normalize('NFC').replace(/\s+/gu, ' ').trim());
const privateBlocks = /<(system_context|retrieved_memories|context_summary|html|svg|script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi;
const originalText = message => visibleResponse(message?.content).replace(privateBlocks, '');

export function parseCompactionReview(value) {
  const match = String(value || '').trim().match(/^(<context_summary(?:\s+[^>]*)?>[\s\S]*?<\/context_summary>)([\s\S]*)$/i);
  const summary = match?.[1].replace(/^<context_summary(?:\s+[^>]*)?>|<\/context_summary>$/gi, '').trim() || null;
  const tail = match?.[2]?.trim() || '';
  const block = tail.match(/^<compaction_memories>([\s\S]*)<\/compaction_memories>$/i);
  try {
    const candidates = JSON.parse(block?.[1] || 'null');
    if (!Array.isArray(candidates) || candidates.length > 5) throw Error('invalid review');
    return {summary, status:'reviewed', candidates};
  } catch {
    // Never repeat a paid summary request just to repair its optional sidecar.
    return {summary, status: tail ? 'invalid_review' : 'missing_review', candidates:[]};
  }
}

export function selectCompactionMemories(candidates, sources) {
  const selected = [], seen = new Set();
  for (const item of Array.isArray(candidates) ? candidates : []) {
    if (selected.length === 5) break;
    if (typeof item?.content !== 'string' || item.content.trim().length < 8 || item.content.length > 4000 ||
        !Array.isArray(item.source_ids) || !item.source_ids.length || item.source_ids.some(id => typeof id !== 'string')) continue;
    const ids = [...new Set(item.source_ids)];
    const refs = ids.map(id => sources.find(m => m.id === id));
    if (refs.some(source => !source || !['user','assistant'].includes(source.role) || source.error ||
        source.status === 'failed' || isAutomaticallyExcludedReply(source.content) ||
        !originalText(source).trim() || !String(source.segment || '').includes(originalText(source).trim()))) continue;
    const key = quoteKey(item.content);
    if (seen.has(key)) continue;
    seen.add(key);
    selected.push({sourceIds:ids, sourceHashes:refs.map(source=>hash(originalText(source))), content:item.content.trim()});
  }
  return selected;
}

export function buildCompactionMemoryReview(thread, result, sources) {
  const review = result.memoryReview || {status:'missing_review', candidates:[]};
  const allowed = new Set(thread.contextExcludedMessageIDs || []);
  return {id:randomUUID(), summaryHash:hash(result.summary), contextResetAt:thread.contextResetAt || null,
    status:review.status, reviewedAt:new Date().toISOString(),
    candidates:selectCompactionMemories(review.candidates, sources.filter(m => !allowed.has(m.id)))};
}

// Durable at-most-once receipts. A timeout can mean Ombre saved the entry but
// its acknowledgement was lost; such a claim is kept and never blindly resent.
export function createCompactionMemory({directory, readThread, write, onStatus = () => {}}) {
  let queue = Promise.resolve();
  const serialize = work => { const pending = queue.catch(() => {}).then(work); queue = pending; return pending; };
  async function load(key) {
    try { return JSON.parse(await readFile(join(directory, key+'.json'), 'utf8')); }
    catch (e) { if(e.code === 'ENOENT') return null; throw e; }
  }
  async function save(key, value) {
    await mkdir(directory, {recursive:true});
    const file=join(directory,key+'.json'), tmp=file+'.'+randomUUID()+'.tmp';
    await writeFile(tmp,JSON.stringify(value),{mode:0o600});await rename(tmp,file);
  }
  async function claim(key, value) {
    await mkdir(directory, {recursive:true});
    try {await writeFile(join(directory,key+'.json'),JSON.stringify(value),{mode:0o600,flag:'wx'});return true;}
    catch(e){if(e.code==='EEXIST')return false;throw e;}
  }
  return {
    noteExisting(content) {
      return serialize(() => save(quoteKey(content), {status:'saved',source:'chat',at:new Date().toISOString()}));
    },
    flush(threadId, expected) {
      return serialize(async () => {
        const thread = await readThread(threadId), review = thread?.compactionMemoryReview;
        if (!review || (expected && expected.id !== review.id) || review.summaryHash !== hash(String(thread.contextSummary || '')) || review.contextResetAt !== (thread.contextResetAt || null)) return null;
        const report = {reviewId:review.id, status:review.status, selected:review.candidates.length, saved:0, duplicate:0, excluded:0, uncertain:0};
        for (const candidate of review.candidates) {
          // Re-read before each write: deletion/exclusion during summarization wins.
          const current = await readThread(threadId);
          const ids = candidate.sourceIds || [];
          const sources = ids.map(id => current?.messages?.find(m => m.id === id));
          if (!current || current.contextResetAt !== thread.contextResetAt || current.compactionMemoryReview?.id !== review.id ||
              !ids.length || sources.some((source,index) => !source || hash(originalText(source)) !== candidate.sourceHashes?.[index] || (current.contextExcludedMessageIDs || []).includes(source.id) ||
              (current.contextResetAt && Date.parse(source.createdAt) <= Date.parse(current.contextResetAt)) ||
              !originalText(source).trim() || isAutomaticallyExcludedReply(source.content))) {report.excluded++;continue;}
          const key=quoteKey(candidate.content), receipt=await load(key);
          if(receipt){ if(receipt.status==='saved')report.duplicate++;else report.uncertain++;continue; }
          if(!await claim(key,{status:'sending',reviewId:review.id,threadId,sourceIds:ids,at:new Date().toISOString()})){report.uncertain++;continue;}
          const date = sources.map(source=>source.createdAt).filter(Boolean).join('、') || '原记录未提供时间';
          try {
            const result = await write(`【聊天记忆总结】\n相关消息时间：${date}\n\n${candidate.content}`,threadId);
            if (result !== true) throw Error('memory_write_not_confirmed');
            await save(key,{status:'saved',reviewId:review.id,threadId,sourceIds:ids,at:new Date().toISOString()});report.saved++;
          } catch {
            // Do not log original conversations, credentials or arbitrary server errors.
            await save(key,{status:'uncertain',reviewId:review.id,threadId,sourceIds:ids,at:new Date().toISOString()});report.uncertain++;
          }
        }
        await save('review-'+hash(review.id),report);
        onStatus(threadId,report);
        return report;
      });
    }
  };
}
