import { visualSourceIndex } from './visual-memory-source.js';
import { visibleResponse } from './visible-response.js';
import { readFile, writeFile, rename, stat } from 'node:fs/promises';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';

export function extractThinkingText(value) {
  return [...String(value || "").matchAll(/<(thinking|think|analysis|reasoning)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(match => match[2].trim()).filter(Boolean).join("\n\n") || null;
}

export function publicChatMessage(value) {
  const { modelContent, modelImageIDs, requestFingerprint, sleepReceiptID, widgetContext, widgetContextAccepted, sentAt, ...message } = value;
  if (message.role === "user" && message.contentType === "widget_submission") message.content = "";
  if (message.role === "assistant") message.content = visibleResponse(message.content);
  if (message.role === "assistant" && !Object.hasOwn(message, "thinking") && modelContent) message.thinking = extractThinkingText(modelContent);
  return message;
}


const revision = async path => { const s = await stat(path); return `${s.dev}:${s.ino}:${s.size}:${s.mtimeMs}`; };
function project(threads) {
  return Object.fromEntries(Object.entries(threads).map(([id, thread]) => {
    const messages = (thread.messages || []).filter(m => !['dream', 'emotion_murmur', 'widget_submission'].includes(m?.contentType)).map(publicChatMessage);
    return [id, { id: thread.id, title: thread.title, assistantRemark: thread.assistantRemark || '', aiRemark: thread.aiRemark || '',
      messages, _visualSources: visualSourceIndex(thread, messages) }];
  }));
}
async function atomicWrite(path, value) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, value, { mode: 0o600 });
  await rename(temporary, path);
}

// Cold rebuilds parse the large archive off the HTTP event loop. The archive is
// the sole authority; the small disposable index is keyed to its atomic revision.
if (!isMainThread && workerData?.kind === 'lumi-history-index') {
  try {
    const sourceRevision = await revision(workerData.source);
    const threads = project(JSON.parse(await readFile(workerData.source, 'utf8')));
    const result = { version: 5, sourceRevision, threads };
    if (await revision(workerData.source) !== sourceRevision) parentPort.postMessage(null);
    else { await atomicWrite(workerData.index, JSON.stringify(result)); parentPort.postMessage(result); }
  } catch (error) { parentPort.postMessage({ error: error.message }); }
}

export function createChatHistoryReader(source) {
  const index = `${source}.public-index.json`;
  let cached, pending;
  const sourceLookups = new WeakMap();
  async function load() {
    let current;
    try { current = await revision(source); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    if (cached?.sourceRevision === current) return cached;
    if (pending) { await pending; return load(); }
    pending = (async () => {
      try {
        const saved = JSON.parse(await readFile(index, 'utf8'));
        if (saved.version === 5 && saved.sourceRevision === current) { cached = saved; return; }
      } catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
      const result = await new Promise((resolve, reject) => {
        const worker = new Worker(new URL(import.meta.url), { execArgv: [], workerData: { kind: 'lumi-history-index', source, index } });
        worker.once('message', resolve); worker.once('error', reject);
        worker.once('exit', code => { if (code !== 0) reject(new Error(`history index worker exited: ${code}`)); });
      });
      if (result?.error) throw new Error(`history index rebuild failed: ${result.error}`);
      if (result) cached = result;
    })();
    try { await pending; } finally { pending = null; }
    return load();
  }
  const prepare = threads => JSON.stringify(project(threads));
  async function publishSnapshot(snapshot) {
    const sourceRevision = await revision(source);
    const raw = `{"version":5,"sourceRevision":${JSON.stringify(sourceRevision)},"threads":${snapshot}}`;
    await atomicWrite(index, raw);
    cached = JSON.parse(raw); // Never share mutable business objects with this read model.
  }
  return {
    prepare, publishSnapshot,
    publish(threads) { return publishSnapshot(prepare(threads)); },
    async thread(id) { return (await load())?.threads[id] || null; },
    async visualSource(id, { reply = false } = {}) {
      for (const thread of Object.values((await load())?.threads || {})) {
        let row = thread._visualSources?.[id];
        if (!row) continue;
        if (reply) row = thread._visualSources[row.replyID];
        if (!row) return null;
        let lookup = sourceLookups.get(thread);
        if (!lookup) { lookup = new Map(thread.messages.map(m => [m.id, m])); sourceLookups.set(thread, lookup); }
        return structuredClone({ active: row.active, message: { ...row.message,
          text: row.originalText ?? lookup.get(row.message.id)?.content ?? '' } });
      }
      return null;
    },
    async page(id, { limit: requested, before: cursor } = {}) {
      const thread = (await load())?.threads[id];
      if (!thread) return null;
      const n = Number(requested || 100), limit = Math.max(1, Math.min(200, Number.isFinite(n) ? n : 100));
      const before = new Date(cursor || '').valueOf();
      const eligible = Number.isFinite(before) ? thread.messages.filter(m => new Date(m.createdAt).valueOf() < before) : thread.messages;
      const messages = eligible.slice(-limit), hasMore = eligible.length > messages.length;
      return { id: thread.id, title: thread.title, messages, hasMore, nextBefore: hasMore ? messages[0]?.createdAt || null : null };
    }
  };
}
