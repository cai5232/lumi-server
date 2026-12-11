const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const streams = new WeakMap();

export function beginChatTextStream(res, { heartbeatMs = 10000 } = {}) {
  if (res.destroyed || res.writableEnded) return null;
  if (streams.has(res)) return streams.get(res);
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "x-accel-buffering": "no",
    "access-control-allow-origin": "*"
  });
  res.flushHeaders?.();
  res.write(": connected\n\n");
  const state = { hasText: false, timer: null };
  streams.set(res, state);
  const stop = () => { clearInterval(state.timer); state.timer = null; };
  state.timer = setInterval(() => {
    if (res.destroyed || res.writableEnded) return stop();
    res.write(": heartbeat\n\n");
  }, heartbeatMs);
  state.timer.unref?.();
  res.once?.('close', stop);
  res.once?.('finish', stop);
  return state;
}

export function chatTextStreamHasText(res) { return streams.get(res)?.hasText === true; }

function stopHeartbeat(res) {
  const state = streams.get(res);
  if (state) { clearInterval(state.timer); state.timer = null; }
}

export async function startChatTextStream(res, text, { chunkSize = 1024, delayMs = 0 } = {}) {
  const state = beginChatTextStream(res);
  if (!state) return;
  if (typeof text !== "string" || !text) return;
  state.hasText = true;
  const graphemes = typeof Intl.Segmenter === "function"
    ? Array.from(new Intl.Segmenter("zh", { granularity: "grapheme" }).segment(text), part => part.segment)
    : Array.from(text);
  for (let index = 0; index < graphemes.length; index += chunkSize) {
    const content = graphemes.slice(index, index + chunkSize).join("");
    res.write(`data: ${JSON.stringify({ type: "text", content })}\n\n`);
    if (delayMs > 0 && index + chunkSize < graphemes.length) await sleep(delayMs);
  }
}

export function finishChatTextStream(res, response) {
  stopHeartbeat(res);
  if (res.destroyed || res.writableEnded) return;
  res.write(`data: ${JSON.stringify({ type: "complete", response })}\n\n`);
  res.write(`data: ${JSON.stringify({ type: "done" })}\n\n`);
  res.end();
}

export function failChatTextStream(res, error) {
  stopHeartbeat(res);
  if (res.destroyed || res.writableEnded) return;
  const status = Number(error?.statusCode || error?.status);
  const message = String(error?.message || error || "生成失败");
  res.write(`data: ${JSON.stringify({ type: "error", content: Number.isInteger(status) && status >= 400 ? `HTTP ${status}：${message}` : message })}\n\n`);
  res.write(`data: ${JSON.stringify({ type: "done" })}\n\n`);
  res.end();
}

export async function sendChatTextResponse(res, response) {
  const message = response?.assistantMessage;
  const content = message?.contentType === "html" ? "" : String(message?.content || "");
  await startChatTextStream(res, content);
  finishChatTextStream(res, response);
}
