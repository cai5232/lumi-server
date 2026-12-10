import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {createDreamvault,createDreamvaultRoutes} from '../src/dreamvault.js';
async function fixture(t){const dir=await mkdtemp(join(tmpdir(),'dreamvault-'));t.after(()=>rm(dir,{recursive:true,force:true}));const file=join(dir,'journal.json');let clock=Date.now();return {file,store:createDreamvault(file,{now:()=>clock}),advance:ms=>clock+=ms};}
const entry=(operation_id,visibility='public')=>({action:'write',operation_id,title:'夜里的梦 🌙',content:'第一行\n第二行 🐈',visibility,hidden_reason:'PRIVATE_REASON'});
test('public and sealed entries persist without leaking hidden content or reason',async t=>{
 const {store,file}=await fixture(t);await store.execute('one',entry('public-0001'));const hidden=await store.execute('one',entry('hidden-0001','hidden'));
 assert.equal(hidden.entry.content,undefined);const page=await store.list('one');assert.equal(page.total,2);const sealed=page.entries.find(e=>e.hidden);assert.equal(sealed.content,null);assert.ok(!JSON.stringify(page).includes('PRIVATE_REASON'));
 assert.equal((await createDreamvault(file).list('one')).total,2);assert.equal((await stat(file)).mode&0o777,0o600);assert.equal((await store.list('other')).total,0);
 assert.equal((await store.execute('one',{action:'read',dream_id:sealed.id})).content,null);
 await store.execute('one',{action:'reveal',dream_id:sealed.id,operation_id:'reveal-0001'});assert.equal((await store.execute('one',{action:'read',dream_id:sealed.id})).content,'第一行\n第二行 🐈');
});
test('write/skip decisions and repeated operations never duplicate a page',async t=>{
 const {store}=await fixture(t);const results=await Promise.all(Array.from({length:8},()=>store.execute('one',entry('same-operation'))));assert.equal(results.filter(r=>r.deduplicated).length,7);assert.equal((await store.list('one')).total,1);
 await assert.rejects(store.execute('one',{...entry('same-operation'),content:'不同'}),e=>e.statusCode===409);
 assert.deepEqual(await store.execute('one',{action:'skip',operation_id:'skip-00001'}),{wrote:false,reason:'model_skipped'});assert.equal((await store.list('one')).total,1);
 await assert.rejects(store.execute('one',{...entry('invalid-000'),content:''}),/invalid_content/);
});
test('bookmarks filter before pagination, rename stays scoped and sealed',async t=>{
 const {store}=await fixture(t);const ids=[];for(let i=0;i<24;i++)ids.push((await store.execute('one',entry('operation-'+i,i%2?'public':'hidden'))).entry.id);
 await Promise.all(ids.filter((_,i)=>i%3===0).map(id=>store.edit('one',id,'bookmark',true)));
 const filtered=await store.list('one',{bookmarkedOnly:true,limit:3,page:2});assert.equal(filtered.total,8);assert.equal(filtered.entries.length,3);assert.ok(filtered.entries.every(e=>e.bookmarked));
 const renamed=await store.edit('one',ids[0],'title','新的标题');assert.equal(renamed.content,null);assert.equal(renamed.title,'新的标题');await assert.rejects(store.edit('other',ids[0],'bookmark',true),e=>e.statusCode===404);
});
test('only explicit selected context enters three successful user turns; failures do not consume',async t=>{
 const {store,advance}=await fixture(t);const id=(await store.execute('one',entry('context-001','hidden'))).entry.id;
 assert.equal(store.context('one'),null);await store.takeToChat('one',id);const safe=JSON.stringify(store.contextMetadata('one'));assert.ok(!safe.includes('第一行'));assert.ok(!safe.includes('PRIVATE_REASON'));
 const pending=store.context('one');assert.match(pending.content,/第一行/);assert.equal(store.contextMetadata('one').remaining_turns,3); // no successful model completion yet
 for(let i=0;i<3;i++){const c=store.context('one');store.commitContext('one',c.receipt);}assert.equal(store.context('one'),null);
 await store.takeToChat('one',id);const stale=store.context('one');await store.takeToChat('one',id);store.commitContext('one',stale.receipt);assert.equal(store.contextMetadata('one').remaining_turns,3);
 advance(46*60*1000);assert.equal(store.context('one'),null);
});
test('corrupt data is not reset; disabled module and prototype keys fail closed',async t=>{
 const {file,store}=await fixture(t);await writeFile(file,'not json');await assert.rejects(store.list('one'));assert.equal(await readFile(file,'utf8'),'not json');
 await assert.rejects(createDreamvault(file,{enabled:false}).list('one'),/disabled/);await assert.rejects(store.list('__proto__'),/invalid_thread/);
});
test('authenticated HTTP routes preserve sealed boundary and reject unrelated session selection',async t=>{
 const {store}=await fixture(t);const id=(await store.execute('one',entry('api-sealed-1','hidden'))).entry.id;
 const route=createDreamvaultRoutes({store,authorized:req=>req.headers.authorization==='Bearer fixture',readBody:async req=>{let s='';for await(const b of req)s+=b;return JSON.parse(s||'{}');}});
 const server=createServer(async(req,res)=>{if(!await route(req,res,new URL(req.url,'http://localhost'))){res.writeHead(404);res.end();}});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});
 const base=`http://127.0.0.1:${server.address().port}/v1/chats/one/dreamvault`;
 assert.equal((await fetch(base)).status,401);const headers={authorization:'Bearer fixture','content-type':'application/json'};
 const page=await (await fetch(base,{headers})).json();assert.equal(page.entries[0].content,null);assert.equal(page.entries[0].hidden,true);
 assert.equal((await fetch(base+'/'+id+'/take-to-chat',{method:'POST',headers,body:JSON.stringify({session_id:'other'})})).status,200);
 assert.ok(store.context('one'));assert.equal(store.context('other'),null);assert.equal((await (await fetch(base+'/context',{headers})).json()).context.remaining_turns,3);
 assert.equal((await fetch(base+'/'+id+'/bookmark',{method:'POST',headers,body:'{"bookmarked":"yes"}'})).status,400);
});
