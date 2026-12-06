import {createServer} from 'node:http';
import {request as httpRequest} from 'node:http';
import {request as httpsRequest} from 'node:https';
import {modelRequestLogJSON} from './model-request-store.js';

// The SDK owns prompt assembly. Capture at its HTTP boundary, then forward the
// original bytes once; never reconstruct messages or modify cache directives.
export async function openHarnessRequestCapture({baseURL,key}) {
  const upstream=new URL(baseURL), requests=[];
  const server=createServer(async(req,res)=>{
    const authorized=req.headers['x-api-key']===key||req.headers.authorization===`Bearer ${key}`;
    if(!authorized){res.writeHead(403);res.end();return;}
    const localPath=new URL(req.url,'http://localhost');
    const target=new URL(upstream.origin);target.pathname=localPath.pathname;target.search=localPath.search;
    if(!target.pathname.startsWith(upstream.pathname.replace(/\/$/,'')+'/')){res.writeHead(404);res.end();return;}
    let entry;
    try {
      const chunks=[];for await(const chunk of req)chunks.push(chunk);
      const bytes=Buffer.concat(chunks);
      if(req.method==='POST'&&/\/messages\/?$/.test(target.pathname)){
        let body;try{body=JSON.parse(bytes.toString('utf8'));}catch{body={captureError:'Request was not JSON; raw data omitted'};}
        // Authentication headers are never retained. Redact inline image bytes
        // using the same policy as existing logs, without changing sent bytes.
        const safe=JSON.parse(modelRequestLogJSON(body),(_name,value)=>typeof value==='string'?value.replaceAll(key,'[credential redacted]'):value);
        entry={sequence:requests.length+1,startedAt:new Date().toISOString(),method:req.method,path:target.pathname,body:safe};
        requests.push(entry);
      }
      const headers={...req.headers,host:upstream.host};
      delete headers.connection;delete headers['proxy-authorization'];delete headers['proxy-connection'];
      const started=Date.now();
      const outgoing=(upstream.protocol==='https:'?httpsRequest:httpRequest)(target,{method:req.method,headers},incoming=>{
        if(entry){entry.status=incoming.statusCode;entry.durationToHeadersMs=Date.now()-started;}
        res.writeHead(incoming.statusCode,incoming.headers);incoming.pipe(res);
        incoming.on('error',()=>res.destroy());
      });
      outgoing.on('error',()=>{
        if(entry)entry.transportError='Upstream connection failed';
        if(!res.headersSent)res.writeHead(502,{'content-type':'application/json'});
        res.end(JSON.stringify({error:{type:'api_error',message:'Upstream connection failed'}}));
      });
      res.on('close',()=>{if(!res.writableEnded)outgoing.destroy();});
      outgoing.end(bytes);
    } catch {
      if(entry)entry.transportError='Request forwarding failed';
      if(!res.headersSent)res.writeHead(502);res.end();
    }
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  return {baseURL:`http://127.0.0.1:${server.address().port}${upstream.pathname}`,requests,
    async close(){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
}

export function harnessCapturedRequestJSON(requests,applicationInput) {
  return modelRequestLogJSON(requests?.length?{
    source:'sdk_upstream_http',
    notice:'SDK 最终发往上游的请求正文，按真实 HTTP 调用顺序记录；认证头不记录，图片二进制省略。',
    requests,
  }:{source:'application_input_only',notice:'本次未捕获到上游 HTTP 请求；以下仅为 SDK 调用前输入，不代表最终请求。',applicationInput});
}
