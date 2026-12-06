import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {openHarnessRequestCapture,harnessCapturedRequestJSON} from '../src/harness-request-capture.js';

test('records final SDK bodies per HTTP attempt while forwarding identical bytes and SSE',async()=>{
 const received=[];const key='capture-private-test';
 const upstream=createServer(async(req,res)=>{const parts=[];for await(const p of req)parts.push(p);received.push({url:req.url,headers:req.headers,bytes:Buffer.concat(parts)});res.writeHead(received.length===2?502:200,{'content-type':'text/event-stream'});res.write('event: probe\n');res.end('data: exact stream\n\n');});
 await new Promise(r=>upstream.listen(0,'127.0.0.1',r));
 const capture=await openHarnessRequestCapture({baseURL:`http://127.0.0.1:${upstream.address().port}/coding/`,key});
 try{
  const body=' {"model":"test","system":[{"type":"text","text":"完整系统"}],"messages":[{"role":"user","content":[{"type":"text","text":"CLAUDE / Rules / style / Hook 注入原文\\n'+'长'.repeat(90000)+'"},{"type":"image","source":{"type":"base64","data":"PRIVATE_IMAGE","media_type":"image/png"}}]}],"tools":[],"stream":true} ';
  for(let i=0;i<2;i++){
   const response=await fetch(capture.baseURL+'v1/messages',{method:'POST',headers:{'x-api-key':key,'content-type':'application/json','anthropic-version':'2023-06-01'},body});
   assert.equal(response.status,i===1?502:200);assert.equal(await response.text(),'event: probe\ndata: exact stream\n\n');
  }
  assert.equal(received.length,2,'relay performs no retries');
  for(const r of received){assert.equal(r.bytes.toString(),body);assert.equal(r.url,'/coding/v1/messages');assert.equal(r.headers['x-api-key'],key);}
  const logged=JSON.parse(harnessCapturedRequestJSON(capture.requests,{}));assert.equal(logged.source,'sdk_upstream_http');assert.equal(logged.requests.length,2);
  assert.equal(logged.requests[1].status,502);assert.ok(JSON.stringify(logged).includes('长'.repeat(90000)),'text is never abbreviated');
  assert.ok(!JSON.stringify(logged).includes('PRIVATE_IMAGE'));assert.ok(!JSON.stringify(logged).includes(key));assert.ok(!JSON.stringify(logged).includes('x-api-key'));
  assert.equal((await fetch(capture.baseURL+'v1/messages',{method:'POST',body:'{}'})).status,403);
  assert.equal(received.length,2);
 }finally{await capture.close();upstream.closeAllConnections();await new Promise(r=>upstream.close(r));}
});
test('absent HTTP capture is explicitly identified as application input, never final payload',()=>{
 const result=JSON.parse(harnessCapturedRequestJSON([], {messages:[]}));assert.equal(result.source,'application_input_only');assert.match(result.notice,/不代表最终请求/);
});
