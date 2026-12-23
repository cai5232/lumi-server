// Single owner, one destination at a time. Only the random turn ID leaves the site.
const name='felt.turn.ready'
const schema=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const event={name,description:'仅在玩家开启共戳唤醒后，收到新留言或上一轮落针完成时通知。先用 look_at_felt 核对 turnId，已暂停、过期、已排队或编号不符时跳过。每次最多回复或落针一批。',delivery:['webhook'],inputSchema:schema({}),payloadSchema:schema({turnId:{type:'string'},reason:{type:'string',enum:['message','receipt']}})}
const bytes=s=>new TextEncoder().encode(s)
const b64=a=>btoa(String.fromCharCode(...new Uint8Array(a)))
function key(s){
 if(typeof s!=='string'||!/^whsec_[A-Za-z0-9+/]{32,86}={0,2}$/.test(s))throw Error()
 const raw=Uint8Array.from(atob(s.slice(6)),c=>c.charCodeAt(0))
 if(raw.length<24||raw.length>64)throw Error()
 return raw
}
function endpoint(s){
 const u=new URL(s)
 if(u.protocol!=='https:'||!['connectors.api.openai.com'].includes(u.hostname)||u.port||u.username||u.password||u.hash||u.pathname==='/')throw Error()
 return u.href
}
export async function subscription(db){
 if(typeof db.lumiNotify==='function')return {lumiNotify:db.lumiNotify};
 const row=await db.prepare('SELECT payload FROM workbench WHERE id=2').first()
 if(row){const s=JSON.parse(row.payload);if(s.until>Date.now())return s}
}
async function post(s,data,mark=()=>{}){
 mark('signature')
 const body=JSON.stringify(data),id=data.eventId||crypto.randomUUID(),ts=String(Math.floor(Date.now()/1000))
 const k=await crypto.subtle.importKey('raw',key(s.secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])
 const sign=async text=>b64(await crypto.subtle.sign('HMAC',k,bytes(text)))
 const headers={'Content-Type':'application/json','webhook-id':id,'webhook-timestamp':ts,'webhook-signature':'v1,'+await sign(id+'.'+ts+'.'+body),'X-MCP-Subscription-Id':s.id}
 mark('fetch')
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),4200)
 let res
 try{res=await fetch(endpoint(s.url),{method:'POST',headers,body,redirect:'manual',signal:ctrl.signal})}
 catch(e){throw Error(ctrl.signal.aborted?'timeout':/blocked|disallow|forbidden|not allowed/i.test(e.message)?'blocked':'transport')}
 finally{clearTimeout(timer)}
 if(!res.ok)throw Error('HTTP_'+res.status)
 if(data.challenge){
  mark('parse'); const reply=await res.json();mark('compare')
  if(typeof reply.challenge!=='string'||!await crypto.subtle.verify('HMAC',k,await crypto.subtle.sign('HMAC',k,bytes(data.challenge)),bytes(reply.challenge)))throw Error()
 }
}
export async function notify(s,turnId,reason){
 if(s?.lumiNotify)return s.lumiNotify(turnId,reason);
 try{await post(s,{eventId:'evt_'+turnId,name,timestamp:new Date().toISOString(),data:{turnId,reason},cursor:null});return true}catch{return false}
}
export async function events(db,method,p){
 if(method!=='events/subscribe')return processEvent(db,method,p)
 let host='unknown',stage='start'
 try{host=new URL(p?.delivery?.url).hostname.slice(0,120)}catch{}
 try{
  const result=await processEvent(db,method,p,s=>{stage=s})
  stage='verified'
  return result
 }finally{
  try{await db.prepare("INSERT OR REPLACE INTO workbench(id,nonce,payload) VALUES(3,?,?)").bind('status',JSON.stringify({host,stage,at:Date.now()})).run()}catch{}
 }
}
async function processEvent(db,method,p,mark=()=>{}){
 if(method==='events/list')return {events:[event]}
 if(!['events/subscribe','events/unsubscribe'].includes(method))throw Error()
 if(p?.name!==name||p.delivery?.mode!=='webhook'||Object.keys(p.arguments??{}).length)throw Error()
 mark('destination');const url=endpoint(p.delivery.url)
 const id='sub_'+b64(await crypto.subtle.digest('SHA-256',bytes(JSON.stringify(['private-owner',url,name,{}])))).replaceAll('/','_').replaceAll('+','-').replaceAll('=','')
 if(method==='events/unsubscribe'){
  await db.prepare('DELETE FROM workbench WHERE id=2 AND nonce=?').bind(id).run()
  return {}
 }
 const secret=p.delivery.secret
 mark('secret');key(secret)
 mark('storage');const old=await subscription(db),now=Date.now()
 if(old&&old.id!==id)throw Error('occupied')
 const cached=old?.secret===secret&&now-old.verified<300000
 const s={id,url,secret,verified:cached?old.verified:now,until:now+86400000}
 if(!cached){
  mark('verify');try{await post(s,{type:'verification',challenge:crypto.randomUUID()},mark)}
  catch(e){if(/^(HTTP_\d{3}|timeout|blocked|transport)$/.test(e.message))mark(e.message);throw Error('challenge_failed')}
 }
 mark('save');const q=await db.prepare("INSERT INTO workbench(id,nonce,payload) VALUES(2,?,?) ON CONFLICT(id) DO UPDATE SET nonce=excluded.nonce,payload=excluded.payload WHERE nonce=excluded.nonce OR json_extract(payload,'$.until')<=?").bind(id,JSON.stringify(s),now).run()
 if(!q.meta.changes)throw Error('occupied')
 return {id,refreshBefore:new Date(s.until).toISOString(),cursor:null,truncated:false}
}
