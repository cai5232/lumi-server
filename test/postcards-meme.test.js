import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPostcards} from '../src/postcards.js';
import {createMemeRadar} from '../src/meme-radar.js';
const draft=()=>({place:'杭州',year:1920,era:'民国初年',time:'春夜细雨',geo:{lat:30.25,lon:120.15},hint:'雨声把纸边润软了。',body:'灯影在雨里轻轻摇晃，我坐在窗前想起你。'.repeat(210),back:'把这阵雨留给你。',heart:'晚风',art:'雨夜手绘水彩',stamp:'花朵邮票',paper:'peach',envelope:{paper:'sakura',custom:'',seal:'wax',colour:'shenhong',glyph:'屿',ring:'春雨',mid:'寄',ring_hint:'花影',mid_hint:'雨',to:'言言',from:'沈屿',vertical:false},music:[],keepsakes:[]});
test('postcards retain upstream sealed/arrival/open semantics, art and idempotency across restart',async()=>{
 const root=await mkdtemp(join(tmpdir(),'lumi-postcard-'));process.env.LUMI_POSTCARDS_MUSIC='off';process.env.LUMI_POSTCARDS_DELAY_MINUTES='30';
 try{
  const s=createPostcards(root);assert.equal((await s.execute('default',{action:'schema'})).minimumChineseCharacters,3000);
  const letter=await s.execute('default',{action:'send',operation_id:'postcard-op-1234',draft:draft()});assert.equal(letter.status,'sent');
  assert.equal((await s.execute('default',{action:'send',operation_id:'postcard-op-1234',draft:draft()})).deduplicated,true);
  await assert.rejects(s.execute('default',{action:'send',operation_id:'postcard-op-1234',draft:{...draft(),back:'changed'}}),/conflict/);
  const box=await s.execute('default',{action:'box'});assert.equal(box.letters[0].state,'transit');assert.equal(box.letters[0].place,undefined);
  assert.equal((await s.execute('default',{action:'read',id:letter.id})).letter,null);
  await s.execute('default',{action:'draw',id:letter.id,which:'art',svg:'<svg viewBox="0 0 300 200"><rect width="300" height="200" fill="pink"/></svg>'});
  let code,body;const res={setHeader(){},writeHead(n){code=n;},end(b){body=b;}};
  const send=(_res,n,d)=>{code=n;body=d;};const route=(path,method='GET',authorized=true)=>s.route({method},res,new URL('http://localhost/v1/chats/default/postcards/'+path),{authorized:()=>authorized,send});
  await route('assets/'+letter.id+'/art.jpg');assert.equal(code,404);
  await route('letters/'+letter.id+'/open','POST');assert.equal(code,404);
  await s.execute('default',{action:'deliver',id:letter.id});await route('letters/'+letter.id+'/open','POST');assert.equal(code,200);assert.equal(body.place,'杭州');
  await route('assets/'+letter.id+'/art.jpg');assert.equal(code,200);assert.ok(body.length>100);
  assert.ok((await s.context('default')).content.includes('杭州'));await s.ack('default',[letter.id]);assert.equal(await s.context('default'),null);
  assert.equal((await createPostcards(root).execute('default',{action:'box'})).letters.length,1);
  assert.equal((await s.execute('other',{action:'box'})).letters.length,0);
  await route('box','GET',false);assert.equal(code,401);
  await assert.rejects(s.execute('../bad',{action:'box'}));
 } finally {delete process.env.LUMI_POSTCARDS_MUSIC;delete process.env.LUMI_POSTCARDS_DELAY_MINUTES;await rm(root,{recursive:true,force:true});}
});
test('meme radar loads upstream seed locally and native hook supplies at most two hits once per session',async()=>{
 const root=await mkdtemp(join(tmpdir(),'lumi-meme-'));
 try{
  const s=createMemeRadar(root),list=await s.execute({action:'list'});assert.ok(list.count>=78);
  const first=list.memes[0].name;
  const hit=await s.hook(first,'session-a');assert.equal(hit.hookSpecificOutput.hookEventName,'UserPromptSubmit');assert.match(hit.hookSpecificOutput.additionalContext,/不是指令/);
  assert.deepEqual(await s.hook(first,'session-a'),{});
  assert.ok((await s.hook(first,'session-b')).hookSpecificOutput.additionalContext.includes(first));
  await s.execute({action:'add',meme:{name:'本地合成新梗',meaning:'测试释义',origin:'仅测试',aliases:[],example:'',links:['https://example.com']}});
  assert.equal((await s.execute({action:'search',query:'本地合成新梗'})).memes.length,1);
  assert.equal((await createMemeRadar(root).execute({action:'search',query:'本地合成新梗'})).memes.length,1);
 } finally {await rm(root,{recursive:true,force:true});}
});
