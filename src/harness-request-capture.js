import {createServer} from 'node:http';
import {request as httpRequest} from 'node:http';
import {request as httpsRequest} from 'node:https';
import {modelRequestLogJSON} from './model-request-store.js';
import {createNativeUsageCapture} from './harness-native-usage.js';
import {anthropicErrorBody, anthropicToOpenAIRequest, estimateInputTokens, openAIToAnthropicResponse, pipeOpenAIStreamAsAnthropic} from './harness-openai-adapter.js';

// The SDK owns prompt assembly. Capture at its HTTP boundary, then forward the
// original bytes once; never reconstruct messages or modify cache directives.
// Providers speaking the OpenAI Chat Completions protocol are translated at
// this boundary (and only here); the captured log always shows the SDK's
// original Anthropic Messages request.
export async function openHarnessRequestCapture({baseURL,key,protocol='anthropic'}) {
  const upstream=new URL(baseURL), requests=[];
  const basePath=upstream.pathname.replace(/\/$/,'');
  const server=createServer(async(req,res)=>{
    const authorized=req.headers['x-api-key']===key||req.headers.authorization===`Bearer ${key}`;
    if(!authorized){res.writeHead(403);res.end();return;}
    const localPath=new URL(req.url,'http://localhost');
    if(!localPath.pathname.startsWith(basePath+'/')){res.writeHead(404);res.end();return;}
    let entry;
    try {
      const chunks=[];for await(const chunk of req)chunks.push(chunk);
      const bytes=Buffer.concat(chunks);
      if(req.method==='POST'&&/\/messages(\/count_tokens)?\/?$/.test(localPath.pathname)){
        let body;try{body=JSON.parse(bytes.toString('utf8'));}catch{body={captureError:'Request was not JSON; raw data omitted'};}
        // Authentication headers are never retained. Redact inline image bytes
        // using the same policy as existing logs, without changing sent bytes.
        const safe=JSON.parse(modelRequestLogJSON(body),(_name,value)=>typeof value==='string'?value.replaceAll(key,'[credential redacted]'):value);
        entry={sequence:requests.length+1,startedAt:new Date().toISOString(),method:req.method,path:localPath.pathname,...(protocol!=='anthropic'?{protocol}:{}),body:safe};
        requests.push(entry);
      }
      if(protocol==='openai'){
        return await forwardOpenAI(req,res,bytes,entry,{upstream,basePath,key});
      }
      const target=new URL(upstream.origin);target.pathname=localPath.pathname;target.search=localPath.search;
      const headers={...req.headers,host:upstream.host};
      delete headers.connection;delete headers['proxy-authorization'];delete headers['proxy-connection'];
      const started=Date.now();
      const outgoing=(upstream.protocol==='https:'?httpsRequest:httpRequest)(target,{method:req.method,headers},incoming=>{
        if(entry){entry.status=incoming.statusCode;entry.durationToHeadersMs=Date.now()-started;}
        // Observe only uncompressed SSE accounting; never decode/rewrite the
        // forwarded response or retain generated text in diagnostic metadata.
        if (entry && /text\/event-stream/i.test(incoming.headers['content-type'] || '') && !incoming.headers['content-encoding']) {
          const meter = createNativeUsageCapture(entry);
          incoming.on('data', chunk => meter.data(chunk));
          incoming.on('end', () => meter.end());
        }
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

// OpenAI-compatible upstream: only the Messages endpoints are meaningful.
// Anything else gets an explicit error so an incompatible provider can never
// be mistaken for a working Harness route.
async function forwardOpenAI(req,res,bytes,entry,{upstream,basePath,key}) {
  const path=localSubPath(req.url,basePath);
  const started=Date.now();
  const fail=(status,message)=>{
    if(entry){entry.status=status;entry.adapterError=String(message).slice(0,200);}
    if(!res.headersSent)res.writeHead(status,{'content-type':'application/json'});
    res.end(anthropicErrorBody(message));
  };
  if(req.method!=='POST'||!/^\/v1\/messages(\/count_tokens)?\/?$/.test(path)){
    return fail(404,`该供应商走 OpenAI 兼容适配层，不支持 Harness 请求的 ${req.method} ${path} 接口`);
  }
  let anthropicBody;
  try{anthropicBody=JSON.parse(bytes.toString('utf8'));}catch{return fail(400,'请求正文不是有效的 JSON');}
  if(/count_tokens\/?$/.test(path)){
    const estimate=estimateInputTokens(anthropicBody);
    if(entry)entry.status=200;
    res.writeHead(200,{'content-type':'application/json'});
    return res.end(JSON.stringify(estimate));
  }
  let openaiBody;
  try{openaiBody=anthropicToOpenAIRequest(anthropicBody);}
  catch(error){return fail(422,`OpenAI 适配层无法转换本次请求：${error.message}`);}
  const target=new URL(upstream.origin);
  target.pathname=`${basePath}/chat/completions`;
  const outgoing=(upstream.protocol==='https:'?httpsRequest:httpRequest)(target,{method:'POST',headers:{
    host:upstream.host,'content-type':'application/json',accept:openaiBody.stream?'text/event-stream':'application/json',
    authorization:`Bearer ${key}`,
  }},incoming=>{
    if(entry){entry.status=incoming.statusCode;entry.durationToHeadersMs=Date.now()-started;}
    if(incoming.statusCode<200||incoming.statusCode>=300){
      let detail='';incoming.setEncoding('utf8');
      incoming.on('data',c=>{detail=(detail+c).slice(-3000);});
      incoming.on('end',()=>{
        let message=detail;try{message=JSON.parse(detail).error?.message||detail;}catch{/* raw text */}
        fail(incoming.statusCode,`上游 HTTP ${incoming.statusCode}：${String(message).slice(0,800)}`);
      });
      incoming.resume?.();
      return;
    }
    if(openaiBody.stream){
      res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache',connection:'keep-alive'});
      incoming.once('data',()=>{if(entry)entry.durationToFirstChunkMs=Date.now()-started;});
      pipeOpenAIStreamAsAnthropic(incoming,res,{model:openaiBody.model,onUsage:(_translated,raw)=>{
        if(entry){
          entry.durationToCompletionMs=Date.now()-started;
          // Store numeric accounting only; never arbitrary upstream metadata.
          entry.upstreamUsage={promptTokens:Number(raw?.prompt_tokens||0),completionTokens:Number(raw?.completion_tokens||0),
            cacheReadReported:typeof raw?.prompt_tokens_details?.cached_tokens==='number',
            cachedTokens:Number(raw?.prompt_tokens_details?.cached_tokens||0)};
        }
      }});
      res.on('close',()=>{if(!res.writableEnded)incoming.destroy();});
      return;
    }
    const chunks=[];incoming.on('data',c=>chunks.push(c));
    incoming.on('end',()=>{
      try{
        const translated=openAIToAnthropicResponse(JSON.parse(Buffer.concat(chunks).toString('utf8')),openaiBody.model);
        res.writeHead(200,{'content-type':'application/json'});
        res.end(JSON.stringify(translated));
      }catch{fail(502,'上游返回了无法解析的响应');}
    });
  });
  outgoing.on('error',()=>{
    if(entry)entry.transportError='Upstream connection failed';
    fail(502,'Upstream connection failed');
  });
  res.on('close',()=>{if(!res.writableEnded)outgoing.destroy();});
  outgoing.end(JSON.stringify(openaiBody));
}

function localSubPath(url,basePath){
  const pathname=new URL(url,'http://localhost').pathname;
  return pathname.slice(basePath.length)||'/';
}

export function harnessCapturedRequestJSON(requests,applicationInput) {
  return modelRequestLogJSON(requests?.length?{
    source:'sdk_upstream_http',
    notice:'SDK 最终发往上游的请求正文，按真实 HTTP 调用顺序记录；认证头不记录，图片二进制省略。',
    requests,
  }:{source:'application_input_only',notice:'本次未捕获到上游 HTTP 请求；以下仅为 SDK 调用前输入，不代表最终请求。',applicationInput});
}
