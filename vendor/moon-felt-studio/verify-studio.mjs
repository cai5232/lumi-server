import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const html=readFileSync('public/studio.html','utf8')
function part(start,end){
 const a=html.indexOf(start),b=html.indexOf(end,a)
 assert.ok(a>=0&&b>a,start)
 return html.slice(a,b)
}
const choose=new Function('strokes',`
 const c={width:760,height:760},inside=()=>true,getNearbyStrokes=()=>strokes
 ${part('function nextAssist','function buddyLoop')}
 return nextAssist
`)([{type:'fiber',x:270,y:210},{type:'fiber',x:500,y:200}])
assert.equal(choose({side:-1,sites:[{x:100,y:210}]}).type,'wool')
assert.equal(choose({side:-1,sites:[]}).x,270/760)
assert.equal(choose({side:0}).type,'poke')
const cheeks=new Function('accessories',`
 const pairTypes={softPink:'腮红'},slot=k=>pairTypes[k],tryOn=[{on:true,kind:'softPink'}]
 const innerWidth=390,faceBase=()=>0,faceScale=()=>1,viewItem=null,currentTemplate='cat',keyShape='',keyColor='',faceSlash=()=>{},clamp=(x,l,h)=>Math.max(l,Math.min(x,h))
 ${part('function fitNewCheeks','return {list,shape,color}')}
 return list.filter(a=>a.kind==='softPink')}
 return assemble()
`)
const frame={kind:'roundSpecs',dx:0,dy:0,scale:1,rotation:0}
assert.deepEqual(cheeks([frame]).map(p=>[p.dx,p.dy]),[[-37,20],[37,20]])
const original=[{kind:'softPink',dx:-29,dy:8},{kind:'softPink',dx:29,dy:8}]
assert.deepEqual(cheeks([frame,...original]),original)
const drag=new Function('type','moved',`
 let changes=0,selectedAccessoryId='a',a={dx:moved?8:1,dy:2},previewGesture={a,moved,id:1,dx:1,dy:2,before:{selected:null}}
 const clearGuides=()=>{},rememberParts=()=>{},noteFinishEdit=()=>changes++,renderAccessoryLive=()=>{}
 ${part('function endPreview','keyStage.addEventListener(\'pointerdown\',beginPreview)')}
 endPreview({pointerId:1,type})
 return [changes,a.dx]
`)
for(const type of ['pointercancel','lostpointercapture'])assert.deepEqual(drag(type,true),[0,1])
assert.deepEqual(drag('pointerup',false),[0,1])
assert.deepEqual(drag('pointerup',true),[1,8])
const store=new Function(`
 const writes=[],vaultDB={},toast=()=>{},refreshDraftButton=()=>{},runTx=()=>new Promise((ok,fail)=>writes.push({ok,fail}))
 let draftText=null
 ${part('let committedDraft','function readCabinet')}
 return {writes,draftWrite,read:()=>draftText}
`)()
const first=store.draftWrite('v1'),second=store.draftWrite('v2')
store.writes[0].ok();await first
assert.equal(store.read(),'v2')
store.writes[1].fail();await second
assert.equal(store.read(),'v1')
console.log('PASS: assist order, styling, interrupted drag, draft rollback')
const topLayer=new Function('mode','currentTemplate',`
 let finishedPattern='old',wool=100
 ${part('function makeCharmTopLayer','function drawStarOnContext')}
 return [makeCharmTopLayer(),finishedPattern]
`)
for(const shape of ['cloud','heart','star','cat'])assert.deepEqual(topLayer('free',shape),['',null])
assert.ok(html.includes('data-acc-group="mood" data-accessory="rainMark"'))
console.log('PASS: plain blanks and optional rain')
const cache=new Map()
const names=()=>new Function('localStorage',`
 const nodes={},M=id=>nodes[id]??={blur(){}},document={querySelectorAll:()=>[]},delivery=null,session=null,openMates=()=>{},mateTab=()=>{}
 ${part('function cleanBuddy','const c=document.getElementById')}
 ${part('const buddyInput=M','function mateTab')}
 ${part('const exampleParcel=','const parcelChoices=')}
 return {buddyName,learnBuddy,saveBuddy,buddyInput,exampleParcel}
`)({getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v)})
const n=names()
assert.equal(n.buddyName(),'小机')
n.learnBuddy('栗子')
assert.equal(names().buddyName(),'栗子')
const gift={...n.exampleParcel}
n.buddyInput.value='棉花糖';n.saveBuddy(false)
n.learnBuddy('Mochi')
assert.equal(names().buddyName(),'棉花糖')
assert.equal(gift.by,'栗子')
n.saveBuddy(true)
assert.equal(names().exampleParcel.by,'Mochi')
console.log('PASS: persisted manual name, auto mode and prior signatures')
const sketch=new Function(`
const events={},buttons={},ctx=new Proxy({},{get:()=>()=>{}})
const document={getElementById:id=>buttons[id]??={getContext:()=>ctx,addEventListener:(t,fn)=>events[t]=fn,setPointerCapture(){},getBoundingClientRect:()=>({left:0,top:0,width:520,height:520})}}
const clamp=(a,l,h)=>Math.max(l,Math.min(h,a))
${part('const sketchGap=','function useDrawnOutline')}
return {buttons,events,lines:()=>sketchLines,sampleSketch}
`)()
function pen(type,x,y,id=1){sketch.events[type]({pointerId:id,clientX:x,clientY:y})}
function stroke(a,b,c,d){pen('pointerdown',a,b);pen('pointerup',c,d)}
stroke(100,100,400,100)
stroke(100,400,400,400)
assert.equal(sketch.lines().length,2)
stroke(398,400,400,102)
assert.equal(sketch.lines().length,1)
stroke(100,100,100,400)
const sample=sketch.sampleSketch(sketch.lines()[0])
assert.ok(sample.length>100&&sample.every(p=>Number.isFinite(p.x+p.y)))
const full=sketch.lines()
sketch.buttons.undoDraw.onclick()
assert.equal(sketch.lines()[0].length,6)
sketch.buttons.redoDraw.onclick()
assert.equal(sketch.lines(),full)
pen('pointerdown',200,200);pen('pointermove',300,300);pen('pointerup',10,10,2);pen('pointercancel',300,300)
stroke(230,230,230,230)
assert.equal(sketch.lines(),full)
sketch.buttons.clearDraw.onclick();assert.equal(sketch.lines().length,0)
sketch.buttons.undoDraw.onclick();assert.equal(sketch.lines(),full)
console.log('PASS: reverse joins, separate sections, undo, redo, cancel, tap and clear')
