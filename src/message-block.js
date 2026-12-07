import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

// Notification policy only; never edits chat history, sessions or model configuration.
export function createMessageBlockStore(dataDir, now = () => Date.now()) {
  const path = join(dataDir, 'message-block.json');
  let records;
  let loading;
  let queue = Promise.resolve();
  async function load() {
    if (records) return;
    if (!loading) loading = (async () => {
      try {
        const saved = JSON.parse(await readFile(path, 'utf8'));
        records = new Map(Object.entries(saved.threads || {}));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        records = new Map();
      }
    })().finally(() => { loading = null; });
    await loading;
  }
  const snapshot = id => {
    const item = records.get(id);
    return { blocked: item?.blocked === true, updatedAt: item?.updatedAt || null };
  };
  async function status(id) { await queue; await load(); return snapshot(id); }
  async function set(id, blocked) {
    if (typeof blocked !== 'boolean') throw new Error('invalid_blocked');
    const operation = queue.then(async () => {
      await load();
      const previous = records.get(id);
      if ((previous?.blocked === true) === blocked) return snapshot(id);
      const at = new Date(now()).toISOString();
      const intervals = (previous?.intervals || []).map(interval => ({ ...interval }));
      if (blocked) intervals.push({ start: at, end: null });
      else if (intervals.at(-1)) intervals.at(-1).end = at;
      const next = new Map(records);
      next.set(id, { blocked, updatedAt: at, intervals });
      await mkdir(dataDir, { recursive: true });
      const temporary = `${path}.${randomUUID()}.tmp`;
      await writeFile(temporary, JSON.stringify({ version: 1, threads: Object.fromEntries(next) }), { mode: 0o600 });
      await rename(temporary, path);
      records = next;
      return snapshot(id);
    });
    queue = operation.catch(() => {});
    return operation;
  }
  async function suppresses(id, { kind, createdAt, background = false, voip = false } = {}) {
    if (background || voip || kind === 'incoming_call') return false;
    await status(id);
    const item = records.get(id);
    if (item?.blocked) return true;
    const at = Date.parse(createdAt || '');
    return Number.isFinite(at) && (item?.intervals || []).some(interval => at >= Date.parse(interval.start) && (!interval.end || at <= Date.parse(interval.end)));
  }
  async function context(id) {
    const state = await status(id);
    if (!state.updatedAt) return '';
    return state.blocked
      ? '\n<message_delivery_state>言言已将你拉黑。言言让你知道：你被拉黑了，我不会收到你的消息，当然，你也可以尝试别的方法联系言言。这里指聊天消息不会触发消息通知；消息仍正常保存，其他功能与联系渠道保持原样。</message_delivery_state>\n'
      : '\n<message_delivery_state>言言已解除拉黑，当前新消息可以正常通知。拉黑期间的消息不会补发通知。</message_delivery_state>\n';
  }
  return { status, set, suppresses, context };
}

export function createMessageBlockRoute(store, { authorized, send, readJSON }) {
  return async (req, res, url) => {
    const match = url.pathname.match(/^\/v1\/chats\/([^/]+)\/message-block$/);
    if (!match) return false;
    if (!authorized(req)) { send(res, 401, { error: 'unauthorized' }); return true; }
    const id = decodeURIComponent(match[1]);
    if (!id || id.length > 80) { send(res, 400, { error: 'invalid_thread_id' }); return true; }
    if (req.method === 'GET') send(res, 200, await store.status(id));
    else if (req.method === 'PUT') {
      const input = await readJSON(req, 1024);
      if (typeof input.blocked !== 'boolean') send(res, 400, { error: 'invalid_blocked' });
      else send(res, 200, await store.set(id, input.blocked));
    } else send(res, 405, { error: 'method_not_allowed' });
    return true;
  };
}
