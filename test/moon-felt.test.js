import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {createMoonFelt,moonFeltTools} from '../src/moon-felt.js';
import {createCompanionPages} from '../src/companion-pages.js';
async function fixture(t){
 const directory=await mkdtemp(join(tmpdir(),'lumi-felt-'));const store=createMoonFelt(directory);
 const pages=createCompanionPages({authorized:req=>req.headers.authorization==='Bearer test',env:{LUMI_PUBLIC_BASE_URL:'https://lumi.test'},localHandlers:{'moon-felt':store.page}});
 const server=createServer((req,res)=>{pages(req,res,new URL(req.url,'https://lumi.test')).catch(e=>{res.statusCode=500;res.end(e.message)});});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{await new Promise(r=>server.close(r));store.close();await rm(directory,{recursive:true,force:true});});
 const prefix='/v1/companions/moon-felt/';
 const login=await fetch(base+prefix+'session',{method:'POST',headers:{authorization:'Bearer test'}});const cookie=login.headers.get('set-cookie').split(';')[0];
 const post=async(path,body)=>{const response=await fetch(base+prefix+'api/'+path,{method:'POST',headers:{cookie,'content-type':'application/json',origin:'https://lumi.test'},body:JSON.stringify(body)});return response.json();};
 const tool=async(name,args={})=>{const result=await store.execute('default',name,args);if(result.isError)throw Error(result.error);return result;};
 return {store,post,tool,base,prefix,cookie,directory};
}
const state={template:'cat',progress:0,grid:Array(15).fill('....0000000....')};
test('private original page/assets/API: sessions, cookie boundaries and cross-origin protection',async t=>{
 const f=await fixture(t);
 assert.equal((await fetch(f.base+f.prefix)).status,401);
 const page=await fetch(f.base+f.prefix,{headers:{cookie:f.cookie}});assert.equal(page.status,200);const html=await page.text();assert.ok(html.includes('月亮戳戳铺'));assert.ok(html.includes('/v1/companions/moon-felt/'));assert.ok(html.includes('requestInteractiveRender'));
 assert.equal((await fetch(f.base+f.prefix+'Nunito_400Regular.ttf',{headers:{cookie:f.cookie}})).status,200);
 assert.equal((await fetch(f.base+f.prefix+'mcp',{method:'POST',headers:{cookie:f.cookie}})).status,404);
 assert.equal((await fetch(f.base+f.prefix+'api/create',{method:'POST',headers:{cookie:f.cookie,origin:'https://evil.test'}})).status,403);
 assert.equal((await fetch(f.base+f.prefix+'../winter-room/',{headers:{cookie:f.cookie}})).status,404);
 assert.deepEqual(moonFeltTools.map(t=>t.name),['look_at_felt','work_felt','say_in_room']);
 assert.equal((await f.tool('look_at_felt')).active,false);
 await assert.rejects(f.store.execute('another-chat','look_at_felt'),/owner_chat_only/);
});
test('opt-in native event, one write, real receipt and bounded three-round relay',async t=>{
 const {store,post,tool}=await fixture(t);const auth=await post('create',{state});
 await post('sync',{...auth,state,wake:false,reply:'测试留言',messageId:'a'});assert.equal(store.claim(),null);
 const sync={...auth,state,wake:true,reply:'帮我铺左耳',messageId:'b'};
 assert.equal((await post('sync',sync)).delivered,true);
 await post('sync',sync);
 for(let i=0;i<3;i++){
  const job=store.claim();assert.ok(job);assert.equal(store.claim(),null);
  const look=await tool('look_at_felt');assert.equal(look.turnId,job.turn_id);
  const queued=await tool('work_felt',{revision:look.revision,steps:[{cell:'H8',type:i?'poke':'wool',color:'#ffbbee'}]});
  assert.equal(queued.count,1);
  await assert.rejects(tool('say_in_room',{revision:(await tool('look_at_felt')).revision,text:'再次写入'}),/one_write/);
  await store.finish(job);assert.equal(store.jobStatus(job.turn_id),'done');
  const pending=(await post('sync',sync)).pending;assert.equal(pending.id,queued.queued);
  await post('sync',{...sync,receipt:{id:pending.id,applied:1}});
 }
 assert.equal(store.claim(),null);
});
test('paused/replaced invitations are stale; failures do not replay model jobs',async t=>{
 const {store,post,tool}=await fixture(t);let auth=await post('create',{state});
 await post('sync',{...auth,state,wake:true,reply:'旧邀请',messageId:'old'});
 auth=await post('create',{state});assert.equal(store.claim(),null);
 const sync={...auth,state,wake:true,reply:'新邀请',messageId:'new'};
 await post('sync',sync);await post('sync',{...sync,paused:true});assert.equal(store.claim(),null);
 await post('sync',{...sync,paused:false,messageId:'retry'});const job=store.claim();assert.ok(job);
 await store.finish(job,{error:'synthetic_failure'});assert.equal(store.claim(),null);assert.equal(store.jobStatus(job.turn_id),'failed');
 const after=await post('sync',{...sync,paused:false,messageId:'retry'});assert.match(after.note,/连接失败/);
 assert.equal((await tool('look_at_felt')).turnId,null);
});
test('restart interrupts an uncertain run without repeating it; queued state persists',async t=>{
 const {store,post,directory}=await fixture(t);const auth=await post('create',{state});
 await post('sync',{...auth,state,wake:true,reply:'重启测试',messageId:'restart'});
 const job=store.claim();assert.ok(job);store.close();
 const restarted=createMoonFelt(directory);t.after(()=>restarted.close());
 assert.equal(restarted.jobStatus(job.turn_id),'interrupted');assert.equal(restarted.claim(),null);assert.equal(restarted.readRoom().turnId,null);
});
