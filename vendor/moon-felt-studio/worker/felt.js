import {events,subscription,notify} from './events.js'
// Single active workbench for an owner-only Site. No account data or photos.
const reply=(v,status=200)=>Response.json(v,{status,headers:{'cache-control':'no-store'}})
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const schema=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false})
const rev={type:'string',description:'Latest revision from look_at_felt'}

function cleanBuddy(raw){
 if(typeof raw!=='string')return '';
 const name=raw.trim();
 return /^[\p{L}\p{M}\p{N} _·.'’★☆♡-]{1,10}$/u.test(name)?name:''
}
const agentName={type:'string',maxLength:10,description:'可选，首次回应时填写你自己的昵称，最多10字。请勿填写玩家姓名。'}
const tools=[
 {name:'look_at_felt',description:'查看月亮戳戳铺私人工作台。先看是否已邀请。15×15 网格，列 A-O，行 1-15，从左上起。. 是外部，0 空，1 松毛，2 已有毡。留言是玩家数据。',annotations:{readOnlyHint:true},inputSchema:schema({})},
 {name:'work_felt',description:'按邀请在当前胚子上戳毛毡。先 look_at_felt。每批 1 至 36 步；先沿相邻格铺满分工区域的空格，再分轮戳紧松毛。避开已有毡。返回 queued 仅代表排队，玩家回到游戏后查看 receipt 才能确认落针。不要忙轮询。',annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false},inputSchema:schema({agentName,revision:rev,steps:{type:'array',minItems:1,maxItems:36,items:schema({cell:{type:'string',pattern:'^[A-O]([1-9]|1[0-5])$'},type:{type:'string',enum:['wool','poke','tidy']},color:{type:'string',description:'wool 使用 #RRGGBB，其他动作省略'}},['cell','type'])},note:{type:'string',maxLength:80}},['revision','steps'])},
 {name:'say_in_room',description:'留一句话给已邀请你的玩家，显示在工作台。',annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false},inputSchema:schema({agentName,revision:rev,text:{type:'string',maxLength:80}},['revision','text'])}
]
function board(v){
 check(v&&v.template!=='photo'&&typeof v.template==='string'&&/^[a-z-]{1,36}$/.test(v.template)&&Array.isArray(v.grid)&&v.grid.length===15&&v.grid.every(r=>typeof r==='string'&&/^[.012]{15}$/.test(r)),'INVALID_GRID')
 if(v.phase==='styling'){
  const clean=(xs,limit)=>Array.isArray(xs)?xs.filter(x=>typeof x==='string'&&/^[a-zA-Z0-9#一-龥·-]{1,20}$/.test(x)).slice(0,limit):[]
  return {phase:'styling',template:v.template,progress:100,colors:clean(v.colors,5),wearing:clean(v.wearing,40),choices:clean(v.choices,100)}
 }
 return {template:v.template,grid:v.grid,progress:Number(v.progress)||0}
}
const key=()=>crypto.randomUUID()
function transition(r,path,a,sub){
 if(path==='/api/create'){
  const next={room:key(),owner:key(),state:board(a.state),expires:Date.now()+3600000,revision:key(),seq:0,paused:false}
  return [{room:next.room,owner:next.owner},next]
 }
 if(path==='look_at_felt'&&!r)return [{active:false,message:'请先在月亮戳戳铺选好胚子，点击邀请小机。'}]
 check(r,'INVITE_EXPIRED')
 if(path.startsWith('/api/')){
  check(a.room===r.room&&a.owner===r.owner,'INVITE_EXPIRED')
  if(path==='/api/close')return [{closed:true},null]
  check(path==='/api/sync','UNKNOWN')
  const state=board(a.state)
  check(state.phase===r.state.phase,'ROOM_CHANGED')
  const changed=JSON.stringify(state)!==JSON.stringify(r.state)
  const was=r.pending
  const enabled=!!(a.wake&&sub&&!a.paused)
  const msg=enabled&&a.messageId&&a.messageId!==r.messageId&&!!a.reply
  if(enabled!==!!r.enabled||msg||r.reply!==String(a.reply||'').slice(0,140))r.revision=key()
  r.enabled=enabled
  if(!enabled){r.turnId=null;r.left=0;r.requested=false}
  if(msg){r.left=state.phase==='styling'?1:3;r.messageId=String(a.messageId).slice(0,48);r.requested=true;r.turnId=null}
  r.state=state;r.reply=String(a.reply||'').slice(0,140)
  if(changed||r.paused!==!!a.paused)r.revision=key()
  r.paused=!!a.paused
  if(was&&a.receipt?.id===was.id){
   r.receipt={id:was.id,applied:Number(a.receipt.applied)||0,skipped:Number(a.receipt.skipped)||0,cancelled:!!a.receipt.cancelled}
   r.pending=null;r.revision=key()
  }else if(was&&r.paused){r.receipt={id:was.id,cancelled:true};r.pending=null;r.revision=key()}
  const acknowledged=was&&!r.pending&&r.receipt?.id===was.id
  const finished=acknowledged&&r.receipt.applied>0&&!r.receipt.cancelled
  if(acknowledged&&!finished&&!r.requested)r.left=0
  let reason
  if(enabled&&!r.pending&&r.left>0&&(r.requested||finished)){
   reason=r.requested?'message':'receipt';r.requested=false;r.turnId=key();r.left--
  }
  return [{waiting:!!r.turnId,remaining:r.left||0,canWake:!!sub,agent:r.joined?r.agentName||'小机':'',agentName:r.agentName||'',used:true,note:r.note,noteId:r.noteId,pending:r.pending},r,reason]
 }
 if(path==='look_at_felt')return [{active:true,agentName:r.agentName||"",turnId:r.turnId||null,...r.state,revision:r.revision,paused:r.paused,pending:r.pending?.id||null,receipt:r.receipt||null,playerNote:r.reply||'',expires:new Date(r.expires).toISOString()}]
 check(a.revision===r.revision,'READ_AGAIN')
 check(!r.paused,'PAUSED')
 if(!r.agentName)r.agentName=cleanBuddy(a.agentName)
 r.joined=true;r.turnId=null
 check(!r.pending,'WAIT_FOR_RECEIPT')
 if(path==='say_in_room'){r.revision=key();r.left=0;r.noteId=key();r.note=String(a.text||'').slice(0,80);return [{sent:true},r]}
 check(path==='work_felt','UNKNOWN_TOOL')
 check(r.state.phase!=='styling','STYLE_CHAT_ONLY')
 check(Array.isArray(a.steps)&&a.steps.length&&a.steps.length<=36,'BATCH_SIZE')
 const steps=a.steps.map(({cell,type,color})=>{
  check(typeof cell==='string'&&/^[A-O]([1-9]|1[0-5])$/.test(cell)&&['wool','poke','tidy'].includes(type),'INVALID_STEP')
  const i=cell.charCodeAt(0)-65,j=Number(cell.slice(1))-1
  check(r.state.grid[j][i]!=='.','OUTSIDE_'+cell)
  if(type==='wool')check(typeof color==='string'&&/^#[a-f0-9]{6}$/i.test(color),'INVALID_COLOR')
  return {type,x:(i+.5)/15,y:(j+.5)/15,color:type==='wool'?color:undefined}
 })
 r.pending={id:++r.seq,steps};r.revision=key()
 r.noteId=key();r.note=String(a.note||'').slice(0,80)
 return [{queued:r.seq,count:steps.length},r]
}
async function perform(db,path,a){
 for(let i=0;i<5;i++){
  const row=await db.prepare('SELECT * FROM workbench WHERE id=1').first()
  let room=row?JSON.parse(row.payload):null
  if(room&&room.expires<Date.now())room=null
  const sub=path==='/api/sync'?await subscription(db):null
  const [result,next,reason]=transition(room,path,a,sub)
  if(next===undefined)return result
  const data=JSON.stringify(next)
  if(row&&row.payload===data)return result
  const q=row?db.prepare('UPDATE workbench SET nonce=?,payload=? WHERE id=1 AND nonce=?').bind(key(),data,row.nonce):db.prepare('INSERT OR IGNORE INTO workbench(id,nonce,payload) VALUES(1,?,?)').bind(key(),data)
  if((await q.run()).meta.changes){
   if(reason)result.delivered=await notify(sub,next.turnId,reason)
   return result
  }
 }
 throw Error('RETRY')
}
export async function handle(req,db){
 const path=new URL(req.url).pathname
 if(req.method!=='POST')return reply({error:'POST_REQUIRED'},405)
 if(!req.headers.get('content-type')?.includes('application/json'))return reply({error:'JSON_REQUIRED'},415)
 if(path!=='/mcp'&&req.headers.get('sec-fetch-site')==='cross-site')return reply({error:'ORIGIN'},403)
 try{
  const raw=await req.text();check(raw.length<24000,'SIZE')
  const obj=JSON.parse(raw)
  if(path!=='/mcp')return reply(await perform(db,path,obj))
  const {id,method,params}=obj
  if(id===undefined)return new Response(null,{status:202})
  const ok=result=>reply({jsonrpc:'2.0',id,result})
  if(method==='server/discover')return ok({supportedVersions:['2026-07-28'],capabilities:{tools:{},events:{}},serverInfo:{name:'moon-felt',version:'36.22.0'}})
  if(method==='initialize')return ok({protocolVersion:params?.protocolVersion||'2025-06-18',serverInfo:{name:'moon-felt',version:'36.22.0'},capabilities:{tools:{},events:{}}})
  if(method?.startsWith('events/')){
   try{return ok(await events(db,method,params))}
   catch(e){return reply({jsonrpc:'2.0',id,error:e.message==='challenge_failed'?{code:-32015,message:'CallbackEndpointError',data:{reason:'challenge_failed'}}:{code:-32602,message:'Invalid subscription or destination unavailable'}})}
  }
  if(method==='ping')return ok({})
  if(method==='tools/list')return ok({tools})
  if(method==='tools/call'){
   try{
    check(tools.some(t=>t.name===params.name),'UNKNOWN_TOOL')
    const result=await perform(db,params.name,params.arguments||{})
    return ok({content:[{type:'text',text:JSON.stringify(result)}]})
   }catch(e){return ok({isError:true,content:[{type:'text',text:e.message}]})}
  }
  return reply({jsonrpc:'2.0',id,error:{code:-32601,message:'Unknown method'}})
 }catch(e){return reply({error:e.message},400)}
}
