// Callback DLC 联想召回客户端：经内网访问 callback-dlc 边车服务。
// 设计原则与上游一致：一切失败都开放（fail-open）——出错就当这轮没有联想。
// 参考：callback-dlc/host_example/coordination.py、pipeline/association_scheduler.py

import { randomUUID } from "node:crypto";

const ASSOC_URL = (process.env.LUMI_ASSOC_URL || "http://callback-dlc:8780").replace(/\/+$/, "");
const ASSOC_TOKEN = process.env.LUMI_ASSOC_TOKEN || "";

export const assocEnabled = Boolean(ASSOC_TOKEN) &&
  !["0", "false", "off"].includes(String(process.env.LUMI_ASSOC_ENABLED || "1").toLowerCase());

// 求安静的口哨语：这轮不联想（与 pipeline/association_scheduler.py 的 quiet 一致）
const QUIET_MARKERS = ["先让我缓缓", "让我缓一缓", "让我先缓缓", "听我讲完", "先听我说完", "先别打断", "先不用给建议"];
export function assocQuiet(text) {
  const value = String(text || "");
  return QUIET_MARKERS.some((marker) => value.includes(marker));
}

// 显性回忆意图：只有这种轮次才额外走当轮 query 通道（省判断开销）
const RECALL_INTENT = /记得|上次|之前|提过|说过|有没有|那次|那时候/;
export function assocRecallIntent(text) {
  return RECALL_INTENT.test(String(text || ""));
}

async function assocPost(path, body, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${ASSOC_URL}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-assoc-token": ASSOC_TOKEN },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data || data.schema_version !== "assoc.v1" || data.status !== "ok") return null;
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// 移植 scope_for：last_assistant_ids 只数已完成的可见助手回复，用于提及冷却
export function buildAssocScope(thread, rows, userMessageId, { basisAssistantId = "", requestId } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const ancestry = list
    .filter((row) => row && row.id && row.id !== userMessageId)
    .map((row) => String(row.id))
    .slice(-4);
  const assistantIds = list
    .filter((row) => row && row.role === "assistant" && row.id &&
      typeof row.content === "string" && row.content.trim())
    .map((row) => String(row.id))
    .slice(-6);
  return {
    session_id: String(thread.id),
    branch_id: String(thread.id),
    user_message_id: String(userMessageId),
    message_version: String(userMessageId),
    request_id: requestId || randomUUID(),
    ...(basisAssistantId ? { basis_assistant_message_id: String(basisAssistantId) } : {}),
    active_path_ancestry: ancestry,
    last_assistant_ids: assistantIds
  };
}

// 与 gateway._recent_text 同格式："role: content" 逐行
export function assocContextText(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => row && (row.role === "user" || row.role === "assistant") &&
      typeof row.content === "string" && row.content.trim())
    .slice(-12)
    .map((row) => `${row.role}: ${row.content.trim().slice(0, 1800)}`)
    .join("\n")
    .slice(-12000);
}

function validSelected(item) {
  return Boolean(item) && typeof item === "object" &&
    typeof item.candidate_id === "string" && item.candidate_id.trim() &&
    typeof item.event_id === "string" && item.event_id.trim() &&
    item.evidence_version !== undefined && item.evidence_version !== null &&
    typeof item.selection_token === "string" && item.selection_token.trim() &&
    typeof item.source_window === "string" && item.source_window.trim() &&
    ["mention", "understand"].includes(item.use);
}

// 移植 scheduler.render：understand 只给氛围提示；mention 给带日期的逐字窗口。
// 计划与结果分开陈述，未知结果绝不读成"已完成"。
export function renderAssocContext(item, directMemories = []) {
  if (!validSelected(item)) return "";
  const quote = String(item.excerpt || "");
  const source = String(item.source_window || "");
  if (!quote || !source.includes(quote)) return "";
  // 直接检索已命中同一事件时不重复注入
  if (directMemories.some((memory) => typeof memory === "string" && memory.includes(quote))) return "";
  if (item.use === "understand") return "（这轮留意对方当下的处境，顺着对方的话回应即可。）";
  const date = String(item.date || "").slice(0, 10);
  const position = source.indexOf(quote);
  const start = Math.max(0, position - 70);
  let windowText = source.slice(start, start + 220).trim();
  const planState = String(item.plan_state || "unknown");
  const outcomeState = String(item.outcome_state || "unknown");
  const planQuote = String(item.plan_quote || "").slice(0, 220);
  const outcomeQuote = String(item.outcome_quote || "").slice(0, 220);
  if (planState === "planned" && planQuote) {
    windowText = "当时的计划：" + planQuote.slice(0, 100);
    const labels = { completed: "已完成", cancelled: "已取消", rescheduled: "已改期" };
    if (labels[outcomeState] && outcomeQuote) {
      windowText += "\n" + labels[outcomeState] + "，后续原文：" + outcomeQuote.slice(0, 100);
    }
  }
  return `[联想回忆 · ${date} · 已核对存档]\n${windowText.slice(0, 220)}\n这轮已经查过。`;
}

// 每轮选择：先走预备好的跨话题候选（assoc_select），显性回忆意图时并行当轮 query。
// 返回 { scope, item|null }——item 为空也要把 scope 带回去，供落盘后 prepare 用。
export async function assocSelectForTurn({ thread, rows, userMessageId, latest, contextText, recallIntent }) {
  if (!assocEnabled || !String(latest || "").trim() || !userMessageId) return null;
  const scope = buildAssocScope(thread, rows, userMessageId);
  const attempts = [
    assocPost("/assoc_select", {
      schema_version: "assoc.v1", scope,
      context_text: String(contextText || "").slice(0, 12000),
      latest: String(latest).slice(0, 3000)
    }, 3500)
  ];
  if (recallIntent) {
    attempts.push(assocPost("/assoc_query", {
      schema_version: "assoc.v1", scope,
      query_text: String(latest).slice(0, 1200),
      context_text: String(latest).slice(0, 3000),
      remaining_ms: 3500
    }, 4500));
  }
  const results = await Promise.all(attempts);
  for (const data of results) {
    if (data && data.selected && validSelected(data.selected)) return { scope, item: data.selected };
  }
  return { scope, item: null };
}

// 回复落盘后结算：mentioned 才触发 6 回合冷却。判定在服务端做（含改述核对）。
export async function assocSettle({ scope, item, assistantMessageId, userText, response }) {
  if (!assocEnabled || !item || !item.selection_token || !assistantMessageId) return;
  await assocPost("/assoc_finish", {
    schema_version: "assoc.v1", scope,
    selection_token: item.selection_token,
    assistant_message_id: String(assistantMessageId),
    user_text: String(userText || "").slice(0, 3000),
    response: String(response || "").slice(0, 4000),
    item: {
      source_window: String(item.source_window || "").slice(0, 600),
      excerpt: String(item.excerpt || "").slice(0, 300),
      use: item.use
    }
  }, 15000);
}

// 每轮落盘后台预备下一轮的跨话题候选（basis 指向刚落盘的助手消息）。
export async function assocPrepareAfterTurn({ thread, rows, userMessageId, assistantMessageId, contextText }) {
  if (!assocEnabled || !assistantMessageId) return;
  const scope = buildAssocScope(thread, rows, userMessageId, { basisAssistantId: assistantMessageId });
  await assocPost("/assoc_prepare", {
    schema_version: "assoc.v1", scope,
    context_text: String(contextText || "").slice(0, 12000)
  }, 35000);
}
