import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createVisualMemoryRoutes} from '../src/visual-memory-routes.js';

test('private photo settings/media require auth, never fall through API media proxy, and album conflicts retain409',async t=>{
 let repairs=0;
 const route=createVisualMemoryRoutes({repairCached:async ids=>{repairs++;return {repaired:ids,paidRequestsAllowed:false};},settings:async()=>({enabled:false,hasAPIKey:true}),saveAlbum:async()=>{throw Error('RevisionConflict');},media:async()=>({data:Buffer.from('fixture').toString('base64'),mime:'image/png'})},{authorized:req=>req.headers.authorization==='Bearer fixture',send:(res,status,data)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(data));},sendBinary:(res,status,data,mime)=>{res.writeHead(status,{'content-type':mime});res.end(data);},readJSON:async req=>{let s='';for await(const chunk of req)s+=chunk;return JSON.parse(s);}});
 const server=createServer(async(req,res)=>{if(!await route(req,res,new URL(req.url,'http://local')))res.end('other-route');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const root='http://127.0.0.1:'+server.address().port;
 assert.equal((await fetch(root+'/v1/visual-memory/settings')).status,401);
 const headers={authorization:'Bearer fixture'};
 const data=await(await fetch(root+'/v1/visual-memory/settings',{headers})).json();assert.equal(data.hasAPIKey,true);assert.equal(data.apiKey,undefined);
 const conflict=await fetch(root+'/v1/visual-memory/album',{method:'PUT',headers,body:'{}'});assert.equal(conflict.status,409);
 const refused=await fetch(root+'/v1/visual-memory/repair-cached',{method:'POST',headers,body:JSON.stringify({messageIDs:['m']})});
 assert.equal(refused.status,400);assert.equal(repairs,0);
 const repair=await fetch(root+'/v1/visual-memory/repair-cached',{method:'POST',headers,body:JSON.stringify({messageIDs:['m'],allowPaid:false})});
 assert.equal(repair.status,200);assert.equal(repairs,1);assert.equal((await repair.json()).paidRequestsAllowed,false);
 const photo=await fetch(root+'/v1/visual-memory/media/fixture',{headers});assert.equal(photo.headers.get('content-type'),'image/png');assert.equal(await photo.text(),'fixture');
});
