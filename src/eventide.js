import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';

const actions=['status','settle','event','cycle','dream_seed','dream_check','dream_afterglow'];
export const eventideTools=[{name:'eventide',description:'Eventide 身体周期与互动结算。status 查询身体状态及事件目录；settle 只结算刚刚真实发生的互动（按 status 返回的 settlementSchema 提交），不凭空升级、不每轮强制结算；event 触发对应身体事件；cycle 仅按用户明确要求调整周期；dream_seed 设置梦种，dream_check 检查梦境时机，dream_afterglow 在实际完成梦境后应用余温标签。写操作必须提供稳定 operation_id，同一次操作重试沿用 ID。状态只作当下身体线索，不替代人格、情绪或 Nocturne，不向用户朗读内部标签。',inputSchema:{type:'object',properties:{action:{type:'string',enum:actions},operation_id:{type:'string',maxLength:128},event_key:{type:'string',maxLength:80},cycle_key:{type:'string',maxLength:80},theme:{type:'string',maxLength:1000},after_effect_tags:{type:'array',items:{type:'string',enum:['released','unfinished','aroused','possessive','tender']},maxItems:5},settlement:{type:'object',properties:{settlement_reason:{type:'string',maxLength:1000},settlement_result:{type:'string',enum:['neutral','continued','escalated','interrupted','cooled_down','released']},ejaculated:{type:'boolean'},...Object.fromEntries(['heat','pressure','control','sensitivity','reserve','possessiveness','fatigue'].map(k=>[k+'_delta',{type:'integer',minimum:-100,maximum:100}]))},additionalProperties:false}},required:['action'],additionalProperties:false}}];
function bridge(input){return new Promise((resolve,reject)=>{
 const child=spawn(process.env.LUMI_PYTHON_BINARY||'python3',[fileURLToPath(new URL('./eventide-bridge.py',import.meta.url))],{stdio:['pipe','pipe','pipe'],env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
 let stdout='',stderr='',settled=false;const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(value);};
 const timer=setTimeout(()=>{child.kill('SIGKILL');finish(new Error('eventide_timeout'));},5000);
 child.stdout.on('data',c=>{stdout+=c;if(stdout.length>256000){child.kill();finish(new Error('eventide_result_too_large'));}});
 child.stderr.on('data',c=>stderr=(stderr+c).slice(-1200));child.on('error',e=>finish(e));child.on('close',code=>{if(code!==0)return finish(new Error('Eventide 引擎执行失败：'+stderr.slice(-400)));try{finish(null,JSON.parse(stdout));}catch{finish(new Error('invalid_eventide_result'));}});
 child.stdin.on('error',e=>finish(e));child.stdin.end(JSON.stringify(input));
});}
export function createEventideStore(path,{enabled=process.env.LUMI_EVENTIDE_ENABLED!=='false'}={}){
 let queue=Promise.resolve();
 const run=(action,args={},context={})=>{
  if(!enabled)return Promise.resolve({enabled:false,card:''});
  const job=queue.catch(()=>{}).then(async()=>{
   let saved;
   try{saved=JSON.parse(await readFile(path,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;saved={receipts:[]};}
   const write=action!=='status'&&action!=='dream_check';
   if(write&&(!args.operation_id||!String(args.operation_id).trim()))throw new Error('eventide_operation_id_required');
   const receipt=`${context.threadId||'default'}:${args.operation_id}`;
   if(write&&saved.receipts?.includes(receipt))return {...saved.last,enabled:true,deduplicated:true};
   const lastUserAt=context.lastUserAt||saved.lastUserAt;
   const result=await bridge({state:saved.state,action,args,now:context.now||new Date().toISOString(),lastUserAt});
   const next={state:result.state,lastUserAt,receipts:write?[...(saved.receipts||[]),receipt].slice(-2000):(saved.receipts||[]),last:{...result,state:undefined}};
   await mkdir(dirname(path),{recursive:true});const temp=path+'.'+randomUUID()+'.tmp';await writeFile(temp,JSON.stringify(next),{mode:0o600});await rename(temp,path);
   const {state:_state,...publicResult}=result;return {enabled:true,...publicResult};
  });queue=job.catch(()=>{});return job;
 };
 return {enabled,run,tick:context=>run('status',{},context)};
}
