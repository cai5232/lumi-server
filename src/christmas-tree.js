import {readFile,mkdir,writeFile,readdir,rename,rm,mkdtemp} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const run=promisify(execFile),root=fileURLToPath(new URL('../vendor/christmas-tree-workshop/runtime/',import.meta.url));
const digest=x=>createHash('sha256').update(x).digest('hex');
const fail=(s,statusCode=400)=>Object.assign(Error(s),{statusCode});
export const christmasTreeTools=[{name:'christmas_tree_workshop',description:'圣诞树工坊原版离线3D工具。guide 阅读原创树体、16种建模节点和礼物的完整制作说明（document=skill/model/schema）；create 提交完整配方 recipe 创建可旋转、拆礼盒、独立赏玩和导出GLB的真实3D成品。list 查看本聊天已有成品。自行设计配方，不额外请求其他模型；返回私有前端入口，不提前剧透礼物。相同 operation_id 重试不重复构建。GLB仅支持内嵌dataBase64。',inputSchema:{type:'object',properties:{action:{type:'string',enum:['guide','create','list']},document:{type:'string',enum:['skill','model','schema']},operation_id:{type:'string',minLength:8,maxLength:120},recipe:{type:'object',additionalProperties:true}},required:['action'],additionalProperties:false}}];
export function createChristmasTree(directory){
 let queue=Promise.resolve();
 const owner=id=>{if(id!=='default')throw fail('christmas_tree_owner_chat_only',403);};
 const list=async()=>{try{return (await Promise.all((await readdir(directory)).filter(x=>/^[a-f0-9]{32}$/.test(x)).map(id=>readFile(join(directory,id,'manifest.json'),'utf8').then(JSON.parse)))).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}catch(e){if(e.code==='ENOENT')return [];throw e;}};
 async function create(thread,args){
  owner(thread);if(!/^[a-zA-Z0-9:_-]{8,120}$/.test(args.operation_id||''))throw fail('invalid_operation_id');
  const raw=JSON.stringify(args.recipe);if(!raw||raw.length>2*1024*1024)throw fail('recipe_too_large');
  const visit=x=>{if(!x||typeof x!=='object')return;if(Object.hasOwn(x,'src'))throw fail('GLB_must_use_inline_dataBase64');for(const v of Object.values(x))if(v&&typeof v==='object')visit(v);};visit(args.recipe);
  const id=digest(thread+':'+args.operation_id).slice(0,32),recipeHash=digest(raw),target=join(directory,id);
  try{const old=JSON.parse(await readFile(join(target,'manifest.json'),'utf8'));if(old.recipeHash!==recipeHash)throw fail('operation_conflict',409);return {...old,deduplicated:true};}catch(e){if(e.code!=='ENOENT')throw e;}
  await mkdir(directory,{recursive:true,mode:0o700});const stage=await mkdtemp(join(directory,'.build-'));
  try{
   await writeFile(join(stage,'recipe.json'),raw,{mode:0o600});
   let result;try{result=await run(process.execPath,['--max-old-space-size=192',join(root,'craft.cjs'),join(stage,'recipe.json'),'--out',join(stage,'tree.html'),'--preview-svg'],{cwd:stage,timeout:25000,maxBuffer:24000,env:{PATH:process.env.PATH,HOME:stage}});}catch(e){throw fail('christmas_build_failed: '+String(e.stderr||e.message).replaceAll(stage,'[workshop]').slice(-1400));}
   const manifest={id,title:String(args.recipe?.meta?.title||'圣诞树').slice(0,100),createdAt:new Date().toISOString(),recipeHash,url:'/v1/companions/christmas-tree/'+id+'/tree.html'};
   await writeFile(join(stage,'manifest.json'),JSON.stringify(manifest),{mode:0o600});await rename(stage,target);
   return {...manifest,diagnostics:result.stdout.replaceAll(stage,'[workshop]').split('\n').filter(x=>!x.endsWith('.html')).join('\n').slice(-2500)};
  }finally{await rm(stage,{recursive:true,force:true});}
 }
 async function execute(thread,args){owner(thread);if(args.action==='list')return {trees:await list(),entry:'/v1/companions/christmas-tree/'};
  if(args.action==='guide'){const path={skill:'SKILL.md',model:'references/model-guide.md',schema:'references/recipe-schema.json'}[args.document||'skill'];if(!path)throw fail('invalid_document');return {document:await readFile(join(root,path),'utf8')};}
  if(args.action!=='create')throw fail('invalid_action');const op=queue.catch(()=>{}).then(()=>create(thread,args));queue=op.catch(()=>{});return op;
 }
 async function page(req,res,url,{relative}){
  const reply=(status,body,type='text/html; charset=utf-8',headers={})=>{res.writeHead(status,{'content-type':type,'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer',...headers});res.end(req.method==='HEAD'?'':body);};
  if(!['GET','HEAD'].includes(req.method))return reply(405,'method not allowed','text/plain');
  if(relative==='list')return reply(200,JSON.stringify({trees:await list()}),'application/json');
  if(!relative)return reply(200,`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>圣诞树工坊</title><style>body{margin:0;padding:28px 20px;background:#faf0f3;color:#46343c;font:16px system-ui}h1{font-size:28px}p{line-height:1.7;color:#78636e}article{background:#fff9;border:1px solid #fff;border-radius:22px;padding:20px;margin:16px 0}a,button{display:inline-block;background:#735060;color:white;padding:12px 18px;border:0;border-radius:20px;font:inherit;text-decoration:none;margin:4px}small{display:block;margin:12px 0;color:#796773}</style><h1>圣诞树工坊 🎄</h1><p>他亲手做的树和藏在礼盒里的心意。</p><main id="s">正在打开…</main><script>const s=document.getElementById('s');fetch('list').then(r=>{if(!r.ok)throw Error('加载失败 '+r.status);return r.json()}).then(d=>{s.replaceChildren();if(!d.trees.length){s.textContent='还没有成品。回聊天让他做一棵，完成后就会放在这里。';return}for(const t of d.trees){const a=document.createElement('article'),h=document.createElement('h2'),date=document.createElement('small'),open=document.createElement('a'),save=document.createElement('button');h.textContent=t.title;date.textContent=new Date(t.createdAt).toLocaleString();open.textContent='拆开看看';open.href=t.url;save.textContent='保存离线成品';save.onclick=async()=>{try{const r=await fetch(t.url);if(!r.ok)throw Error(r.status);const u=URL.createObjectURL(await r.blob()),link=document.createElement('a');link.href=u;link.download='christmas-tree.html';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(u),10000)}catch(e){alert('保存失败：'+e.message)}};a.append(h,date,open,save);s.append(a)}}).catch(e=>{s.textContent=e.message+'，请关闭后重新打开。'})</script>`);
  const match=relative.match(/^([a-f0-9]{32})\/(tree\.html|layout-preview\.svg)$/);if(!match)return reply(404,'not found','text/plain');
  try{const body=await readFile(join(directory,...match.slice(1)));reply(200,body,match[2].endsWith('.svg')?'image/svg+xml':'text/html; charset=utf-8',{'content-security-policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src data: blob:; font-src data:; worker-src blob:; base-uri 'none'; form-action 'none'"});}catch(e){if(e.code==='ENOENT')return reply(404,'not found','text/plain');throw e;}
 }
 return {execute,page,list};
}
