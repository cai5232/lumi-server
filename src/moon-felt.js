// Private Lumi host for MoonlitVee/moon-felt-studio. Original game stays intact.
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,chmodSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {join,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {handle} from '../vendor/moon-felt-studio/worker/felt.js';
const assets=fileURLToPath(new URL('../vendor/moon-felt-studio/public/',import.meta.url));
const sql=await readFile(new URL('../vendor/moon-felt-studio/drizzle/0000_nifty_skrulls.sql',import.meta.url),'utf8');
const fail=(message,statusCode=400)=>Object.assign(new Error(message),{statusCode});
function d1(connection){return {prepare(query){const stmt=connection.prepare(query);const bind=(...args)=>({first:()=>stmt.get(...args),run:()=>({meta:{changes:Number(stmt.run(...args).changes)}})});return {...bind(),bind};}};}
const schemaDB=new DatabaseSync(':memory:');schemaDB.exec(sql);
const definitions=await (await handle(new Request('https://felt.invalid/mcp',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:1,method:'tools/list'})}),d1(schemaDB))).json();schemaDB.close();
export const moonFeltTools=definitions.result.tools;
export const moonFeltToolNames=moonFeltTools.map(t=>t.name);
export function createMoonFelt(directory,{enabled=process.env.LUMI_MOON_FELT_ENABLED!=='false',onReady=()=>{}}={}){
 mkdirSync(directory,{recursive:true,mode:0o700});const path=join(directory,'workbench.sqlite');
 const connection=new DatabaseSync(path);chmodSync(path,0o600);connection.exec(sql.replace('CREATE TABLE','CREATE TABLE IF NOT EXISTS'));
 connection.exec(`CREATE TABLE IF NOT EXISTS lumi_felt_jobs(turn_id TEXT PRIMARY KEY,room_id TEXT NOT NULL,status TEXT NOT NULL,expires INTEGER NOT NULL,error TEXT); UPDATE lumi_felt_jobs SET status='interrupted',error='server_restarted' WHERE status='running';`);
 const db=d1(connection);let currentTurn=null,closed=false;
 const room=()=>{const row=connection.prepare('SELECT payload FROM workbench WHERE id=1').get();return row?JSON.parse(row.payload):null;};
 const interrupted=room();
 if(interrupted?.turnId&&connection.prepare('SELECT status FROM lumi_felt_jobs WHERE turn_id=?').get(interrupted.turnId)?.status==='interrupted'){
  interrupted.turnId=null;interrupted.left=0;interrupted.note='连接中断，请重新留言。';interrupted.noteId=randomUUID();interrupted.revision=randomUUID();
  connection.prepare('UPDATE workbench SET nonce=?,payload=? WHERE id=1').run(randomUUID(),JSON.stringify(interrupted));
 }
 db.lumiNotify=async(turnId)=>{
  const r=room();if(!enabled||!r||r.turnId!==turnId||r.paused||r.pending||r.expires<=Date.now())return false;
  connection.prepare("INSERT OR IGNORE INTO lumi_felt_jobs VALUES(?,?,'queued',?,NULL)").run(turnId,r.room,Math.min(r.expires,Date.now()+180000));
  setImmediate(()=>onReady());return true;
 };
 async function rpc(name,args={}){
  const res=await handle(new Request('https://felt.invalid/mcp',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:1,method:'tools/call',params:{name,arguments:args}})}),db);
  const data=await res.json();return data.result;
 }
 async function execute(thread,name,args={}){
  if(!enabled)throw fail('moon_felt_disabled',503);
  if(thread!=='default')throw fail('moon_felt_owner_chat_only',403);
  if(!moonFeltToolNames.includes(name))throw fail('unknown_felt_tool');
  const r=room();
  if(currentTurn&&name!=='look_at_felt'){
   if(currentTurn.wrote)throw fail('felt_one_write_per_turn',409);
   if(!r||r.turnId!==currentTurn.turn_id||r.paused||r.pending||r.expires<=Date.now())throw fail('felt_turn_stale',409);
  }
  const result=await rpc(name,args);
  if(currentTurn&&name!=='look_at_felt'&&!result?.isError)currentTurn.wrote=true;
  if(result?.isError)return {isError:true,error:result.content?.map(p=>p.text||'').join('\n')||'felt_tool_error'};
  return JSON.parse(result.content[0].text);
 }
 function claim(){
  if(!enabled||currentTurn)return null;
  const r=room();const jobs=connection.prepare("SELECT * FROM lumi_felt_jobs WHERE status='queued' ORDER BY rowid").all();
  for(const job of jobs){
   if(!r||r.room!==job.room_id||r.turnId!==job.turn_id||r.paused||r.pending||r.expires<=Date.now()||job.expires<=Date.now()){
    connection.prepare("UPDATE lumi_felt_jobs SET status='stale' WHERE turn_id=?").run(job.turn_id);continue;
   }
   if(connection.prepare("UPDATE lumi_felt_jobs SET status='running' WHERE turn_id=? AND status='queued'").run(job.turn_id).changes){currentTurn={...job,wrote:false};return {...job};}
  }return null;
 }
 async function finish(job,{text='',error=null}={}){
  if(!currentTurn||currentTurn.turn_id!==job.turn_id)return;
  try{
   const r=room();
   if(!currentTurn.wrote&&r?.turnId===job.turn_id&&!r.paused&&!r.pending&&r.expires>Date.now()){
    if(error){r.turnId=null;r.left=0;r.note='本轮连接失败，请重新留言。';r.noteId=randomUUID();r.revision=randomUUID();connection.prepare('UPDATE workbench SET nonce=?,payload=? WHERE id=1').run(randomUUID(),JSON.stringify(r));}
    else if(text.trim())await execute('default','say_in_room',{revision:r.revision,text:text.trim().slice(0,80)});
    else {r.turnId=null;r.left=0;r.revision=randomUUID();connection.prepare('UPDATE workbench SET nonce=?,payload=? WHERE id=1').run(randomUUID(),JSON.stringify(r));}
   }
   connection.prepare('UPDATE lumi_felt_jobs SET status=?,error=? WHERE turn_id=?').run(error?'failed':'done',error?String(error).slice(0,240):null,job.turn_id);
  }finally{currentTurn=null;}
 }
 async function page(req,res,url,{relative}){
  const respond=(status,body,headers={})=>{res.writeHead(status,{'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer',...headers});res.end(body);};
  if(!enabled)return respond(503,'disabled');
  if(relative.startsWith('api/')){
   if(!['api/create','api/sync','api/close'].includes(relative))return respond(404,'not found');
   const chunks=[];let bytes=0;for await(const c of req){bytes+=c.length;if(bytes>24000)return respond(413,'too large');chunks.push(c);}
   const result=await handle(new Request('https://felt.invalid/'+relative,{method:req.method,headers:{'content-type':req.headers['content-type']||''},...(req.method==='GET'||req.method==='HEAD'?{}:{body:Buffer.concat(chunks)})}),db);
   return respond(result.status,await result.text(),{'content-type':'application/json; charset=utf-8'});
  }
  if(!['GET','HEAD'].includes(req.method))return respond(405,'method not allowed');
  const file=relative===''?'studio.html':relative;
  if(!['studio.html','favicon.svg','Nunito_400Regular.ttf','Nunito_700Bold.ttf','Nunito-OFL.txt','FONT-OFL.txt','LICENSE'].includes(file))return respond(404,'not found');
  const raw=await readFile(['FONT-OFL.txt','LICENSE'].includes(file)?join(assets,'..',file):join(assets,file));
  if(file==='studio.html'){
   // Only same-origin game API calls are rewritten. No credentials enter HTML.
   const prefix='/v1/companions/moon-felt/';
   const bridge=`<script>(()=>{const p=${JSON.stringify(prefix)},f=window.fetch.bind(window);window.fetch=(input,init)=>{if(typeof input==='string'&&input.startsWith('/api/'))input=p+input.slice(1);return f(input,init)};})();</script>`;
   return respond(200,req.method==='HEAD'?'':raw.toString().replace(/<head([^>]*)>/i,'<head$1>'+bridge),{'content-type':'text/html; charset=utf-8'});
  }
  return respond(200,req.method==='HEAD'?'':raw,{'content-type':({'.ttf':'font/ttf','.svg':'image/svg+xml','.txt':'text/plain; charset=utf-8'})[extname(file)]||'text/plain; charset=utf-8'});
 }
 return {enabled,execute,claim,finish,page,close:()=>{if(!closed){connection.close();closed=true;}},readRoom:room,hasPending:()=>Boolean(connection.prepare("SELECT 1 FROM lumi_felt_jobs WHERE status='queued' LIMIT 1").get()),jobStatus:id=>connection.prepare('SELECT status FROM lumi_felt_jobs WHERE turn_id=?').get(id)?.status};
}
