import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';

export const MEMORY_DASHBOARD_PATH='/v1/memory-dashboard';
const cookieName='lumi_memory_access',ttl=30*60*1000;
const cookies=header=>String(header||'').split(';').map(x=>x.trim()).filter(Boolean);
const sign=(key,value)=>createHmac('sha256',key).update('memory-dashboard:'+value).digest('base64url');
function cookieValid(header,key,now){
 const value=cookies(header).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1)||'';
 const [expires,nonce,signature]=value.split('.');
 if(!key||!nonce||!signature||!/^\d+$/.test(expires)||Number(expires)<=now||Number(expires)>now+ttl)return false;
 const expected=Buffer.from(sign(key,expires+'.'+nonce)),actual=Buffer.from(signature);
 return expected.length===actual.length&&timingSafeEqual(expected,actual);
}
function rewriteHTML(html){
 const prefix=JSON.stringify(MEMORY_DASHBOARD_PATH);
 const bridge=`<script>(()=>{const prefix=${prefix};const map=value=>{try{const u=new URL(value,location.href);if(u.origin===location.origin&&!u.pathname.startsWith(prefix+'/')&&/^\\/(api|auth|static|dashboard|onboarding)(?:\\/|$)/.test(u.pathname)){u.pathname=prefix+u.pathname;return u.href;}}catch{}return value;};const original=window.fetch.bind(window);window.fetch=(input,options)=>original(input instanceof Request?new Request(map(input.url),input):map(input),options);const open=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(method,url,...args){return open.call(this,method,map(url),...args);};})();</script>`;
 return html.replace(/<head\b[^>]*>/i,head=>head+bridge)
  .replace(/\bconst BASE\s*=\s*location\.origin\s*;/g,`const BASE = location.origin + ${prefix};`)
  .replace(/\b(href|src|action)=(['"])\/(?!\/)/gi,(_,attribute,quote)=>`${attribute}=${quote}${MEMORY_DASHBOARD_PATH}/`)
  .replace(/(location\.href\s*=\s*['"])\/(?!\/)/g,(_,start)=>start+MEMORY_DASHBOARD_PATH+'/');
}
export function createMemoryDashboard({baseURL,authorized,secret,onMutation=()=>{},fetchImpl=fetch,now=Date.now}){
 const base=new URL(baseURL);
 return async(req,res,url)=>{
  if(url.pathname!==MEMORY_DASHBOARD_PATH&&!url.pathname.startsWith(MEMORY_DASHBOARD_PATH+'/'))return false;
  const reply=(code,error)=>{res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify({error}));return true;};
  const key=String(secret()||''),bearer=authorized(req);
  if(!key||(!bearer&&!cookieValid(req.headers.cookie,key,now())))return reply(401,'unauthorized');
  const method=req.method||'GET',readOnly=['GET','HEAD'].includes(method);
  if(!readOnly&&!bearer){
   // Validate the browser origin before translating it for the private upstream.
   try{const origin=new URL(req.headers.origin||'');if(!['https:','http:'].includes(origin.protocol)||origin.host!==url.host)return reply(403,'invalid_origin');}
   catch{return reply(403,'invalid_origin');}
  }
  const path=url.pathname.slice(MEMORY_DASHBOARD_PATH.length)||'/';
  let decoded;try{decoded=decodeURIComponent(path);}catch{return reply(400,'invalid_path');}
  if(decoded.includes('\\')||decoded.includes('\0')||decoded.split('/').includes('..')||!/^\/(?:$|dashboard\/?$|(?:api|auth|static|onboarding)(?:\/|$))/.test(decoded))return reply(404,'not_found');
  const upstream=new URL(base.href);upstream.pathname=path==='/'?'/dashboard':path;upstream.search=url.search;
  const headers={};
  for(const name of ['content-type','accept','range','if-range'])if(req.headers[name])headers[name]=req.headers[name];
  const sessionCookies=cookies(req.headers.cookie).filter(x=>/^ombre_[a-z0-9_]+=/.test(x));
  if(sessionCookies.length)headers.cookie=sessionCookies.join('; ');
  if(req.headers.origin)headers.origin=base.origin;
  let body;
  if(!readOnly){
   const parts=[];let bytes=0;
   for await(const part of req){bytes+=part.length;if(bytes>50*1024*1024)return reply(413,'memory_upload_too_large');parts.push(part);}
   body=Buffer.concat(parts);
  }
  try{
   const response=await fetchImpl(upstream,{method,headers,body,redirect:'manual',signal:AbortSignal.timeout(60000)});
   const output={'cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','content-security-policy':"frame-ancestors 'none'"};
   for(const name of ['content-type','content-disposition','content-range','accept-ranges'])if(response.headers.get(name))output[name]=response.headers.get(name);
   const setCookies=response.headers.getSetCookie?.()||[];
   output['set-cookie']=setCookies.filter(x=>/^ombre_[a-z0-9_]+=/.test(x)).map(value=>value.replace(/;\s*(?:path|domain|samesite|secure|httponly)(?:=[^;]*)?/gi,'')+`; Path=${MEMORY_DASHBOARD_PATH}/; HttpOnly; Secure; SameSite=Strict`);
   if(bearer){const payload=String(now()+ttl)+'.'+randomBytes(18).toString('base64url');output['set-cookie'].push(`${cookieName}=${payload}.${sign(key,payload)}; Path=${MEMORY_DASHBOARD_PATH}/; Max-Age=1800; HttpOnly; Secure; SameSite=Strict`);}
   if(!output['set-cookie'].length)delete output['set-cookie'];
   const location=response.headers.get('location');
   if(location){const target=new URL(location,upstream);if(target.origin!==base.origin)return reply(502,'unexpected_memory_redirect');output.location=MEMORY_DASHBOARD_PATH+target.pathname+target.search+target.hash;}
   if(response.ok&&!readOnly&&path.startsWith('/api/'))await onMutation();
   if(output['content-type']?.includes('text/html')){
    const html=rewriteHTML(await response.text());res.writeHead(response.status,output);res.end(html);
   }else{
    res.writeHead(response.status,output);
    if(response.body&&method!=='HEAD')await pipeline(Readable.fromWeb(response.body),res);else res.end();
   }
   return true;
  }catch{
   if(res.headersSent){res.destroy();return true;}
   return reply(502,'memory_dashboard_unavailable');
  }
 };
}
