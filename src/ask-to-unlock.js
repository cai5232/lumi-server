import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import * as Lock from './vendor/ask-to-unlock/lock.js';

// Host adapter. No model calls, no conversation rewrites; notices travel in the
// current request suffix. Original shortcuts store remains independent.
export function createAskToUnlock(directory, { now = Date.now, push = async () => {} } = {}) {
  const file = join(directory, 'ask-to-unlock.json');
  const rules = { default: { times: 3, minutes: 30 }, rules: [] };
  let queue = Promise.resolve();
  const run = fn => {
    const result = queue.then(async () => {
      let s;
      try { s = JSON.parse(await readFile(file, 'utf8')); }
      catch (e) { if (e.code !== 'ENOENT') throw e; s = { apps: {}, locks: {}, requests: {}, emergency: {}, notices: [] }; }
      const acts = Lock.tick(s, now());
      s.notices ??= [];
      for (const a of acts) s.notices.push({ id: randomUUID(), at: now(), text: `${a.name}已${a.why === 'fallback' ? '因求放行十分钟无人回应自动放行' : '到期解锁'}。` });
      const result = await fn(s, acts);
      s.notices = s.notices.slice(-30);
      await mkdir(directory, { recursive: true });
      const temp = `${file}.${randomUUID()}.tmp`;
      await writeFile(temp, JSON.stringify(s), { mode: 0o600 }); await rename(temp, file);
      // Durable state is authoritative. APNs acceptance is not an acknowledgement
      // that Screen Time applied it; foreground reconciliation repairs missed pushes.
      if (acts.length) {
        try { await push(acts.map(a => ({ id: a.id, on: a.kind !== 'unlock', until: a.until ?? s.locks[a.id]?.until, note: a.note, clearRequest: true }))); }
        catch { console.warn('[app-lock] push_failed; state retained for foreground sync'); }
      }
      return result;
    });
    queue = result.catch(() => {}); return result;
  };
  const state = s => ({ apps: Lock.status(s, now(), rules, Lock.dayKey(now(), 480)), locks: Object.fromEntries(Object.entries(s.locks).map(([id, l]) => [id, l.until])), emergency: s.emopen || {}, notices: s.notices, defaultRule: rules.default });
  const command = (s, acts, { action, app, note = '', minutes }) => {
    if (!['lock', 'unlock', 'deny'].includes(action)) throw Error('invalid_action');
    if (minutes != null && (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)) throw Error('invalid_duration');
    const result = Lock.commandAll(s, String(app || ''), action, String(note).slice(0, 120), now(), rules);
    if (!result.ok) throw Error(result.error);
    if (action === 'lock' && minutes != null) for (const a of result.acts) a.until = s.locks[a.id].until = now() + minutes * 60000;
    acts.push(...result.acts);
    return { ok: true, mechanism: 'screen_time', delivery: 'pending_device_ack', ...state(s) };
  };
  return {
    get: () => run(s => state(s)),
    tick: () => run(() => ({ ok: true })),
    command: body => run((s, acts) => command(s, acts, body)),
    clear: () => run((s, acts) => { for (const id of Object.keys(s.locks)) acts.push({ kind: 'unlock', id }); s.locks = {}; s.requests = {}; s.emopen = {}; return state(s); }),
    async handle(operation, method, body = {}) {
      return run((s, acts) => {
        if (operation === 'state' && method === 'GET') return state(s);
        if (operation === 'rules' && method === 'GET') return { rules: Object.fromEntries(Object.entries(s.apps).map(([id, a]) => [id, Lock.ruleFor(a.name, rules)])) };
        if (operation === 'apps' && method === 'POST') {
          const device = String(body.device || '');
          if (!['iphone', 'ipad'].includes(device) || !Array.isArray(body.apps) || body.apps.length > 50) throw Error('invalid_roster');
          if (body.apps.some(a => !a || !new RegExp(`^${device}:\\d+$`).test(a.id) || typeof a.name !== 'string' || !a.name.trim() || a.name.length > 80) || new Set(body.apps.map(a => a.id)).size !== body.apps.length) throw Error('invalid_app');
          const removed = Object.keys(s.locks).filter(id => id.startsWith(device + ':') && !body.apps.some(a => a.id === id));
          Lock.syncApps(s, body.apps, now(), device, rules);
          acts.push(...removed.map(id => ({ kind: 'unlock', id })));
          return { ok: true, n: Object.keys(s.apps).length };
        }
        if (operation === 'do' && method === 'POST') return body.action === 'status' ? state(s) : command(s, acts, body);
        if (operation === 'request' && method === 'POST') {
          const r = Lock.request(s, String(body.id || ''), now());
          if (r.ok && !r.again) s.notices.push({ id: randomUUID(), at: now(), text: `言言请求放行「${r.name}」。可以用 lock_app 的 unlock 或 deny 回应；十分钟无人回应自动放行。` });
          return r;
        }
        if (operation === 'emergency' && method === 'POST') {
          const id = String(body.id || ''); if (!s.apps[id] || !s.locks[id]) throw Error('unknown_lock');
          // Retransmission within the same local emergency period is idempotent.
          if ((s.emopen?.[id] || 0) > now()) return { ok: true, duplicate: true };
          if ((s.emergency[Lock.dayKey(now(), 480)]?.[id] || 0) >= Lock.ruleFor(s.apps[id].name, rules).times) throw Error('emergency_limit');
          const r = Lock.emergency(s, id, now(), rules, Lock.dayKey(now(), 480));
          s.notices.push({ id: randomUUID(), at: now(), text: `言言为「${r.name}」使用了${r.rule.minutes}分钟紧急放行，今天第${r.count}次。` });
          return { ok: true, ...r };
        }
        if (operation === 'ack' && method === 'POST') {
          if (!s.apps[body.id]) throw Error('unknown_app');
          s.ack ??= {}; s.ack[body.id] = { on: body.on === true, at: now() }; return { ok: true };
        }
        throw Error('unsupported_lock_operation');
      });
    }
  };
}
