import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {handle} from './worker/felt.js'
import assert from 'node:assert/strict'
const sql=new DatabaseSync(':memory:')
sql.exec(readFileSync('drizzle/0000_nifty_skrulls.sql','utf8'))
const db={prepare(q){let stmt=sql.prepare(q);return {first:()=>stmt.get(),bind:(...args)=>({run:()=>({meta:stmt.run(...args)})})}}}
async function post(path,obj){return (await handle(new Request('https://example.org/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(obj)}),db)).json()}
const rpc=async(method,params)=> (await post('mcp',{jsonrpc:'2.0',id:1,method,params})).result
const tool=async(name,args={})=>{
 const r=await rpc('tools/call',{name,arguments:args})
 if(r.isError)throw Error(r.content[0].text)
 return JSON.parse(r.content[0].text)
}
assert.equal((await rpc('tools/list')).tools.length,3)
assert.equal((await tool('look_at_felt')).active,false)
const state={template:'cat',progress:0,grid:Array(15).fill('....0000000....')}
const auth=await post('api/create',{state})
const {revision}=await tool('look_at_felt')
const steps=[{cell:'H8',type:'wool',color:'#bb99dd'},{cell:'H8',type:'poke'}]
await assert.rejects(tool('work_felt',{steps:[{cell:'A1',type:'poke'}],revision}),/OUTSIDE/)
assert.equal((await tool('work_felt',{revision,steps})).count,2)
await assert.rejects(tool('work_felt',{revision,steps}),/READ_AGAIN/)
const {pending}=await post('api/sync',{...auth,state})
assert.equal(pending.steps[0].x,.5)
await assert.rejects(tool("say_in_room",{revision:(await tool("look_at_felt")).revision,text:"test"}),/WAIT_FOR_RECEIPT/)
assert.equal((await post("api/sync",{...auth,state,receipt:{id:999,applied:1}})).pending.id,pending.id)
await post('api/sync',{...auth,state,receipt:{id:pending.id,applied:2}})
assert.equal((await tool('look_at_felt')).receipt.applied,2)
await post('api/close',auth)
assert.equal((await tool('look_at_felt')).active,false)
console.log('PASS')
const originalFetch=globalThis.fetch
const delivery={mode:'webhook',url:'https://connectors.api.openai.com/test-only',secret:'whsec_'+btoa('a'.repeat(32))}
const params={name:'felt.turn.ready',delivery,arguments:{}}
const delivered=[]
globalThis.fetch=async(url,init)=>{
 assert.equal(url,delivery.url)
 const h=init.headers
 const {createHmac}=await import('node:crypto')
 assert.equal(h['webhook-signature'],'v1,'+createHmac('sha256','a'.repeat(32)).update([h['webhook-id'],h['webhook-timestamp'],init.body].join('.')).digest('base64'))
 const data=JSON.parse(init.body)
 if(data.challenge)return Response.json({challenge:data.challenge})
 delivered.push(data)
 return Response.json({})
}
assert.ok((await rpc('initialize',{})).capabilities.events)
assert.equal((await rpc('events/list',{})).events[0].name,params.name)
assert.equal(await rpc('events/subscribe',{...params,delivery:{...delivery,url:'https://localhost/no'}}),undefined)
const sub=await rpc('events/subscribe',params)
assert.ok(sub.id)
assert.equal((await rpc('events/subscribe',params)).id,sub.id)
const link=await post('api/create',{state})
const sync={...link,state,wake:true,messageId:'1',reply:'hello'}
await post('api/sync',{...sync,wake:false,messageId:null})
assert.equal(delivered.length,0)
assert.equal((await post('api/sync',sync)).delivered,true)
await post('api/sync',sync)
assert.equal(delivered.length,1)
for(let i=0;i<3;i++){
 const v=await tool('look_at_felt')
 assert.equal(v.turnId,delivered[i].data.turnId)
 const {queued}=await tool('work_felt',{revision:v.revision,steps})
 const receipt={id:queued,applied:2}
 await post('api/sync',{...sync,receipt})
 await post('api/sync',{...sync,receipt})
}
assert.deepEqual(delivered.map(e=>e.data.reason),['message','receipt','receipt'])
await post('api/sync',{...sync,paused:true})
assert.equal((await tool('look_at_felt')).turnId,null)
const styleState={...state,phase:'styling',colors:['#cabbee'],wearing:['豆豆眼'],choices:['围巾','云朵夹']}
const styleAuth=await post('api/create',{state:styleState})
const ask={...styleAuth,state:styleState,wake:true,messageId:'style1',reply:'陪我选装饰'}
assert.equal((await post('api/sync',ask)).delivered,true)
const look=await tool('look_at_felt')
assert.equal(look.phase,'styling')
assert.deepEqual(look.choices,styleState.choices)
assert.equal(look.grid,undefined)
assert.equal(look.turnId,delivered[3].data.turnId)
await assert.rejects(tool('work_felt',{revision:look.revision,steps}),/STYLE_CHAT_ONLY/)
await tool('say_in_room',{revision:look.revision,text:'【围巾】和【云朵夹】'})
const answer=await post('api/sync',ask)
assert.equal(answer.note,'【围巾】和【云朵夹】')
assert.equal(answer.remaining,0)
assert.equal(delivered.length,4)
await post('api/close',styleAuth)
assert.equal((await tool('look_at_felt')).active,false)
const again=await post('api/create',{state})
await rpc('events/unsubscribe',params)
assert.equal((await post('api/sync',{...sync,...again,messageId:'2'})).canWake,false)
assert.equal(delivered.length,4)
globalThis.fetch=originalFetch
console.log('Events PASS')
const naming=await post('api/create',{state})
const read=()=>tool('look_at_felt')
await tool('say_in_room',{revision:(await read()).revision,agentName:'<bad>',text:'你好'})
assert.equal((await read()).agentName,'')
await tool('work_felt',{revision:(await read()).revision,agentName:' 栗子 ',steps})
const info=await post('api/sync',{...naming,state})
assert.equal(info.agentName,'栗子')
await post('api/sync',{...naming,state,receipt:{id:info.pending.id,applied:2}})
await tool('say_in_room',{revision:(await read()).revision,agentName:'其他',text:'完成'})
assert.equal((await read()).agentName,'栗子')
const giftRoom=await post('api/create',{state:{...styleState,template:'gift'}})
assert.equal((await read()).agentName,'')
await tool('say_in_room',{revision:(await read()).revision,agentName:'Mochi',text:'礼物'})
assert.equal((await read()).agentName,'Mochi')
await post('api/close',giftRoom)
console.log('PASS: optional signature, isolation and gift')
