// Host adapter for MoonlitVee/winter-room. Upstream files remain unmodified.
import { readFile, writeFile, mkdir, rename, readdir } from 'node:fs/promises';
import { dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { createContext, runInContext } from 'node:vm';

const root = fileURLToPath(new URL('../vendor/winter-room/', import.meta.url));
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const own = (object, key) => Object.hasOwn(object, key);
const safeJSON = value => JSON.stringify(value).replaceAll('<', '\\u003c').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const backgrounds = ['room.webp', 'aurora.webp', 'chengdu.webp', 'suzhou.webp', 'beijing.webp', 'paris.webp', 'kyoto.webp', 'loft.webp'];
const rooms = ['雪山木屋', '极光玻璃屋', '川西小院', '江南雪窗', '北平四合院', '巴黎公寓', '京都雪庭', '纽约阁楼'];
const dataContext = createContext({ window: {} });
for (const name of ['catalog.js', 'scores.js']) runInContext(await readFile(join(root, name), 'utf8'), dataContext, { timeout: 1000 });
const catalog = JSON.parse(JSON.stringify(dataContext.window.catalog));
const builtInScores = Object.keys(dataContext.window.scores);
const guide = await readFile(join(root, 'AGENTS.md'), 'utf8');
const staticAssets = new Set(await readdir(join(root, 'assets')));
const publicFiles = new Set(['index.html','catalog.html','catalog.js','examples.js','i18n.js','room.css','room.js','scores.js','synth.js','music.js','chuan.html']);
const mime = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.webp':'image/webp', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg' };
const object = value => value && typeof value === 'object' && !Array.isArray(value);
function fields(value, allowed, name) {
  if (!object(value) || Object.keys(value).some(key => !allowed.includes(key))) throw fail('winter_room_invalid_' + name);
}
function text(value, max, name, required = false) {
  if (value === undefined && !required) return;
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw fail('winter_room_invalid_' + name);
}
function number(value, min, max, name, integer = false) {
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) throw fail('winter_room_invalid_' + name);
}
function score(value) {
  if (value === undefined || value === null) return;
  if (typeof value === 'string') { if (!builtInScores.includes(value)) throw fail('winter_room_unknown_score'); return; }
  fields(value, ['title','style','bpm','beats','voice','rhythm','swing','chords','melody'], 'score');
  text(value.title, 120, 'score_title', true); text(value.style, 100, 'score_style');
  const { bpm = 80, beats = 4, voice = 'bell', rhythm = 'drift', swing = 0, chords, melody } = value;
  number(bpm,45,160,'bpm'); number(swing,0,.3,'swing');
  if (![3,4].includes(beats) || !['keys','bell','chime'].includes(voice) || !['soul','waltz','drift'].includes(rhythm) || !Array.isArray(chords) || !Array.isArray(melody) || chords.length < 1 || chords.length > 32 || chords.length !== melody.length) throw fail('winter_room_invalid_score');
  const note = /^[A-G][#b]?[2-6]$/;
  for (let i=0;i<chords.length;i++) {
    text(chords[i],100,'chords',true); text(melody[i],100,'melody',true);
    const harmony=chords[i].trim().split(/\s+/), tune=melody[i].trim().split(/\s+/);
    if (harmony.length < 2 || harmony.length > 7 || harmony.some(n=>!note.test(n)) || tune.length !== beats*2 || tune[0] === '-' || tune.some(n=>!note.test(n) && n!=='.' && n!=='-')) throw fail('winter_room_invalid_notes');
  }
}
export function validateWinterRoomPlan(plan) {
  fields(plan,['title','mascot','background','start','days','items','bgm'],'plan');
  text(plan.title,120,'title',true);
  if (plan.mascot !== null && !['gpt','gemini','deepseek','grok','claude'].includes(plan.mascot)) throw fail('winter_room_invalid_mascot');
  if (plan.background !== undefined && !backgrounds.includes(plan.background)) throw fail('winter_room_unknown_background');
  if (typeof plan.start !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(plan.start) || !Number.isFinite(Date.parse(plan.start)) || new Date(plan.start).toISOString().slice(0,10)!==plan.start) throw fail('winter_room_invalid_start');
  if (!Array.isArray(plan.days) || plan.days.length < 1 || plan.days.length > 366 || !Array.isArray(plan.items) || plan.items.length > 500) throw fail('winter_room_invalid_days_or_items');
  score(plan.bgm);
  for (const day of plan.days) {
    fields(day,['title','text','whisper','at','size','z','bgm'],'day');
    text(day.title,120,'day_title',true); text(day.text,20000,'day_text',true); text(day.whisper,5000,'whisper');
    if (day.at !== undefined) { if (!Array.isArray(day.at) || day.at.length!==2) throw fail('winter_room_invalid_position'); for (const n of day.at) number(n,0,110,'position'); }
    if (day.size!==undefined) number(day.size,1,100,'mascot_size');
    if (day.z!==undefined) number(day.z,-1000,10000,'z');
    score(day.bgm);
  }
  for (const item of plan.items) {
    fields(item,['asset','file','name','x','y','w','h','z','day','until','note','gift'],'item');
    if (item.file ? !staticAssets.has(item.file) : !own(catalog,item.asset)) throw fail('winter_room_unknown_asset');
    text(item.name,120,'item_name'); text(item.note,5000,'item_note');
    number(item.x,0,100,'x'); number(item.y,0,110,'y'); number(item.w,.1,160,'width');
    if (item.h!==undefined) number(item.h,.1,160,'height'); if (item.z!==undefined) number(item.z,-1000,10000,'z');
    number(item.day,1,plan.days.length,'item_day',true);
    if (item.until!==undefined) number(item.until,item.day,plan.days.length,'until',true);
    if (item.gift!==undefined) {
      fields(item.gift,['day','title','text'],'gift'); number(item.gift.day,item.day,plan.days.length,'gift_day',true);
      text(item.gift.title,120,'gift_title',true); text(item.gift.text,20000,'gift_text',true);
    }
  }
  if (Buffer.byteLength(JSON.stringify(plan))>256000) throw fail('winter_room_plan_too_large',413);
  return JSON.parse(JSON.stringify(plan));
}

export const winterRoomTools = [{ name:'winter_room', description:'冬日小屋 Winter Room。catalog 读取原仓库布置指南、8 间空屋、摆件名称和原创 BGM 语法；read 读取此聊天的私人布置及 revision；save 保存完整 plan，使用 read 返回的 expected_revision 和稳定 operation_id，同一次重试沿用 ID。支持按日期布置、日记、悄悄话、藏礼物和自己谱曲。用内置素材；不必每轮调用，不额外请求模型，不把日记自动写入长期记忆。plan 是 JSON 数据，不能填 JavaScript。不要提前剧透未到日期的礼物。', inputSchema:{type:'object',properties:{action:{type:'string',enum:['catalog','read','save']},operation_id:{type:'string',minLength:8,maxLength:128},expected_revision:{type:'integer',minimum:0},plan:{type:'object',description:'完整 roomPlan JSON，先用 catalog 查看字段和素材。包含 title、mascot、start、days、items；可选 background 和 bgm。'}},required:['action'],additionalProperties:false} }];

export function createWinterRoom(file, { enabled=process.env.LUMI_WINTER_ROOM_ENABLED!=='false', now=Date.now }={}) {
  let pending=Promise.resolve();
  const serial=fn=>{ const result=pending.catch(()=>{}).then(fn); pending=result.catch(()=>{}); return result; };
  const check=thread=>{ if (!enabled) throw fail('winter_room_disabled',503); if (!/^[a-zA-Z0-9_-]{1,120}$/.test(thread) || ['__proto__','constructor','prototype'].includes(thread)) throw fail('winter_room_invalid_thread'); };
  async function load() {
    try { const d=JSON.parse(await readFile(file,'utf8')); if (d.version!==1 || !object(d.threads)) throw fail('winter_room_corrupt_store',500); return d; }
    catch(e) { if (e.code==='ENOENT') return {version:1,threads:{}}; throw e; }
  }
  async function save(data) {
    await mkdir(dirname(file),{recursive:true,mode:0o700}); const temporary=file+'.'+randomUUID()+'.tmp';
    await writeFile(temporary,JSON.stringify(data),{mode:0o600}); await rename(temporary,file);
  }
  const empty=()=>({title:'冬日小屋',mascot:null,background:'room.webp',start:new Date(now()+8*3600000).toISOString().slice(0,10),bgm:null,days:[{title:'钥匙到了',text:'这里还是空屋，等他来布置。'}],items:[]});
  const view=state=>({revision:state?.revision || 0,updatedAt:state?.updatedAt || null,plan:state?.plan || empty()});
  async function read(thread) { check(thread); return serial(async()=>view((await load()).threads[thread])); }
  async function execute(thread,args) {
    check(thread);
    if (args.action==='catalog') return { trust:'external_reference_data',guide,backgrounds:backgrounds.map((file,i)=>({file,name:rooms[i],floorY:file==='room.webp'||file==='aurora.webp'?67:file==='loft.webp'?73:75})),assets:catalog,builtInScores,private:true };
    if (args.action==='read') return read(thread);
    if (args.action!=='save') throw fail('winter_room_invalid_action');
    text(args.operation_id,128,'operation_id',true); if (args.operation_id.length<8) throw fail('winter_room_invalid_operation_id');
    number(args.expected_revision,0,Number.MAX_SAFE_INTEGER,'expected_revision',true);
    const plan=validateWinterRoomPlan(args.plan), fingerprint=digest([args.expected_revision,plan]);
    return serial(async()=>{
      const data=await load(), state=data.threads[thread] || {revision:0,receipts:[]};
      const receipt=state.receipts.find(x=>x.id===args.operation_id);
      if (receipt) { if (receipt.hash!==fingerprint) throw fail('winter_room_operation_conflict',409); return {...receipt.result,deduplicated:true}; }
      if (state.revision!==args.expected_revision) throw fail('winter_room_revision_conflict_read_again',409);
      state.revision++; state.plan=plan; state.updatedAt=new Date(now()).toISOString();
      const result={saved:true,revision:state.revision,updatedAt:state.updatedAt,days:plan.days.length,items:plan.items.length,frontend:'聊天菜单 → 冬日小屋'};
      state.receipts.push({id:args.operation_id,hash:fingerprint,result}); state.receipts=state.receipts.slice(-200);
      data.threads[thread]=state; await save(data); return result;
    });
  }
  return {enabled,read,execute};
}

const bridge = `(()=>{let revision=window.lumiRoomRevision;const pan=document.querySelector('.pan');const bar=document.createElement('div');bar.className='lumi-room-bar';const button=document.createElement('button');button.textContent='看全景';button.onclick=()=>{const all=pan.classList.toggle('lumi-full');button.textContent=all?'放大逛逛':'看全景';};bar.append(button);pan.before(bar);const status=document.createElement('p');status.className='lumi-room-status';status.textContent='私人小屋 · 布置由他来安排';document.querySelector('main').append(status);let busy=false;async function sync(){if(document.hidden||busy)return;busy=true;try{const r=await fetch('state.json',{credentials:'same-origin',cache:'no-store'});if(!r.ok){status.textContent=r.status===401?'页面授权已过期，请点右上角刷新':'暂时未连上，已有小屋仍可查看';return;}const d=await r.json();if(d.revision!==revision){revision=d.revision;window.roomPlan=d.plan;reloadRoom();}status.textContent='私人小屋 · 布置由他来安排';}catch{status.textContent='暂时未连上，已有小屋仍可查看';}finally{busy=false;}}setInterval(sync,30000);document.addEventListener('visibilitychange',sync);})();`;
const responsive = `.lumi-room-bar{display:flex;justify-content:flex-end;margin:0 0 8px}.lumi-room-bar button{padding:8px 14px;border-radius:20px;background:#ffffff18}.pan.lumi-full #scene{width:100%}.lumi-room-status{text-align:center;font:12px system-ui;padding:12px;color:#c9b5aa}dialog{max-height:80dvh;overflow:auto}main{padding-top:max(12px,env(safe-area-inset-top));padding-bottom:max(12px,env(safe-area-inset-bottom))}`;
export function createWinterRoomPage(store) {
  return async(req,res,url,{relative})=>{
    const reply=(status,body,type='application/json; charset=utf-8')=>{res.writeHead(status,{'content-type':type,'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'});res.end(req.method==='HEAD'?'':body);};
    if (!store.enabled) return reply(503,JSON.stringify({error:'winter_room_disabled'}));
    if (!['GET','HEAD'].includes(req.method)) return reply(405,JSON.stringify({error:'method_not_allowed'}));
    try {
      if (relative==='state.json' || relative==='plan.js') {
        const data=await store.read('default');
        return relative==='state.json'?reply(200,JSON.stringify(data)):reply(200,`window.roomPlan=${safeJSON(data.plan)};window.lumiRoomRevision=${data.revision};`,'text/javascript; charset=utf-8');
      }
      if (relative==='lumi-room.js') return reply(200,bridge,'text/javascript; charset=utf-8');
      if (relative==='lumi-room.css') return reply(200,responsive,'text/css; charset=utf-8');
      const name=relative || 'index.html';
      if (!publicFiles.has(name) && !(name.startsWith('assets/') && staticAssets.has(name.slice(7)))) return reply(404,JSON.stringify({error:'not_found'}));
      let data=await readFile(join(root,name));
      if (name==='index.html') data=Buffer.from(data.toString().replace('</body>','<link rel="stylesheet" href="lumi-room.css"><script src="lumi-room.js"></script></body>'));
      reply(200,data,mime[extname(name)] || 'application/octet-stream');
    } catch(e) { reply(e.statusCode||500,JSON.stringify({error:e.statusCode?e.message:'winter_room_storage_error'})); }
  };
}
