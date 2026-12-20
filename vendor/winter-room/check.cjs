const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ctx = vm.createContext({window:{}});
for(const file of ['catalog.js','plan.js','examples.js','scores.js','synth.js']){
  vm.runInContext(fs.readFileSync(file,'utf8'),ctx,{filename:file});
}
for(const file of ['music.js','room.js']) new vm.Script(fs.readFileSync(file,'utf8'));
const {catalog,examples,roomPlan,scores}=ctx.window;
for(const key of Object.keys(catalog)) assert(fs.existsSync('assets/'+key+'.webp'),key);
for(const plan of [roomPlan,...examples]){
  if(plan.background) assert(fs.existsSync("assets/"+plan.background),plan.background);
  assert(plan.days.length && Number.isFinite(Date.parse(plan.start)));
  for(const item of plan.items){
    assert(item.day>=1 && item.day<=plan.days.length);
    assert(fs.existsSync('assets/'+(item.file||item.asset+'.webp')));
  }
  for(const bgm of [plan.bgm,...plan.days.map(d=>d.bgm)].filter(Boolean)){
    if(typeof bgm==='string') assert(Object.hasOwn(scores,bgm));
    else ctx.compose(bgm);
  }
}
for(const score of Object.values(scores)){
  const audio=ctx.compose(score);
  assert(audio.length && audio.every(Number.isFinite) && audio.some(v=>v>.01));
}
console.log(Object.keys(catalog).length,'assets,',examples.length,'examples,',Object.keys(scores).length,'scores OK');
