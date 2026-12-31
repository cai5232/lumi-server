import {makeAnnualReportReadable} from './annual-report-rendering.js';
import {readFile,writeFile,mkdir,readdir,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {parse,PRIVATE} from '../vendor/dream-annual-report/core/lib.mjs';
import {analyze,peek} from '../vendor/dream-annual-report/core/analyze.mjs';
import {probe} from '../vendor/dream-annual-report/core/probe.mjs';
import {check} from '../vendor/dream-annual-report/core/check.mjs';
import {pack,modelsFor} from '../vendor/dream-annual-report/core/pack.mjs';
import {visibleResponse} from './visible-response.js';
const root=fileURLToPath(new URL('../vendor/dream-annual-report/',import.meta.url));
const read=f=>readFile(join(root,f),'utf8');
const fail=s=>Object.assign(Error(s),{statusCode:400});
export const annualReportTools=[{name:'dream_annual_report',description:'梦里的年度报告。用户称呼言言，默认粉色配色。制作前说明默认排除露骨内容、身体和疾病、家事、他人隐私及特别难受的原话，确认额外排除项。guide 阅读制作说明和文案格式；analyze 按年份统计本聊天真实记录；probe 查词和原话；publish 提交 story 文案，回查后生成可翻页的3D年度报告；list 查看已生成报告。先确认称呼、年份、颜色和不想写的内容，已知信息无需重复问。原话和数字均须回查。',inputSchema:{type:'object',properties:{action:{type:'string',enum:['guide','analyze','probe','publish','list']},year:{type:'string',pattern:'^[0-9]{4}$'},words:{type:'array',items:{type:'string'},maxItems:30},story:{type:'object',additionalProperties:true}},required:['action'],additionalProperties:false}}];
export function createAnnualReport(directory,readThread){
 const base='/v1/companions/dream-annual-report/';
 async function list(){
  try{return (await Promise.all((await readdir(directory)).filter(x=>/^[a-f0-9-]{36}$/.test(x)).map(async id=>JSON.parse(await readFile(join(directory,id,'meta.json'),'utf8'))))).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}
  catch(e){if(e.code==='ENOENT')return [];throw e;}
 }
 async function records(year){
  if(!/^\d{4}$/.test(year||''))throw fail('请提供四位年份');
  const thread=await readThread('default');if(!thread)throw fail('聊天不存在');
  const excluded=new Set(thread.contextExcludedMessageIDs||[]);
  const lines=[];
  for(const m of thread.messages||[]){
   if(excluded.has(m.id)||!['user','assistant'].includes(m.role)||m.error||m.status==='failed')continue;
   const t=Date.parse(m.sentAt||m.createdAt);if(!Number.isFinite(t))continue;
   const at=new Date(t+8*3600000).toISOString().slice(0,19)+'+08:00';
   const text=visibleResponse(m.content);if(!text)continue;
   lines.push(JSON.stringify({at,who:m.role==='user'?'user':'ai',text,model:m.role==='assistant'?m.model||'':'',chat:'default'}));
  }
  const rec=parse(lines.join('\n'),{year});
  if(!rec.user.length||!rec.ai.length)throw fail('该年没有足够的双方聊天记录');
  return rec;
 }
 async function execute(threadId,args){
  if(threadId!=='default')throw fail('仅支持主聊天年度报告');
  if(args.action==='guide')return {skill:await read('SKILL.md'),format:await read('references/文案格式.md'),tone:await read('references/口气.md'),illustrations:await read('references/小插画.md'),example:{year:'2026',title:'我们的年度报告',user:{name:'言言',avatar:'rabbit',hue:330},ai:{name:'老公',avatar:'cat',hue:330},quilt:330,ask:{},topics:[],eras:[],screens:[]},preferences:{userName:'言言',color:'粉色',userHue:330,quilt:330,aiHue:330,defaultExclusions:['露骨内容','身体和疾病','家事','他人隐私','特别难受时的原话'],instruction:'称呼使用言言，默认粉色配色。制作前说明默认排除内容，询问是否还有额外排除项。'}};
  if(args.action==='list')return {reports:await list(),entry:base};
  const rec=await records(args.year||args.story?.year);
  if(args.action==='probe'){
   const words=(args.words||[]).filter(w=>typeof w==='string'&&w.length>0&&w.length<=60).slice(0,30);
   return {user:probe(rec.user,words),ai:probe(rec.ai,words)};
  }
  if(args.action==='analyze'){
   const numbers=analyze(rec,args.story||{});
   const {daily,...basics}=numbers.basics;
   return {numbers:{...numbers,basics},peek:peek(rec,numbers).slice(0,18000)};
  }
  if(args.action!=='publish'||!args.story||!Array.isArray(args.story.screens))throw fail('请提供完整 story');
  const story=args.story, numbers=analyze(rec,story), art=JSON.parse(await read('art.json'));
  const result=check(story,numbers,rec,art);
  if(result.bad.length)return {published:false,errors:result.bad.slice(0,50)};
  const html=pack({html:await read('index.html'),js:Object.fromEntries(await Promise.all(['look','paint','stage','main'].map(async n=>[n,await read('js/'+n+'.js')]))),art,numbers,story,models:Object.fromEntries(await Promise.all(modelsFor(story).map(async f=>[f,(await readFile(join(root,'models',f))).toString('base64')])))});
  const id=randomUUID(),dir=join(directory,id),meta={id,title:String(story.title||'梦里的年度报告').slice(0,120),year:rec.year,createdAt:new Date().toISOString(),url:base+id+'.html'};
  await mkdir(dir,{recursive:true,mode:0o700});
  await writeFile(join(dir,'report.html'),html,{mode:0o600});
  await writeFile(join(dir,'meta.json'),JSON.stringify(meta),{mode:0o600});
  return {published:true,...meta};
 }
 async function page(req,res,url,{relative}){
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);return res.end();}
  if(!relative){
   res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});
   return res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><style>body{font:17px system-ui;background:#faf0f4;color:#49343e;padding:24px}a{color:#70495e}article{padding:18px;background:white;border-radius:20px;margin:14px 0}</style><h1>梦里的年度报告</h1><p>让他在聊天里为你们制作年度报告。</p><main id="reports"></main><script>fetch("list").then(r=>r.json()).then(d=>{for(const x of d.reports){const a=document.createElement("a"),p=document.createElement("article");a.textContent=x.title;a.href=x.url;p.append(a);reports.append(p)}if(!d.reports.length)reports.textContent="还没有报告。"}).catch(()=>reports.textContent="加载失败，请重新打开。")</script>');
  }
  if(relative==='list'){res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify({reports:await list()}));}
  const match=relative.match(/^([a-f0-9-]{36})\.html$/);
  if(match){try{const html=await readFile(join(directory,match[1],'report.html'));res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});return res.end(makeAnnualReportReadable(html));}catch(e){if(e.code!=='ENOENT')throw e;}}
  res.writeHead(404);res.end();
 }
 return {execute,page};
}
