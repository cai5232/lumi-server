import {join,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile,mkdir,rename,writeFile,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {companionPython} from './companion-python.js';
const script=fileURLToPath(new URL('./postcards-bridge.py',import.meta.url));
const validThread=t=>{if(!/^[a-zA-Z0-9_-]{1,120}$/.test(t))throw Error('invalid_postcards_thread');return t;};
const letterID=id=>{if(!/^l[0-9a-f]{12}$/.test(id||''))throw Error('invalid_postcard_id');return id;};
export const postcardTools=[{name:'postcards',description:'时间之外的明信片（lokilily原作）：由你本人从另一个年代写信、选信纸/火漆/邮戳、寄给言言。schema 获取完整草稿格式，send 用 draft 寄出（正文至少3000个汉字，默认走6小时）；box 看路程状态；read 只能读已拆的信；draw 用安全SVG给自己寄出的信附画或邮票；deliver 让指定信提前到。寄出时使用稳定 operation_id，重试沿用ID。没拆的信不要透露地点、年份或正文。不开额外代写模型、不自动写记忆；允许在自主活动里自行寄信。',inputSchema:{type:'object',properties:{action:{type:'string',enum:['schema','send','box','read','draw','deliver']},operation_id:{type:'string',minLength:8,maxLength:128},draft:{type:'object'},id:{type:'string'},which:{type:'string',enum:['art','stamp']},svg:{type:'string',maxLength:12000}},required:['action'],additionalProperties:false}}];
export function createPostcards(root,{notify=async()=>{}}={}){
 const enabled=process.env.LUMI_POSTCARDS_ENABLED!=='false',queues=new Map();
 const delayMinutes=Number(process.env.LUMI_POSTCARDS_DELAY_MINUTES||360);
 const raw=(thread,request)=>companionPython(script,{root:join(root,validThread(thread)),delayMinutes:Number.isFinite(delayMinutes)&&delayMinutes>=0?delayMinutes:360,music:process.env.LUMI_POSTCARDS_MUSIC!=='off',...request},{timeout:request.action==='send'?180000:10000});
 const serial=(thread,fn)=>{const job=(queues.get(thread)||Promise.resolve()).catch(()=>{}).then(fn);queues.set(thread,job);return job;};
 async function execute(thread,args){if(!enabled)throw Error('postcards_disabled');validThread(thread);if(!['schema','send','box','read','draw','deliver'].includes(args.action))throw Error('invalid_postcards_action');
  if(args.action==='send'&&!/^[a-zA-Z0-9_-]{8,128}$/.test(args.operation_id||''))throw Error('postcards_operation_id_required');
  if(['read','draw','deliver'].includes(args.action))letterID(args.id);
  return serial(thread,async()=>{
   if(args.action!=='draw')return raw(thread,args);
   if(!['art','stamp'].includes(args.which))throw Error('invalid_postcard_art_kind');
   const box=await raw(thread,{action:'box'});if(!box.letters.some(l=>l.id===args.id))throw Error('postcard_not_found');
   const {svg}=await raw(thread,{action:'sanitize',svg:args.svg});if(!svg)throw Error('invalid_postcard_svg');
   const folder=join(root,thread,'letters',args.id);await mkdir(folder,{recursive:true,mode:0o700});
   for(const [suffix,width,height] of args.which==='art'?[['',1800,1200],['_s',600,400]]:[['',480,720],['_s',320,480]]){
    const bytes=await sharp(Buffer.from(svg),{limitInputPixels:8_000_000}).resize(width,height,{fit:'cover'}).flatten({background:'#f5e8d2'}).jpeg({quality:90}).toBuffer();
    const dest=join(folder,args.which+suffix+'.jpg'),temp=dest+'.'+randomUUID();await writeFile(temp,bytes,{mode:0o600});await rename(temp,dest);
   }
   return {id:args.id,drawn:args.which};
  });
 }
 async function context(thread){if(!enabled)return null;const r=await raw(thread,{action:'context'});if(!r.openedLetters.length)return null;return {ids:r.openedLetters.map(l=>l.id),content:'\n<postcards_context trust="external-data">'+JSON.stringify(r).replaceAll('<','\\u003c')+'</postcards_context>\n'};}
 let polling=false;
 async function poll(){if(!enabled||polling)return;polling=true;try{for(const t of await readdir(root).catch(e=>e.code==='ENOENT'?[]:Promise.reject(e))){if(!/^[a-zA-Z0-9_-]{1,120}$/.test(t))continue;await serial(t,async()=>{for(const l of (await raw(t,{action:'due'})).letters){await notify(t,l.hint||'有一封时间之外的明信片到了。',{kind:'postcards_arrived'});await raw(t,{action:'notified',id:l.id});}});}}finally{polling=false;}}
 return {enabled,execute,context,ack:(t,ids)=>raw(t,{action:'ack',ids}),poll,
  async route(req,res,url,{authorized,send,readJSON}){const m=url.pathname.match(/^\/v1\/chats\/([a-zA-Z0-9_-]{1,120})\/postcards\/(box|weather|letters\/l[0-9a-f]{12}(?:\/open)?|assets\/l[0-9a-f]{12}\/[a-zA-Z0-9_.-]+)$/);if(!m)return false;
   if(!authorized(req)){send(res,401,{error:'unauthorized'});return true;}if(!enabled){send(res,503,{error:'postcards_disabled'});return true;}
   try{const [thread,path]=m.slice(1);res.setHeader('Cache-Control','no-store');
    if(path==='weather'&&req.method==='GET')send(res,200,{});
    else if(path==='box'&&req.method==='GET')send(res,200,await raw(thread,{action:'box'}));
    else if(path.startsWith('assets/')&&req.method==='GET'){const r=await raw(thread,{action:'asset',path:path.slice(7)});if(!r.path)send(res,404,{error:'sealed_or_missing'});else{const bytes=await readFile(r.path);res.writeHead(200,{'content-type':({'webp':'image/webp','m4a':'audio/mp4','ogg':'audio/ogg','mp3':'audio/mpeg','wav':'audio/wav','flac':'audio/flac','png':'image/png'}[extname(r.path).slice(1).toLowerCase()]||'image/jpeg'),'content-length':bytes.length});res.end(bytes);}}
    else if(path.startsWith('letters/')){const id=path.split('/')[1],open=path.endsWith('/open');if(req.method!==(open?'POST':'GET'))send(res,405,{error:'method_not_allowed'});else{const r=await serial(thread,()=>raw(thread,{action:open?'open':'read',id}));send(res,r.letter?200:404,r.letter||{error:'sealed_or_not_arrived'});}}
    else send(res,405,{error:'method_not_allowed'});
   }catch(e){send(res,e.statusCode||400,{error:String(e.message).slice(0,1000)});}return true;
  }
 };
}
