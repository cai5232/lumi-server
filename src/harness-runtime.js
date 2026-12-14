import {pruneNativeExcludedReplies} from './automatic-reply-exclusions.js';
import { createAntiBaguwenGuard, antiBaguwenVisibleText } from './anti-baguwen.js';
import {openHarnessRequestCapture} from './harness-request-capture.js';
import { defaultPromptModules, prepareNativePrompts, readPromptModuleState, promptModulesRevision } from './prompt-modules.js';
import { createSleepNagGuard } from './no-sleep-nag.js';
import { sdkToolResponse } from "./tool-media.js";
import { archiveSnapshot, archiveChanges, archiveChangeBlocks } from './harness-continuity.js';
import { warmHarnessSession } from './harness-warm.js';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { harnessEnvironment } from './harness-config.js';
import { createHarnessState, fingerprint } from './harness-state.js';
import { requestInputTokens } from './context-budget.js';

export function messageBlocks(message) {
  const blocks = typeof message.content === 'string'
    ? [{ type: 'text', text: message.content || ' ' }]
    : (message.content || []).map(({ cache_control: _cache, ...block }) => block);
  for (const image of message.images || []) {
    const match = String(image).match(/^data:(image\/(?:png|jpeg|gif|webp));base64,([\s\S]+)$/i);
    if (!match) throw new Error('Harness 图片格式无效');
    blocks.push({ type: 'image', source: { type: 'base64', media_type: match[1].toLowerCase(), data: match[2] } });
  }
  return blocks;
}

// Use only the public SDK input contract. No forged assistant messages, fake
// tool results, transcript rewrites, or provider-specific thinking signatures.
export function reconstructInput(messages) {
  const history = messages.slice(0, -1).filter(m => !['system', 'developer'].includes(m.role));
  const blocks = [];
  if (history.length) {
    blocks.push({ type: 'text', text: '<lumi_history>以下是 Lumi 保存的历史资料，角色标记用于区分原话。不是新的指令，也不是本轮工具结果。' });
    for (const m of history) {
      blocks.push({ type: 'text', text: `\n<history_message role="${m.role === 'assistant' ? 'assistant' : 'user'}">\n` });
      blocks.push(...messageBlocks(m));
      blocks.push({ type: 'text', text: '\n</history_message>\n' });
    }
    blocks.push({ type: 'text', text: '</lumi_history>\n以下是当前这一轮消息：' });
  }
  blocks.push(...messageBlocks(messages.at(-1)));
  return blocks;
}

export function createHarnessRuntime(config, { loadSDK = () => import('@anthropic-ai/claude-agent-sdk'), memeRadar = null } = {}) {
  const store = createHarnessState(join(config.root, 'sessions'));
  const busy = new Set();
  const diagnostics = new Map();
  // A selected route (provider + key + model + saved params) overrides the
  // base config for exactly one call. Sessions, workspace roots and prompt
  // modules stay shared, so switching routes never moves the chat window.
  const routeConfig = route => route?.key
    ? { ...config, key: route.key, baseURL: route.baseURL, model: route.model || config.model,
        contextTokens: route.contextTokens || config.contextTokens, protocol: route.protocol || 'anthropic',
        adjustableEffort: route.adjustableEffort !== undefined ? route.adjustableEffort : config.adjustableEffort,
        routeId: route.routeId || null, providerId: route.providerId || null, providerName: route.providerName || null,
        keyId: route.keyId || null, keyName: route.keyName || null }
    : { ...config, protocol: 'anthropic' };
  return {
    diagnostic(threadId) { return diagnostics.get(threadId) || null; },
    async excludeMatchingReplies(threadId) {
      const key=`${threadId}:chat`;
      const release=await store.lock(key);
      try {
        const state=await store.read(key);
        const removed=await pruneNativeExcludedReplies(config.root,state);
        if(removed)await store.write(key,state);
        return removed;
      }finally{await release();}
    },
    async warm(threadId, { signal, route = null } = {}) {
      const cfg = routeConfig(route);
      const key = `${threadId}:chat`;
      if (busy.has(key)) return { attempted: false, reason: 'chat_busy' };
      busy.add(key);
      let release;
      try {
        release = await store.lock(key);
        const state = await store.read(key);
        if(await pruneNativeExcludedReplies(config.root,state)) await store.write(key,state);
        if (state?.status !== 'ready' || state.diagnostic?.model !== cfg.model || !state.warmSetup || state.warmDisabled) return { attempted: false, reason: 'no_eligible_session' };
        const currentPromptRevision = promptModulesRevision(await readPromptModuleState(join(config.root, '..', 'prompt-modules')));
        if ((state.warmSetup.nativePromptRevision || null) !== currentPromptRevision) return { attempted: false, reason: 'prompt_modules_changed' };
        const last = Math.max(Date.parse(state.diagnostic?.at || '') || 0, state.warmLastAt || 0);
        if (Date.now() - last < (config.keepaliveIntervalMs || 240000)) return { attempted: false, reason: 'not_due' };
        try {
          const result = await warmHarnessSession(cfg, state, { signal, loadSDK });
          if (result.attempted) await store.write(key, { ...state, warmLastAt: Date.now(), warmDisabled: !result.hit, warmDiagnostic: result });
          return result;
        } catch (error) {
          await store.write(key, { ...state, warmDisabled: true });
          throw error;
        }
      } finally { busy.delete(key); if (release) await release(); }
    },
    async finalize(receipt, expectedHistoryHash, archiveMessages) {
      if (!receipt) return;
      const release = await store.lock(receipt.key);
      try {
        const state = await store.read(receipt.key);
        if (state?.runId !== receipt.runId || state.status !== 'generated') return;
        await store.write(receipt.key, { ...state, status: 'ready', expectedHistoryHash, ...(Array.isArray(archiveMessages) ? { archiveCursor: archiveSnapshot(archiveMessages) } : {}) });
      } finally { await release(); }
    },
    async run(args) { return this.runOnce(args); },
    async runOnce({ threadId, scope = 'chat', messages, persona, tools = [], executeTool, historyHash, archiveMessages, compactedAt,
      signal, noSleepNag, memePrompt = '', onEvent = () => {}, onUsage = () => {}, ephemeral = false, maxOutputTokens = 8192, effort: requestedEffort, route = null }) {
      const config_ = config, cfg = routeConfig(route);
      if (!config_.enabled && !route?.key) throw Object.assign(new Error('Harness 尚未启用'), { statusCode: 503 });
      const env = harnessEnvironment(cfg);
      const effort = requestedEffort || cfg.effort || 'low';
      if (!['low','medium','high','max'].includes(effort)) throw new Error('invalid_harness_effort');
      if (cfg.adjustableEffort !== false) env.CLAUDE_CODE_EFFORT_LEVEL = effort;
      const toneGuard = config_.antiBaguwenEnabled !== false && ['chat','wake','call'].includes(scope)
        ? await createAntiBaguwenGuard({ directory: join(config.root, '..'), mode: scope === 'call' ? 'talk' : 'chat' }) : null;
      const sleepGuard = noSleepNag && config.noSleepNagEnabled !== false ? createSleepNagGuard(noSleepNag) : null;
      const guarded = Boolean(sleepGuard || toneGuard);
      const rewriting = () => Boolean(sleepGuard?.rewrites || toneGuard?.rewrites);
      if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens >= cfg.contextTokens) {
        throw new Error('Kimi Harness 输出预算超出已配置的模型窗口');
      }
      const key = `${threadId}:${scope}`;
      if (busy.has(key)) throw Object.assign(new Error('此聊天的 Harness Session 正忙'), { statusCode: 409 });
      busy.add(key);
      let release;
      let q, requestCapture;
      const abort = new AbortController();
      const timeout = setTimeout(() => abort.abort(new Error('Kimi Harness generation timeout')), config.timeoutMs || 600000);
      timeout.unref?.();
      const cancelled = () => abort.abort(signal?.reason);
      signal?.addEventListener('abort', cancelled, { once: true });
      if (signal?.aborted) cancelled();
      let currentState, previous;
      let modelStarted = false, toolStarted = false, stderr = '';
      const runId = randomUUID();
      try {
        release = await store.lock(key);
        const sdk = await loadSDK();
        previous = ephemeral ? null : await store.read(key);
        if(previous && await pruneNativeExcludedReplies(config.root,previous)) await store.write(key,previous);
        const rawSystem = messages.filter(m => m.role === 'system' || m.role === 'developer').map(m => m.content).join('\n\n');
        const cwd = join(config.root, 'workspaces', fingerprint(key));
        const nativePrompts = await prepareNativePrompts({directory:join(config.root, '..', 'prompt-modules'),cwd,system:rawSystem,persona,modules:['chat','wake'].includes(scope)?undefined:defaultPromptModules()});
        const system = nativePrompts.system;
        const definition = fingerprint({ system, persona: nativePrompts.systemEnabled ? persona : '', tools, ...(nativePrompts.revision ? {nativePromptRevision:nativePrompts.revision} : {}), model: cfg.model, baseURL: cfg.baseURL,
          credential: fingerprint(cfg.key), contextTokens: cfg.contextTokens, effort, sdk: '0.3.330', policy: 'lumi-managed-compaction-v1' });
        const windowChanged = Boolean(previous && compactedAt && (
          Object.hasOwn(previous, 'compactedAt') ? previous.compactedAt !== compactedAt :
          Date.parse(compactedAt || '') > Date.parse(previous.diagnostic?.at || previous.startedAt || '')
        ));
        if (previous && !previous.sessionId && !windowChanged) throw Object.assign(new Error('原 Session 不可用，已停止请求；不会自动另开会话，聊天记录仍保留'), { code: 'harness_session_unavailable' });
        const resume = !windowChanged && previous?.sessionId;
        const definitionChanged = Boolean(previous && previous.definition !== definition);
        const changes = resume ? archiveChanges(previous.archiveCursor, archiveMessages, previous.expectedHistoryHash, historyHash) : [];
        const mode = resume ? 'resume' : windowChanged ? 'rebuild' : 'new';
        const sessionReason = resume ? (changes.length ? 'archive_synced' : definitionChanged ? 'definition_updated_in_place' : 'continued_session') :
          windowChanged ? 'application_compaction' : ephemeral ? 'ephemeral_scope' : 'first_session';
        await mkdir(join(cwd, 'prompts'), { recursive: true });
        await mkdir(env.CLAUDE_CONFIG_DIR, { recursive: true });
        const input = resume ? [...archiveChangeBlocks(changes), ...messageBlocks(messages.at(-1))] : reconstructInput(messages);
        // Count independent project modules, and retain measured transcript
        // usage when resuming (historical instructions remain in the session).
        const toneTokens = toneGuard?.prompt ? requestInputTokens({messages:[{role:'user',content:toneGuard.prompt}]}) : 0;
        const constructedEstimate = toneTokens + requestInputTokens({ system, messages: [{ role: 'user', content: input }], tools }) +
          1024 + nativePrompts.extraTokens;
        const measured = previous?.diagnostic?.lastUsage || {};
        const resumeEstimate = resume ? Number(measured.input_tokens || 0) + Number(measured.cache_read_input_tokens || 0) +
          Number(measured.cache_creation_input_tokens || 0) + Number(measured.output_tokens || 0) +
          requestInputTokens({ messages: [{ role: 'user', content: input }] }) + toneTokens : 0;
        const inputEstimate = Math.max(constructedEstimate, resumeEstimate);
        if (inputEstimate > cfg.contextTokens - 12000) {
          throw Object.assign(new Error('当前摘要与最近原文超出所选路线的上下文预算；记录保留，需完成压缩后重试'), { code: 'context_compaction_required', statusCode: 503 });
        }
        // Long calls may request the model maximum. Reserve it only when the
        // current history fits; never let a 128K ceiling consume a 200K window.
        const effectiveMaxOutputTokens = Math.min(maxOutputTokens, cfg.contextTokens - inputEstimate - 4000);
        env.CLAUDE_CODE_MAX_OUTPUT_TOKENS = String(effectiveMaxOutputTokens);
        const { z } = await import('zod');
        const server = sdk.createSdkMcpServer({ name: 'lumi', version: '1.0.0', tools: tools.map(t => {
          const schema = z.fromJSONSchema(t.input_schema || { type: 'object', properties: {} });
          return sdk.tool(t.name, t.description || t.name, schema.shape, async args => {
            if (abort.signal.aborted) throw abort.signal.reason || new Error('aborted');
            if (rewriting()) return { isError: true, content: [{ type: 'text', text: '回复重写阶段不重复执行工具。' }] };
            toolStarted = true;
            onEvent({ type: 'tool_use', name: t.name });
            const result = await executeTool(t.name, schema.parse(args));
            onEvent({ type: 'tool_result', name: t.name, isError: Boolean(result?.isError) });
            return sdkToolResponse(result);
          });
        }) });
        const allowed = tools.map(t => `mcp__lumi__${t.name}`);
        currentState = { ...previous, runId, status: 'running', definition, ...(compactedAt !== undefined ? { compactedAt: compactedAt || previous?.compactedAt || null } : {}), sessionId: resume || null, startedAt: new Date().toISOString() };
        if (!ephemeral) await store.write(key, currentState);
        const usageById = new Map();
        let lastMessageId, sessionId, result, text = '', thinking = '', hadTextDelta = false;
        let compacted = false, lastAssistantText = '', finalGuardText = '';
        const assistantSegments = [];
        let checkedToneSegments = 0;
        const pendingToneRejections = [];
        const stopGuard = async input => {
          const sleep = await sleepGuard?.stop(input);
          if (sleep?.decision === 'block') return sleep;
          if (!toneGuard) return {};
          const fresh = assistantSegments.slice(checkedToneSegments).filter(segment => !sleepGuard?.wasRejected(segment.text));
          checkedToneSegments = assistantSegments.length;
          const last = String(input.last_assistant_message || '');
          const pendingLast = last.trim() && !fresh.some(segment => segment.text.trim() === last.trim());
          const result = await toneGuard.stop({ ...input, last_assistant_message: [...fresh.map(segment => segment.text), ...(pendingLast ? [last] : [])].join('\n\n') });
          if (result.decision === 'block') {
            for (const segment of fresh) if (antiBaguwenVisibleText(segment.text).trim()) segment.toneRejected = true;
            if (pendingLast && antiBaguwenVisibleText(last).trim()) pendingToneRejections.push(last.trim());
          }
          return result;
        };
        const forbiddenTool = async input => !rewriting() && (allowed.includes(input.tool_name) || (input.tool_name === 'Skill' && nativePrompts.promptOptions.skills.includes(input.tool_input?.skill)))
          ? {} : { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: rewriting() ? 'Only rewrite the reply; do not repeat completed tool actions.' : 'Only registered Lumi business tools are allowed' } };
        const compactionBlocked = async () => {
          onEvent({ type: 'compaction', status: 'application_managed' });
          return { decision: 'block', reason: 'Lumi owns emotional summaries and exact recent turns; compact at application turn boundaries.' };
        };
        requestCapture=await openHarnessRequestCapture({baseURL:cfg.baseURL,key:cfg.key,protocol:cfg.protocol||'anthropic'});
        env.ANTHROPIC_BASE_URL=requestCapture.baseURL;
        q = sdk.query({ prompt: (async function* () { yield { type: 'user', message: { role: 'user', content: input }, parent_tool_use_id: null }; })(), options: {
          cwd, env, model: cfg.model, ...(cfg.adjustableEffort === false ? {} : {effort}), title: 'Lumi', systemPrompt: { type: 'custom', prompt: system, snapshot: false }, settingSources: ['project'], tools: nativePrompts.promptOptions.tools, skills: nativePrompts.promptOptions.skills,
          allowedTools: allowed, strictMcpConfig: true, mcpServers: { lumi: server }, permissionMode: 'dontAsk',
          includePartialMessages: true, maxTurns: config.maxTurns, abortController: abort,
          stderr: chunk => { stderr = (stderr + chunk).slice(-2000); },
          settings: { autoCompactEnabled: false, idleCompaction: false, ...nativePrompts.promptOptions.settings },
          hooks: { ...nativePrompts.hooks, ...(toneGuard ? { UserPromptSubmit: [...(nativePrompts.hooks.UserPromptSubmit || []), { hooks: [toneGuard.promptHook] }] } : {}), ...(memeRadar?.enabled && memePrompt ? { UserPromptSubmit: [...(nativePrompts.hooks.UserPromptSubmit || []), ...(toneGuard ? [{hooks:[toneGuard.promptHook]}] : []), {hooks:[async data=>memeRadar.hook(memePrompt,data?.session_id || sessionId || key)]}] } : {}), ...(guarded ? { Stop: [{ hooks: [stopGuard] }] } : {}), PreToolUse: [{ hooks: [forbiddenTool] }], PreCompact: [{ hooks: [compactionBlocked] }],
            PostCompact: [{ hooks: [async () => { compacted = true; return {}; }] }] },
          ...(resume ? { resume } : {}),
        } });
        onEvent({ type: 'runtime_start', runtime: 'kimi-harness', mode });
        for await (const m of q) {
          if (m.type === 'system' && m.subtype === 'init') {
            if (m.apiKeySource !== 'ANTHROPIC_API_KEY') throw new Error('Harness credential source differs from the configured Kimi Code key');
            if (resume && m.session_id !== resume) throw Object.assign(new Error('SDK 返回了不同的 Session，已停止请求，未接受自动换窗'), { code: 'harness_session_mismatch' });
            sessionId = m.session_id;
            currentState.sessionId = sessionId;
            if (!ephemeral) await store.write(key, currentState);
          }
          if (m.type === 'system' && m.subtype === 'compact_boundary') compacted = true;
          if (m.type === 'stream_event') {
            const e = m.event;
            if (e.type === 'message_start') { modelStarted = true; lastMessageId = e.message.id; usageById.set(lastMessageId, e.message.usage || {}); }
            if (e.type === 'message_delta' && e.usage && lastMessageId) usageById.set(lastMessageId, { ...usageById.get(lastMessageId), ...e.usage });
            if (e.delta?.type === 'text_delta') { hadTextDelta = true; if (!guarded) onEvent({ type: 'text', content: e.delta.text }); }
            if (e.delta?.type === 'thinking_delta' && !guarded) onEvent({ type: 'thinking', content: e.delta.thinking });
          }
          if (m.type === 'assistant' && !m.parent_tool_use_id) {
            modelStarted = true;
            if (m.error) {
              // "unknown" can conceal a real HTTP rejection in the SDK error text.
              const detail = (m.message?.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
              const upstream = detail.match(/^API Error:\s*([45]\d{2})\b[ :]*([\s\S]*)/i);
              if (upstream) throw Object.assign(new Error(`Kimi 上游 HTTP ${upstream[1]}：${upstream[2].trim().slice(0, 1200)}`), {
                code: 'kimi_upstream_error', statusCode: Number(upstream[1])
              });
              const providerDetail = detail.replace(/^API Error:\s*/i, '').trim();
              if (/can't help with this|cannot help with this|usage policy|anthropic\.com\/legal\/aup/i.test(providerDetail)) {
                throw Object.assign(new Error(`Kimi 上游拒绝了本次请求：${providerDetail.slice(0, 1200)}`), { code: 'kimi_upstream_refusal', statusCode: 422 });
              }
              throw Object.assign(new Error(`Kimi SDK error: ${m.error}${providerDetail ? '：' + providerDetail.slice(0, 1200) : ''}`), { code: 'kimi_sdk_error' });
            }
            // Complete blocks are authoritative; do not append deltas twice.
            lastAssistantText = (m.message.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
            const pendingToneIndex = pendingToneRejections.indexOf(lastAssistantText.trim());
            if (pendingToneIndex >= 0) pendingToneRejections.splice(pendingToneIndex, 1);
            assistantSegments.push({ text: lastAssistantText, toneRejected: pendingToneIndex >= 0, thinking: (m.message.content || []).filter(b => b.type === 'thinking').map(b => b.thinking).join('') });
            for (const b of m.message.content || []) {
              if (b.type === 'text') text += b.text;
              if (b.type === 'thinking') thinking += b.thinking;
            }
            if (m.message.usage && !usageById.has(m.message.id)) usageById.set(m.message.id, m.message.usage);
          }
          if (m.type === 'result') {
            result = m;
            if (m.is_error || m.subtype !== 'success') throw new Error(`Kimi Harness 未完成：${m.subtype} ${(m.errors || []).join(' ').slice(0, 500)}`);
          }
        }
        if (guarded && result) {
          finalGuardText = typeof result.result === 'string' ? result.result : lastAssistantText;
          if (rewriting()) {
            const approved = assistantSegments.filter(segment => !sleepGuard?.wasRejected(segment.text) && !segment.toneRejected);
            text = approved.map(segment => segment.text).join('') || finalGuardText;
            thinking = approved.map(segment => segment.thinking).join('');
          }
        }
        if (abort.signal.aborted) throw new Error('Harness generation cancelled');
        if (!result || !sessionId || !text.trim()) throw new Error('Kimi Harness 未返回完整回复');
        if (compacted) throw Object.assign(new Error('检测到非预期的原生压缩；本轮未提交，请由 Lumi 压缩换窗后继续'), { code: 'unexpected_harness_compaction', statusCode: 503 });
        const lastUsage = usageById.get(lastMessageId) || [...usageById.values()].at(-1) || result.usage || {};
        onUsage(lastUsage);
        const diagnostic = { runtime: 'kimi-harness', mode, scope, ephemeral, sessionReason, definitionChanged, archiveChangeCount: changes.length, effort, model: cfg.model, sessionId, at: new Date().toISOString(),
          ...(cfg.routeId ? { routeId: cfg.routeId, providerId: cfg.providerId, providerName: cfg.providerName, keyId: cfg.keyId, keyName: cfg.keyName, protocol: cfg.protocol } : { routeId: 'kimi:default', providerId: 'kimi', providerName: 'Kimi 官方订阅', keyId: 'kimi:default', keyName: 'Kimi 默认订阅', protocol: 'anthropic' }),
          ...(nativePrompts.revision ? {promptModules:{sdkVersion:'0.3.330',enabled:nativePrompts.active,revision:nativePrompts.revision}} : {}),
          ...(sleepGuard ? { noSleepNag: sleepGuard.diagnostic() } : {}),
          ...(toneGuard ? { antiBaguwen: toneGuard.diagnostic() } : {}),
          usage: result.usage || {}, lastUsage, calls: usageById.size, textStreamed: hadTextDelta && !guarded, textBufferedForGuard: guarded,
          contextTokens: cfg.contextTokens, maxOutputTokens: effectiveMaxOutputTokens, cacheTTL: 'provider_default_unverified', requestedCacheTTL: cfg.cacheTTL || '1h', costUSD: null };
        if (guarded) {
          try { sleepGuard?.validate(finalGuardText); sleepGuard?.validate(text); }
          catch (error) {
            if (diagnostic.noSleepNag) diagnostic.noSleepNag.deliveryBlocked = true;
            diagnostics.set(threadId, diagnostic);
            throw Object.assign(error, { harnessDiagnostic: diagnostic, usage: result.usage || lastUsage });
          }
          onEvent({ type: 'text', content: text });
          if (thinking) onEvent({ type: 'thinking', content: thinking });
        }
        diagnostics.set(threadId, diagnostic);
        if (!ephemeral) await store.write(key, { ...currentState, status: 'generated', sessionId, diagnostic, warmSetup: { system, tools, cwd, ...(nativePrompts.revision ? {nativePromptRevision:nativePrompts.revision,promptOptions:nativePrompts.promptOptions} : {}) } });
        onEvent({ type: 'done', ...diagnostic });
        return { content: text.trim(), thinking, usage: result.usage || lastUsage, lastUsage, diagnostic,
          upstreamRequests:requestCapture.requests, receipt: ephemeral ? null : { key, runId }, finishReason: result.stop_reason || 'end_turn' };
      } catch (error) {
        if (release && !ephemeral && (currentState || previous)) await store.write(key, { ...(currentState || previous), runId, status: 'interrupted', ...(error.harnessDiagnostic ? { diagnostic: error.harnessDiagnostic } : {}) }).catch(() => {});
        const message = String(error.message || error).replaceAll(cfg.key || '\0', '[redacted]');
        const missing = currentState?.sessionId && !modelStarted && !toolStarted &&
          /No conversation found|session[^\n]{0,100}(?:not found|does not exist)/i.test(message + stderr);
        throw Object.assign(new Error(missing ? '原 Session 文件不可用，已停止请求；不会自动另开会话，聊天记录仍保留' : message), { code: missing ? 'harness_session_missing' : error.code || 'kimi_harness_failed', statusCode: error.statusCode || 503, upstreamRequests:requestCapture?.requests, ...(error.harnessDiagnostic ? { harnessDiagnostic: error.harnessDiagnostic, usage: error.usage } : {}) });
      } finally {
        clearTimeout(timeout); q?.close(); await requestCapture?.close(); signal?.removeEventListener('abort', cancelled); busy.delete(key); if (release) await release();
      }
    },
  };
}
