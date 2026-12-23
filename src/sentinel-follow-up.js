export const DEFAULT_WAKE_MINUTES = 18;
export const SILENT_WAKE_TOKEN = "[[LUMI_SILENT_WAKE]]";

export function normalizeWakeSettings(settings = {}) {
  const minutes = Number(settings.intervalMin);
  const interval = Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440 ? minutes : DEFAULT_WAKE_MINUTES;
  return { scheduleMode: settings.scheduleMode === 'ai' ? 'ai' : 'fixed', intervalMin: interval, intervalMax: interval };
}

export function parseWakeScheduleUpdate(input, current = {}) {
  const mode = input.scheduleMode ?? normalizeWakeSettings(current).scheduleMode;
  const minutes = Number(input.intervalMin ?? normalizeWakeSettings(current).intervalMin);
  if (!['fixed', 'ai'].includes(mode)) throw Object.assign(new Error('invalid_wake_schedule_mode'), { statusCode: 400 });
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw Object.assign(new Error('invalid_interval_minutes'), { statusCode: 400 });
  return { scheduleMode: mode, intervalMin: minutes, intervalMax: minutes };
}

export function wakeSchedule(settings = {}, decision = {}) {
  const normalized = normalizeWakeSettings(settings);
  const minutes = Number(decision?.nextWakeMinutes);
  // Reject malformed or unrepresentable dates instead of resetting the session
  // or repeatedly retrying a due wake. Explicit alarms have their own scheduler.
  if (normalized.scheduleMode === 'ai' && Number.isSafeInteger(minutes) && minutes >= 1 &&
      Date.now() + minutes * 60000 < 8.64e15) return { minutes, source: 'ai' };
  return { minutes: normalized.intervalMin, source: 'settings' };
}

// The actual due-time provenance matters: selecting AI cadence alone does not
// turn an initial/settings fallback or an early scene trigger into an AI promise.
export function requiresWakeMessage(thread, settings = {}, now = Date.now()) {
  const activity = thread?.activity || {};
  const due = Date.parse(activity.nextWakeAt || '');
  return normalizeWakeSettings(settings).scheduleMode === 'ai' && !settings.dnd &&
    ['ai', 'ai_required_retry'].includes(activity.nextWakeSource) &&
    Number.isFinite(due) && due <= now && !(thread?.wakeScenes?.snoozedUntil > now);
}

export const REQUIRED_WAKE_INSTRUCTION = '<wake_delivery_protocol>这次是你自己定时的唤醒，必须输出一条正常消息，不能选择静默或 action=none，也不能只输出调度标签。</wake_delivery_protocol>';

export function wakeScheduleInstruction(settings = {}, { requireMessage = false } = {}) {
  if (normalizeWakeSettings(settings).scheduleMode !== 'ai') return '';
  return '\n<next_wake_requirement>由你决定下次自主唤醒时间。请在本轮末尾附上 <sentinel_decision>{"nextWakeMinutes":30,"action":"message"}</sentinel_decision>，将分钟数改为你决定的正整数，action 填本轮允许的动作。' + (requireMessage ? '本轮必须发消息，不能选择静默；' : '选择静默时仍附上时间；') + '调度标签不显示在聊天中。</next_wake_requirement>';
}

export function wakeOutcome(generated, allowedActions, settings = {}, { requireMessage = false } = {}) {
  const decision = generated.sentinelDecision || {};
  const raw = generated.content || "";
  const actualText = String(raw).replaceAll(SILENT_WAKE_TOKEN, '').trim();
  const artifact = String(generated.htmlContent || '').replaceAll(SILENT_WAKE_TOKEN, '');
  const hasArtifact = /<(?:img|svg|canvas|video|audio)\b/i.test(artifact) || Boolean(artifact.replace(/<[^>]*>/g, '').trim());
  if (requireMessage && !actualText && !hasArtifact) throw Object.assign(new Error('自己定时的唤醒未生成实际消息，不能按静默完成'), { code: 'wake_required_message_missing' });
  const silent = !requireMessage && (generated.silentWake === true || raw.includes(SILENT_WAKE_TOKEN) || decision.action === "none" || allowedActions.every(action => action === "none"));
  const schedule = wakeSchedule(settings, decision);
  return {
    action: silent ? "none" : decision.action !== "none" && allowedActions.includes(decision.action) ? decision.action : "message",
    nextWakeMinutes: schedule.minutes,
    nextWakeSource: schedule.source,
    followUp: null,
    silent
  };
}

export function wakeSessionScope({ callMode, desktopCompanion, proactive, runtime }) {
  return callMode ? "call" : desktopCompanion ? "desktop" : proactive && runtime !== "kimi-harness" ? "wake" : "chat";
}

export function wakeIntervalMinutes(value, fallback = DEFAULT_WAKE_MINUTES) {
  const minutes = Number(value);
  return Number.isFinite(minutes) && minutes >= 1 ? Math.round(minutes) : fallback;
}

export function normalizeFollowUpDecision(decision, allowedActions) {
  const minutes = Number(decision?.followUpMinutes);
  const requestedAction = decision?.followUpAction;
  const action = requestedAction === "call" ? "phone" : requestedAction;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 24 * 60) return null;
  if (!["message", "phone"].includes(action) || !allowedActions.includes(action)) return null;
  return { minutes: wakeIntervalMinutes(minutes), action };
}
