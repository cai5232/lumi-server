import { StringDecoder } from 'node:string_decoder';

// Passive accounting tap: forwarding keeps the exact upstream bytes. Missing
// cache fields remain explicitly unreported; never infer hits from token deltas.
export function createNativeUsageCapture(entry, { now = Date.now } = {}) {
  const decoder = new StringDecoder('utf8');
  const started = now();
  let buffer = '', oversized = false;
  const readUsage = usage => {
    if (!usage || typeof usage !== 'object') return;
    const state = entry.upstreamUsage ||= { protocol: 'anthropic', inputReadReported: false, cacheReadReported: false, cacheWriteReported: false };
    for (const [field, output, flag] of [
      ['input_tokens','inputTokens','inputReadReported'],
      ['output_tokens','completionTokens',null],
      ['cache_read_input_tokens','cachedTokens','cacheReadReported'],
      ['cache_creation_input_tokens','cacheWriteTokens','cacheWriteReported'],
    ]) {
      if (typeof usage[field] === 'number' && Number.isSafeInteger(usage[field]) && usage[field] >= 0) {
        state[output] = usage[field];
        if (flag) state[flag] = true;
      }
    }
  };
  const line = value => {
    if (!value.startsWith('data:')) return;
    try {
      const event = JSON.parse(value.slice(5).trim());
      readUsage(event.message?.usage); readUsage(event.usage);
      if (event.type === 'message_stop') entry.durationToCompletionMs = now() - started;
    } catch { /* non-JSON events never affect forwarding or accounting */ }
  };
  return {
    data(chunk) {
      if (!Object.hasOwn(entry,'durationToFirstChunkMs')) entry.durationToFirstChunkMs = now() - started;
      const text = decoder.write(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      for (const part of text.split(/(?<=\n)/)) {
        const ended = part.endsWith('\n');
        if (!oversized) {
          buffer += part;
          if (buffer.length > 65536) { oversized = true; buffer = ''; }
        }
        if (ended) {
          if (!oversized) line(buffer.trimEnd());
          buffer = ''; oversized = false;
        }
      }
    },
    end() { if (!oversized && buffer) line(buffer + decoder.end()); buffer = ''; },
  };
}
