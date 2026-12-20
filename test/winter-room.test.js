import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createContext, runInContext } from 'node:vm';
import { createWinterRoom, createWinterRoomPage, validateWinterRoomPlan } from '../src/winter-room.js';
import { createCompanionPages } from '../src/companion-pages.js';
const plan=()=>({title:'言言的小屋 🐈',mascot:'gemini',background:'aurora.webp',start:'2026-12-19',bgm:{title:'窗边的小铃',bpm:94,beats:3,voice:'bell',rhythm:'waltz',chords:['G2 B3 D4 G4','D3 A3 C4 F#4'],melody:['B4 D5 G5 - . B4','A4 - F#4 A4 D5 -']},days:[{title:'第一天',text:'原话\n保留 Emoji 🎁',whisper:'不提前拆礼物。'},{title:'第二天',text:'到了这一天再打开。'}],items:[{asset:'cat',x:30,y:90,w:15,day:1,note:'猫咪'},{asset:'gifts',x:65,y:90,w:20,day:1,gift:{day:2,title:'礼物',text:'第一行\n第二行 🩷'}}]});
async function fixture(t){const dir=await mkdtemp(join(tmpdir(),'winter-room-'));t.after(()=>rm(dir,{recursive:true,force:true}));return join(dir,'private','plans.json');}
const response=()=>({headers:{},setHeader(k,v){this.headers[k]=v;},writeHead(status,h={}){this.status=status;Object.assign(this.headers,h);},end(body=''){this.body=Buffer.isBuffer(body)?body.toString():String(body);}});
async function request(handler,path,{method='GET',cookie,authorization,origin}={}){const req=Readable.from([]);Object.assign(req,{method,headers:{cookie,authorization,origin}});const res=response();await handler(req,res,new URL(path,'https://lumi.test'));return res;}

test('private plans preserve exact text, persist, isolate chats and deduplicate retries',async t=>{
 const file=await fixture(t),store=createWinterRoom(file),p=plan();
 const catalog=await store.execute('default',{action:'catalog'});
 assert.equal(catalog.backgrounds.length,8);assert.ok(Object.keys(catalog.assets).length>=66);assert.match(catalog.guide,/原创/);
 assert.equal((await store.read('default')).revision,0);
 const args={action:'save',operation_id:'op-winter-0001',expected_revision:0,plan:p};
 assert.equal((await store.execute('default',args)).revision,1);
 assert.equal((await store.execute('default',args)).deduplicated,true);
 assert.deepEqual((await createWinterRoom(file).read('default')).plan,p);
 assert.equal((await store.read('another')).revision,0);
 await assert.rejects(store.execute('default',{...args,plan:{...p,title:'different'}}),/operation_conflict/);
 await assert.rejects(store.execute('default',{...args,operation_id:'new-operation-002'}),/revision_conflict/);
 const updates=await Promise.allSettled([1,2].map(i=>store.execute('default',{...args,expected_revision:1,operation_id:'concurrent-000'+i})));
 assert.equal(updates.filter(x=>x.status==='fulfilled').length,1);
 assert.equal((await stat(file)).mode&0o777,0o600);
 await assert.rejects(createWinterRoom(file,{enabled:false}).read('default'),/disabled/);
});

test('plan validation rejects external assets, malformed dates and scores before changing state',async t=>{
 for (const alter of [p=>p.background='https://external.test/room.webp',p=>p.start='2026-02-31',p=>p.items[0].asset='../secret',p=>p.items[0].x=NaN,p=>p.items[1].gift.day=99,p=>p.bgm.melody=['bad','notes'],p=>p.bgm.bpm=999,p=>p.extra='<script>']) {
  const p=plan();alter(p);assert.throws(()=>validateWinterRoomPlan(p),/winter_room_/);
 }
 const file=await fixture(t),store=createWinterRoom(file);
 await assert.rejects(store.execute('default',{action:'save',operation_id:'bad-input-000',expected_revision:0,plan:{...plan(),background:'../private'}}));
 assert.equal((await store.read('default')).revision,0);
 const context=createContext({window:{}});
 runInContext(await readFile(new URL('../vendor/winter-room/synth.js',import.meta.url),'utf8'),context);
 context.score=plan().bgm;const audio=runInContext('compose(score, 1000)',context,{timeout:1000});
 assert.ok(audio.length>0 && audio.every(Number.isFinite) && audio.some(x=>Math.abs(x)>.01));
});

test('native companion entry protects original room, gifts, static assets and script boundaries',async t=>{
 const file=await fixture(t),store=createWinterRoom(file),p=plan();p.title='</script><script>throw "injected"</script>';
 await store.execute('default',{action:'save',operation_id:'safe-script-0001',expected_revision:0,plan:p});
 let clock=0;
 const handler=createCompanionPages({authorized:req=>req.headers.authorization==='Bearer app-test',env:{LUMI_PUBLIC_BASE_URL:'https://lumi.test'},localHandlers:{'winter-room':createWinterRoomPage(store)},now:()=>clock});
 const base='/v1/companions/winter-room/';
 for (const path of ['', 'plan.js','state.json','assets/cat.webp']) assert.equal((await request(handler,base+path)).status,401);
 const login=await request(handler,base+'session',{method:'POST',authorization:'Bearer app-test'});
 assert.equal(login.status,200);assert.ok(!login.body.includes('app-test'));
 const cookie=login.headers['set-cookie'].split(';')[0];
 const page=await request(handler,base,{cookie});assert.equal(page.status,200);assert.match(page.body,/music.js/);assert.match(page.body,/lumi-room.js/);
 const js=await request(handler,base+'plan.js',{cookie});assert.equal(js.status,200);assert.ok(!js.body.includes('</script>'));
 const ctx=createContext({window:{}});runInContext(js.body,ctx);assert.equal(ctx.window.roomPlan.title,p.title);
 const state=await request(handler,base+'state.json',{cookie});assert.deepEqual(JSON.parse(state.body).plan,p);
 assert.equal((await request(handler,base+'assets/cat.webp',{cookie})).status,200);
 assert.equal((await request(handler,base+'assets/..%2F..%2Fplans.json',{cookie})).status,404);
 assert.equal((await request(handler,base+'AGENTS.md',{cookie})).status,404);
 assert.equal((await request(handler,base+'state.json',{cookie,origin:'https://external.test'})).status,403);
 assert.equal((await request(handler,base+'state.json',{cookie,method:'POST'})).status,405);
 clock=7200001;assert.equal((await request(handler,base+'plan.js',{cookie})).status,401);
});
