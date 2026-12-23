import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const html=readFileSync('public/studio.html','utf8')
new Function(html.split('<script>')[1].split('</script>')[0])
const src=html.slice(html.indexOf('const tileWidth=760'),html.indexOf('async function postRoom'))
const strokes=[]
const helper=new Function('strokes',`
let currentPath={},currentTemplate='cat',wool=0,felt=0
const inside=(x,y)=>x>=220&&y>=220&&x<540&&y<540
const getNearbyStrokes=()=>strokes,rnd=(a,b)=>a+Math.random()*(b-a),stageProgress=()=>0
const markFleece=()=>{},playFelt=()=>{},pointNeedle=()=>({}),animateNeedle=()=>{},invalidateCraftMetrics=()=>{},filmMark=()=>{},requestInteractiveRender=()=>{}
${src}
return {surveyTile,sharedStitch,coarseState,inside}`)(strokes)
const {surveyTile,sharedStitch,inside}=helper
const step=(i,j,type)=>sharedStitch({x:(i+.5)/15,y:(j+.5)/15,color:'#fff',type})
assert.equal(surveyTile(0,0),null)
const user={type:'felt',x:380,y:380,size:8,color:'#abcd12'}
strokes.push({...user})
assert.equal(surveyTile(7,7).code,'0')
for(const type of ['wool','poke']){
 for(let j=4;j<=10;j++)for(let i=4;i<=10;i++)step(i,j,type)
 for(let j=4;j<=10;j++)for(let i=4;i<=10;i++)assert.equal(surveyTile(i,j).code,type==='wool'?'1':'2')
}
assert.ok(strokes.every(s=>inside(s.x,s.y)))
assert.deepEqual(strokes[0],user)
assert.equal(step(7,7,'wool'),false)
assert.equal(step(7,7,'poke'),false)
console.log('PASS: sparse, fill, compact, clipped edges, existing user work')
