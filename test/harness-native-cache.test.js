import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createNativeUsageCapture} from '../src/harness-native-usage.js';
import {openHarnessRequestCapture} from '../src/harness-request-capture.js';

const sse = usage => `event: message_start\ndata: ${JSON.stringify({type:'message_start',message:{usage}})}\n\n`;
test('native accounting preserves missing versus zero and handles split UTF-8 without retaining output',()=>{
 const entry={},meter=createNativeUsageCapture(entry);
 const raw=Buffer.from(sse({input_tokens:500})+'data: '+JSON.stringify({type:'content_block_delta',delta:{text:'PRIVATE 🐈'}})+'\n\n'+'data: '+JSON.stringify({type:'message_delta',usage:{output_tokens:20}})+'\n\n');
 for(const byte of raw)meter.data(Buffer.from([byte]));meter.end();
 assert.equal(entry.upstreamUsage.inputTokens,500);
 assert.equal(entry.upstreamUsage.cacheReadReported,false);
 assert.equal(entry.upstreamUsage.cachedTokens,undefined);
 assert.equal(entry.upstreamUsage.completionTokens,20);
 assert.ok(!JSON.stringify(entry).includes('PRIVATE'));
 const zero={},z=createNativeUsageCapture(zero);z.data(Buffer.from(sse({cache_read_input_tokens:0})));z.end();
 assert.equal(zero.upstreamUsage.cacheReadReported,true);assert.equal(zero.upstreamUsage.cachedTokens,0);
});
test('oversized generated event cannot grow the meter or hide subsequent cache accounting',()=>{
 const entry={},meter=createNativeUsageCapture(entry);
 for(let i=0;i<100;i++)meter.data(Buffer.from('x'.repeat(10000)));
 meter.data(Buffer.from('\n'+sse({input_tokens:200,cache_read_input_tokens:12000,cache_creation_input_tokens:600})));
 meter.end();assert.equal(entry.upstreamUsage.cachedTokens,12000);assert.equal(entry.upstreamUsage.cacheWriteTokens,600);
});
test('native route forwards SDK cache markers and headers byte-for-byte and records real usage',async()=>{
 const key='native-private-test',received=[];
 const stream=sse({input_tokens:200,cache_read_input_tokens:8192})+'data: '+JSON.stringify({type:'message_delta',usage:{output_tokens:2}})+'\n\nevent: message_stop\ndata: {"type":"message_stop"}\n\n';
 const server=createServer(async(req,res)=>{const chunks=[];for await(const c of req)chunks.push(c);received.push({path:req.url,body:Buffer.concat(chunks).toString(),headers:req.headers});res.writeHead(200,{'content-type':'text/event-stream'});res.end(stream);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const capture=await openHarnessRequestCapture({baseURL:`http://127.0.0.1:${server.address().port}`,key,protocol:'anthropic'});
 const body=JSON.stringify({model:'test',stream:true,max_tokens:20,system:[{type:'text',text:'stable system',cache_control:{type:'ephemeral',ttl:'1h'}}],tools:[{name:'test_tool',input_schema:{type:'object'},cache_control:{type:'ephemeral',ttl:'1h'}}],messages:[{role:'user',content:[{type:'text',text:'hello',cache_control:{type:'ephemeral',ttl:'1h'}}]}]});
 try {
  const r=await fetch(new URL('v1/messages',capture.baseURL),{method:'POST',headers:{'x-api-key':key,'anthropic-version':'2023-06-01','anthropic-beta':'extended-cache-ttl-2025-04-11','content-type':'application/json'},body});
  assert.equal(await r.text(),stream);assert.equal(received[0].path,'/v1/messages');assert.equal(received[0].body,body);
  assert.equal(received[0].headers['anthropic-beta'],'extended-cache-ttl-2025-04-11');
  assert.equal(capture.requests[0].upstreamUsage.cachedTokens,8192);
  assert.ok(!JSON.stringify(capture.requests).includes(key));
 } finally {await capture.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
});
