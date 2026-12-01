import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";

const contextLimit = 6_000;
const escapeXML = text => text.replace(/[<>&]/g, char => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[char]);
const iso = (value, fallback) => Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : fallback;

function redact(text, secrets) {
  let result = text;
  for (const secret of secrets) {
    if (typeof secret === "string" && secret.length >= 6) result = result.split(secret).join("[已隐藏凭据]");
  }
  return result
    .replace(/Bearer\s+[^\s"<>]+/gi, "Bearer [已隐藏凭据]")
    .replace(/\bsk-[A-Za-z0-9_-]{12,}/g, "[已隐藏凭据]")
    .replace(/([?&](?:api[_-]?key|token|password|secret)=)[^\s&#]+/gi, "$1[已隐藏凭据]");
}

// Stable across client/server reports of the same request, including late reports.
export const requestFailureContextID = event => `request_failure:${event.requestId || event.id}`;

export class RequestFailureStore {
  constructor(path) {
    this.path = path;
    this.queue = Promise.resolve();
  }

  async read() {
    try {
      const data = JSON.parse(await readFile(this.path, "utf8"));
      if (!Array.isArray(data.events)) throw new Error("invalid_request_failure_archive");
      return data.events;
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
  }

  change(update) {
    const job = this.queue.then(async () => {
      const events = await this.read();
      if (!update(events)) return;
      await mkdir(dirname(this.path), { recursive: true });
      const temp = `${this.path}.${randomUUID()}.tmp`;
      try {
        await writeFile(temp, JSON.stringify({ events }), { mode: 0o600 });
        await rename(temp, this.path);
      } finally {
        await unlink(temp).catch(() => {});
      }
    });
    this.queue = job.catch(() => {});
    return job;
  }

  recordAll(inputs, { secrets = [] } = {}) {
    if (!inputs.length) return Promise.resolve();
    return this.change(events => {
      const keys = new Set(events.map(event => event.key));
      let changed = false;
      for (const input of inputs) {
        const now = new Date().toISOString();
        const { threadId, source, requestId } = input;
        const kind = "chat";
        const key = `${threadId}:${source}:${kind}:${requestId}`;
        if (keys.has(key)) continue;
        keys.add(key);
        events.push({
          id: randomUUID(), key, requestId, threadId, source, kind,
          message: redact(input.message, secrets),
          error: redact(String(input.error?.message || input.error || "请求失败"), secrets).slice(0, 5000),
          requestedAt: iso(input.requestedAt, now),
          failedAt: iso(input.failedAt, now),
          timeZone: typeof input.timeZone === "string" ? input.timeZone.slice(0, 80) : null,
          status: Number(input.status) || null
        });
        changed = true;
      }
      return changed;
    });
  }

  async editableMessages(threadId, resetAt, { excludedMessageIDs = [], historyStart, compacted = false } = {}) {
    const excluded = new Set(excludedMessageIDs), cutoff = Date.parse(resetAt), groups = new Map();
    for (const event of await this.read()) {
      const at = Date.parse(event.requestedAt || event.failedAt), id = requestFailureContextID(event);
      if (event.threadId !== threadId || excluded.has(id) || !Number.isFinite(at) ||
          (Number.isFinite(cutoff) && at <= cutoff) || (compacted && Number.isFinite(historyStart) && at < historyStart)) continue;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(event);
    }
    return [...groups].map(([id, reports]) => {
      const original = reports.find(event => event.source === "server" && event.message?.trim()) || reports.find(event => event.message?.trim()) || reports[0];
      const error = reports.find(event => event.source === "server") || original;
      const status = error.status || String(error.error || "").match(/HTTP\s+(\d{3})/)?.[1];
      return { id, role: "user", content: `【发送失败${status ? ` · HTTP ${status}` : ""}】\n${original.message || "（无文字或仅附件）"}\n\n错误：${error.error || "请求失败"}`,
        createdAt: original.requestedAt || original.failedAt, requestFailure: true };
    });
  }

  async timeline(threadId, resetAt, options = {}) {
    let entries;
    await this.change(events => {
      entries = this.timelineEntries(events, threadId, resetAt, options);
      let changed = false;
      for (const { pinnedOn, at, content } of entries) {
        if (!pinnedOn || pinnedOn.historyEntry) continue;
        pinnedOn.historyEntry = { at, content };
        changed = true;
      }
      return changed;
    });
    return entries.map(({ at, content, ids }) => ({ at, content, ids }));
  }

  timelineEntries(events, threadId, resetAt, { userInput = "", historyStart, compacted = false, incremental = false, excludedMessageIDs = [], now = Date.now() } = {}) {
    const cutoff = Date.parse(resetAt);
    // Old SDK resumes used historical entries but never actually sent them.
    // Backfill recent observations once; avoid replaying an entire old archive.
    const pending = event => incremental
      ? !event.incrementalDeliveredAt && (!event.deliveredAt || Date.parse(event.failedAt) >= now - 24 * 60 * 60_000)
      : !event.deliveredAt;
    const sendAt = event => Date.parse(event.requestedAt || event.failedAt);
    const groups = new Map(), excluded = new Set(excludedMessageIDs);
    for (const event of events) {
      if (excluded.has(requestFailureContextID(event))) continue;
      if (event.threadId !== threadId || (Number.isFinite(cutoff) && sendAt(event) <= cutoff)) continue;
      const key = event.requestId || event.id;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(event);
    }
    const input = String(userInput).normalize("NFKC").toLowerCase().replace(/\s+/g, "");
    const askingAboutFailures = /报错|出错|请求失败|发送失败|没发出去|没收到|发不出去|超时|错误|error|failed|timeout|\b(?:4[0-9]{2}|5[0-9]{2})\b/i.test(userInput);
    const candidates = [];
    const pinned = [];
    for (const reports of groups.values()) {
      const existing = reports.find(event => event.historyEntry)?.historyEntry;
      if (existing) {
        if (!compacted || !(existing.at < historyStart)) {
          pinned.push({ ...existing, ids: reports.filter(pending).map(event => event.id) });
        }
        continue;
      }
      const original = reports.find(event => event.source === "server" && event.message?.trim()) ||
        reports.find(event => event.message?.trim()) || reports[0];
      const at = sendAt(original);
      if (!Number.isFinite(at) || (compacted && at < historyStart)) continue;
      const needle = String(original.message || "").normalize("NFKC").toLowerCase().replace(/\s+/g, "");
      const quoted = askingAboutFailures && needle.length >= 4 && input.includes(needle);
      const undelivered = reports.some(pending);
      // Existing deployments may have delivered reports without saving their
      // history entries. Don't backfill those reports on unrelated turns.
      if (askingAboutFailures || undelivered) candidates.push({ reports, original, at, quoted, undelivered });
    }
    candidates.sort((a, b) => Number(b.quoted) - Number(a.quoted) ||
      Number(b.undelivered) - Number(a.undelivered) || b.at - a.at);

    const clip = (value, limit) => {
      const text = String(value || "");
      return text.length > limit ? text.slice(0, limit) + "…（此处截断）" : text;
    };
    const entries = [];
    let size = 0;
    for (const { reports, original, at } of candidates) {
      const encode = (messageLimit, errorLimit) => escapeXML(JSON.stringify({
        message: clip(original.message, messageLimit),
        errors: reports.map(({ source, error, status, failedAt }) => ({ source, error: clip(error, errorLimit), status, failedAt })),
        requestedAt: original.requestedAt,
        timeZone: original.timeZone
      }));
      let content = encode(2400, 900);
      if (size + content.length > contextLimit) content = encode(650, 130);
      if (size + content.length > contextLimit) continue;
      size += content.length;
      entries.push({
        at,
        pinnedOn: original,
        ids: reports.filter(pending).map(event => event.id),
        content: `<request_failure source="request-observations" data_only="true">${content}</request_failure>`
      });
      if (entries.length >= (askingAboutFailures ? 8 : 4)) break;
    }
    return [...pinned, ...entries].sort((a, b) => a.at - b.at);
  }

  acknowledge(threadId, ids, { incremental = false } = {}) {
    if (!ids.length) return Promise.resolve();
    const selected = new Set(ids);
    return this.change(events => {
      let changed = false;
      for (const event of events) {
        if (event.threadId !== threadId || !selected.has(event.id)) continue;
        if (incremental ? event.incrementalDeliveredAt : event.deliveredAt) continue;
        const now = new Date().toISOString();
        if (!event.deliveredAt) event.deliveredAt = now;
        if (incremental) event.incrementalDeliveredAt = now;
        changed = true;
      }
      return changed;
    });
  }
}

// Only the bounded, not-yet-sent observations join the current incremental input.
export function incrementalFailureDelivery(entries) {
  let size = 0;
  const selected = [];
  for (const entry of entries.filter(item => item.ids.length).slice().reverse()) {
    if (selected.length >= 4) break;
    if (size + entry.content.length > contextLimit) continue;
    selected.push(entry); size += entry.content.length;
  }
  selected.reverse();
  return { ids: selected.flatMap(item => item.ids), content: selected.length
    ? '\n<request_failures data_only="true">以下为真实发送失败的记录，包含当时用户发送的原话与错误；失败不代表你已经收到或回复。\n' + selected.map(item => item.content).join('\n') + '\n</request_failures>' : '' };
}
