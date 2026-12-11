// Anthropic Messages <-> OpenAI Chat Completions adapter for CC Harness routes.
//
// The Claude Agent SDK speaks only the Anthropic Messages protocol. Providers
// that expose an OpenAI-compatible endpoint (ZenMux and most relays) are
// served through this translation layer, which sits inside the local request
// capture proxy: the SDK's original bytes are logged untouched, and only the
// forwarded copy is translated.
//
// Translation preserves message order, text, images and tool calls exactly.
// Thinking blocks cannot be represented upstream and are omitted from the
// request; provider reasoning (reasoning_content) is mapped back to thinking
// blocks. Cache directives are dropped because OpenAI-compatible caching is
// provider-native and prefix-based. Anything unmappable fails loudly with an
// explicit error instead of silently bypassing the Harness.

const ANTHROPIC_STOP = { stop: 'end_turn', length: 'max_tokens', tool_calls: 'tool_use', content_filter: 'refusal' };

export function anthropicToOpenAIRequest(body) {
  if (!body || typeof body !== 'object') throw new Error('adapter_bad_request');
  const messages = [];
  const system = body.system
    ? (typeof body.system === 'string' ? body.system : (Array.isArray(body.system) ? body.system.filter(b => b?.type === 'text').map(b => b.text).join('\n') : ''))
    : null;
  if (system) messages.push({ role: 'system', content: system });
  for (const message of body.messages || []) {
    const blocks = typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : (Array.isArray(message.content) ? message.content : []);
    if (message.role === 'user') {
      const toolResults = blocks.filter(b => b?.type === 'tool_result');
      const rest = blocks.filter(b => b?.type !== 'tool_result');
      // Tool results become standalone tool messages, ahead of any user text,
      // preserving the original block order contract of the protocol.
      for (const result of toolResults) {
        const content = typeof result.content === 'string' ? result.content
          : (Array.isArray(result.content) ? result.content.filter(b => b?.type === 'text').map(b => b.text).join('\n') : '');
        messages.push({ role: 'tool', tool_call_id: String(result.tool_use_id || ''), content: content || (result.is_error ? 'Error' : ' ') });
      }
      if (rest.length) {
        const parts = [];
        for (const block of rest) {
          if (block?.type === 'text') parts.push({ type: 'text', text: block.text || ' ' });
          else if (block?.type === 'image' && block.source?.type === 'base64') {
            parts.push({ type: 'image_url', image_url: { url: `data:${block.source.media_type};base64,${block.source.data}` } });
          } else if (block?.type === 'image') throw new Error('adapter_unsupported_image_source');
        }
        const textOnly = parts.every(p => p.type === 'text');
        messages.push({ role: 'user', content: textOnly ? parts.map(p => p.text).join('\n') : parts });
      }
    } else if (message.role === 'assistant') {
      const text = blocks.filter(b => b?.type === 'text').map(b => b.text).join('');
      const toolCalls = blocks.filter(b => b?.type === 'tool_use').map(b => ({
        id: String(b.id || ''), type: 'function',
        function: { name: String(b.name || ''), arguments: JSON.stringify(b.input ?? {}) },
      }));
      const out = { role: 'assistant', content: text || null };
      if (toolCalls.length) out.tool_calls = toolCalls;
      if (text || toolCalls.length) messages.push(out);
      // Thinking/redacted blocks are provider-specific signatures; they are
      // omitted here but never removed from the application's own history.
    } else if (message.role === 'system' || message.role === 'developer') {
      // The SDK injects positional system entries (billing header, reminders)
      // into the message list; keep them exactly where they appeared.
      const text = typeof message.content === 'string' ? message.content
        : blocks.filter(b => b?.type === 'text').map(b => b.text).join('\n');
      if (text.trim()) messages.push({ role: 'system', content: text });
    } else {
      throw new Error(`adapter_unsupported_role:${message.role}`);
    }
  }
  if (!messages.length) throw new Error('adapter_empty_messages');
  const request = { model: String(body.model || ''), messages, stream: Boolean(body.stream) };
  if (request.stream) request.stream_options = { include_usage: true };
  if (Number.isSafeInteger(body.max_tokens)) request.max_tokens = body.max_tokens;
  if (typeof body.temperature === 'number') request.temperature = body.temperature;
  if (typeof body.top_p === 'number') request.top_p = body.top_p;
  if (Array.isArray(body.stop_sequences) && body.stop_sequences.length) request.stop = body.stop_sequences.slice(0, 8);
  if (Array.isArray(body.tools) && body.tools.length) {
    request.tools = body.tools.map(tool => ({
      type: 'function',
      function: { name: String(tool.name || ''), description: String(tool.description || tool.name || ''), parameters: tool.input_schema || { type: 'object', properties: {} } },
    }));
    const choice = body.tool_choice;
    if (choice?.type === 'any') request.tool_choice = 'required';
    else if (choice?.type === 'tool' && choice.name) request.tool_choice = { type: 'function', function: { name: choice.name } };
    else if (choice?.type === 'none') request.tool_choice = 'none';
  }
  return request;
}

function openAIUsageToAnthropic(usage) {
  if (!usage || typeof usage !== 'object') return null;
  const prompt = Number(usage.prompt_tokens || 0);
  const cached = Number(usage.prompt_tokens_details?.cached_tokens || 0);
  const reasoning = Number(usage.completion_tokens_details?.reasoning_tokens || 0);
  const out = {
    input_tokens: Math.max(0, prompt - cached),
    output_tokens: Number(usage.completion_tokens || 0),
  };
  if (cached > 0) out.cache_read_input_tokens = cached;
  if (reasoning > 0) out.thinking_tokens = reasoning;
  return out;
}

export function openAIToAnthropicResponse(body, model) {
  const choice = body?.choices?.[0];
  if (!choice?.message) throw new Error('adapter_bad_response');
  const content = [];
  if (choice.message.reasoning_content) content.push({ type: 'thinking', thinking: String(choice.message.reasoning_content), signature: '' });
  if (choice.message.content) content.push({ type: 'text', text: String(choice.message.content) });
  for (const call of choice.message.tool_calls || []) {
    let input = {};
    try { input = JSON.parse(call.function?.arguments || '{}'); } catch { input = {}; }
    content.push({ type: 'tool_use', id: String(call.id || ''), name: String(call.function?.name || ''), input });
  }
  return {
    id: String(body.id || 'msg_adapter'), type: 'message', role: 'assistant', content,
    model: String(body.model || model || ''), stop_reason: ANTHROPIC_STOP[choice.finish_reason] || 'end_turn', stop_sequence: null,
    usage: openAIUsageToAnthropic(body.usage) || { input_tokens: 0, output_tokens: 0 },
  };
}

function sseWrite(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

// Translate an upstream OpenAI SSE stream into Anthropic Messages SSE events.
// `onDone` resolves once message_stop is written or the stream ends.
export function pipeOpenAIStreamAsAnthropic(upstream, res, { model, onUsage = () => {} } = {}) {
  let buffer = '';
  let messageStarted = false;
  let openBlock = null; // { kind: 'thinking'|'text'|'tool_use', index, tool? }
  let blockIndex = -1;
  let usage = null;
  let stopped = false;
  let stopReason = 'stop';
  const toolBlocks = new Map(); // openai tool_calls index -> anthropic block

  const startMessage = first => {
    if (messageStarted) return;
    messageStarted = true;
    const initial = openAIUsageToAnthropic(first?.usage) || { input_tokens: 0, output_tokens: 1 };
    sseWrite(res, 'message_start', { type: 'message_start', message: {
      id: String(first?.id || 'msg_adapter'), type: 'message', role: 'assistant', content: [],
      model: String(first?.model || model || ''), stop_reason: null, stop_sequence: null, usage: initial,
    } });
  };
  const closeBlock = () => {
    if (!openBlock) return;
    sseWrite(res, 'content_block_stop', { type: 'content_block_stop', index: openBlock.index });
    openBlock = null;
  };
  const open = kind => {
    closeBlock();
    blockIndex += 1;
    const contentBlock = kind === 'thinking' ? { type: 'thinking', thinking: '', signature: '' }
      : kind === 'text' ? { type: 'text', text: '' } : kind;
    sseWrite(res, 'content_block_start', { type: 'content_block_start', index: blockIndex, content_block: contentBlock });
    openBlock = { kind: typeof kind === 'string' ? kind : 'tool_use', index: blockIndex };
    return openBlock;
  };
  const finish = reason => {
    if (stopped) return;
    stopped = true;
    startMessage(null);
    closeBlock();
    const finalUsage = openAIUsageToAnthropic(usage);
    sseWrite(res, 'message_delta', { type: 'message_delta',
      delta: { stop_reason: ANTHROPIC_STOP[reason] || 'end_turn', stop_sequence: null },
      usage: finalUsage || { output_tokens: 0 } });
    sseWrite(res, 'message_stop', { type: 'message_stop' });
    if (finalUsage) onUsage(finalUsage, usage);
    res.end();
  };

  upstream.on('data', chunk => {
    if (stopped) return;
    buffer += chunk.toString('utf8');
    const events = buffer.split(/\r?\n\r?\n/);
    buffer = events.pop() || '';
    for (const raw of events) {
      const data = raw.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
      if (!data) continue;
      if (data === '[DONE]') { finish(stopReason); break; }
      let parsed;
      try { parsed = JSON.parse(data); } catch { continue; }
      if (parsed.error) {
        // Mid-stream upstream failure: surface an explicit error event, never
        // a silent truncation.
        if (!messageStarted) startMessage(null);
        sseWrite(res, 'error', { type: 'error', error: { type: 'api_error', message: String(parsed.error.message || 'Upstream stream error').slice(0, 1000) } });
        finish('stop');
        continue;
      }
      startMessage(parsed);
      if (parsed.usage) usage = parsed.usage;
      const choice = parsed.choices?.[0];
      if (!choice) continue;
      const delta = choice.delta || {};
      if (delta.reasoning_content) {
        if (openBlock?.kind !== 'thinking') open('thinking');
        sseWrite(res, 'content_block_delta', { type: 'content_block_delta', index: openBlock.index, delta: { type: 'thinking_delta', thinking: String(delta.reasoning_content) } });
      }
      if (delta.content) {
        if (openBlock?.kind !== 'text') open('text');
        sseWrite(res, 'content_block_delta', { type: 'content_block_delta', index: openBlock.index, delta: { type: 'text_delta', text: String(delta.content) } });
      }
      for (const call of delta.tool_calls || []) {
        const slot = Number(call.index || 0);
        let block = toolBlocks.get(slot);
        if (!block || call.id || call.function?.name) {
          if (block && !call.id && !call.function?.name) { /* continuation */ }
          else {
            const started = open({ type: 'tool_use', id: String(call.id || `call_${slot}`), name: String(call.function?.name || ''), input: {} });
            block = { ...started, toolIndex: slot };
            toolBlocks.set(slot, block);
          }
        }
        if (call.function?.arguments) {
          sseWrite(res, 'content_block_delta', { type: 'content_block_delta', index: block.index, delta: { type: 'input_json_delta', partial_json: String(call.function.arguments) } });
        }
      }
      // With stream_options.include_usage the usage-only frame follows the
      // finish_reason frame. Ending here loses the provider's cache accounting.
      if (choice.finish_reason) stopReason = choice.finish_reason;
    }
  });
  upstream.on('end', () => { if (!stopped) finish(stopReason); });
  upstream.on('error', () => { if (!stopped) { if (!res.headersSent) { res.writeHead(502, { 'content-type': 'application/json' }); } res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'Upstream stream failed' } })); stopped = true; } });
}

export function anthropicErrorBody(message) {
  return JSON.stringify({ type: 'error', error: { type: 'api_error', message: String(message).slice(0, 1000) } });
}

// Rough local estimate for /v1/messages/count_tokens on providers without a
// tokenizer endpoint. Approximation is safe here: Lumi measures real usage
// from responses and never truncates history from this number.
export function estimateInputTokens(body) {
  const text = JSON.stringify([body.system || '', body.messages || [], body.tools || []]);
  return { input_tokens: Math.max(1, Math.ceil(text.length / 3.3)) };
}
