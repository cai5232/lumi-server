import test from "node:test";
import assert from "node:assert/strict";
import { finishChatTextStream, sendChatTextResponse, startChatTextStream } from "../src/chat-text-stream.js";

function fakeResponse() {
  return {
    headers: null,
    chunks: [],
    ended: false,
    writeHead(status, headers) { this.status = status; this.headers = headers; },
    write(chunk) { this.chunks.push(chunk); },
    end(chunk) { if (chunk) this.chunks.push(chunk); this.ended = true; }
  };
}

test("visual chat stream emits only text before the complete response", async () => {
  const response = fakeResponse();
  const full = { assistantMessage: { content: "你好🌧️世界", thinking: "不显示", toolCalls: [{ name: "lookup" }] }, speechAudioBase64: "audio" };
  await startChatTextStream(response, full.assistantMessage.content, { chunkSize: 2, delayMs: 0 });
  finishChatTextStream(response, full);
  const events = response.chunks.filter(chunk => chunk.startsWith("data:")).map(chunk => JSON.parse(chunk.slice(5).trim()));
  assert.deepEqual(events.slice(0, 3), [
    { type: "text", content: "你好" },
    { type: "text", content: "🌧️世" },
    { type: "text", content: "界" }
  ]);
  assert.deepEqual(events.slice(-2), [{ type: "complete", response: full }, { type: "done" }]);
  assert.equal(response.headers["content-type"], "text/event-stream; charset=utf-8");
  assert.equal(response.ended, true);
});

test("replayed streamed responses use the same SSE envelope", async () => {
  const response = fakeResponse();
  const result = { assistantMessage: { content: "完整回复" } };
  await sendChatTextResponse(response, result);
  const events = response.chunks.filter(chunk => chunk.startsWith("data:")).map(chunk => JSON.parse(chunk.slice(5).trim()));
  assert.deepEqual(events, [{ type: "text", content: "完整回复" }, { type: "complete", response: result }, { type: "done" }]);
});

test("HTML-only messages do not get exposed as streamed text", async () => {
  const response = fakeResponse();
  await sendChatTextResponse(response, { assistantMessage: { content: "<html>", contentType: "html" } });
  assert.equal(response.chunks.filter(chunk => chunk.includes('"type":"text"')).length, 0);
});


test("completed long replies are delivered without a simulated typing timer", async () => {
  const res = fakeResponse();
  const text = "已完成🌸".repeat(3000);
  const delivery = startChatTextStream(res, text);
  const events = res.chunks.filter(c=>c.startsWith('data:')).map(c=>JSON.parse(c.slice(5).trim()));
  assert.equal(events.map(e=>e.content).join(''), text, 'the full safe reply is available immediately, not drip-fed over seconds');
  await delivery;
});

test('early SSE heartbeat survives an idle-closing proxy while the model is silent', async () => {
  const { createServer, request } = await import('node:http');
  const { beginChatTextStream } = await import('../src/chat-text-stream.js');
  const server = createServer(async (_req, res) => {
    beginChatTextStream(res, {heartbeatMs:15});
    await new Promise(r=>setTimeout(r,180));
    await startChatTextStream(res,'终于完成');
    finishChatTextStream(res,{assistantMessage:{content:'终于完成'}});
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try {
    const text=await new Promise((resolve,reject)=>{
      const req=request({hostname:'127.0.0.1',port:server.address().port},res=>{
        let body='';res.setEncoding('utf8');
        res.setTimeout(70,()=>res.destroy(Error('idle connection closed')));
        res.on('data',c=>body+=c);res.on('end',()=>resolve(body));res.on('error',reject);
      });
      req.setTimeout(70,()=>req.destroy(Error('no initial response')));req.on('error',reject);req.end();
    });
    assert.ok((text.match(/: heartbeat/g)||[]).length>=3);
    assert.equal((text.match(/: connected/g)||[]).length,1,'safe text must not reopen headers');
    assert.equal((text.match(/"type":"text"/g)||[]).length,1);
    assert.ok(text.includes('"type":"complete"'));
  } finally { server.closeAllConnections();await new Promise(r=>server.close(r)); }
});

test('heartbeat stops on socket close and upstream failures remain explicit SSE errors',async()=>{
  const { EventEmitter }=await import('node:events');
  const { beginChatTextStream, failChatTextStream }=await import('../src/chat-text-stream.js');
  const res=Object.assign(new EventEmitter(),fakeResponse());
  beginChatTextStream(res,{heartbeatMs:10});await new Promise(r=>setTimeout(r,35));
  res.emit('close');const count=res.chunks.length;await new Promise(r=>setTimeout(r,35));
  assert.equal(res.chunks.length,count,'closed mobile connections must not retain heartbeat writers');
  const failed=fakeResponse();beginChatTextStream(failed);
  failChatTextStream(failed,Object.assign(Error('upstream unavailable'),{statusCode:503}));
  assert.ok(failed.chunks.some(c=>c.includes('HTTP 503')));assert.equal(failed.ended,true);
});
