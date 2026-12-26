import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createOmbreMemory} from '../src/ombre-memory.js';

test('Ombre adapter sends long original memory verbatim and keeps read/write tools separate',async t=>{
 const calls=[];const server=createServer(async(req,res)=>{
  let body='';for await(const part of req)body+=part;
  const data=JSON.parse(body);calls.push(data.params);
  assert.equal(req.headers.authorization,'Bearer test-only-token');
  res.setHeader('content-type','application/json');
  const text=data.params.name==='breath_search'?'[检索降级：向量未配置]\n[exact_bucket_id:true] [bucket_id:real-id]\n原话\n👣 Footprint：测试足迹\n\n📌 [核心准则] [bucket_id:pinned-id]\n第二段原话\n👣 Footprint：另一足迹\n\n=== ombre:result-ids ===\n```json\n{"bucket_ids":["real-id","pinned-id"]}\n```':'saved';
  res.end(JSON.stringify({jsonrpc:'2.0',id:data.id,result:{content:[{type:'text',text}]}}));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const api=createOmbreMemory({baseUrl:'http://127.0.0.1:'+server.address().port,token:'test-only-token'});
 const original='  他的原话，不能截断。\r\n\n'+ '粉色猫猫🐈。'.repeat(1200)+'\n  ';
 await api.write(original);assert.equal(calls[0].name,'hold');assert.equal(calls[0].arguments.content,original);
 assert.deepEqual(await api.search('原话'),[{id:'real-id',content:'原话'},{id:'pinned-id',content:'第二段原话'}]);
 await api.update('real-id',original);assert.equal(calls[2].name,'trace');assert.equal(calls[2].arguments.content,original);
});

test('HTTP failures and missing MCP acknowledgements never claim a successful memory save',async t=>{
 let status=503,body={message:'temporarily unavailable'};
 const server=createServer((req,res)=>{res.statusCode=status;res.setHeader('content-type','application/json');res.end(JSON.stringify(body));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const api=createOmbreMemory({baseUrl:'http://127.0.0.1:'+server.address().port,token:'test-only-token'});
 await assert.rejects(api.write('原话'),/memory_http_503/);
 status=200;body={};await assert.rejects(api.write('原话'),/memory_missing_tool_result/);
 body={result:{content:[]}};await assert.rejects(api.write('原话'),/memory_empty_acknowledgement/);
});
