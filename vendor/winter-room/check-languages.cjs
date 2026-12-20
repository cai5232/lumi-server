// Run with node check-languages.cjs. No browser, dependencies or user files needed.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=name=>fs.readFileSync(name,'utf8');
for(const page of ['mobile','index','catalog','chuan']){
 const source=read(page+'.html');
 for(const [,file,code] of source.matchAll(/<script(?: src="([^"?]+)(?:\?[^"]*)?")?>([\s\S]*?)<\/script>/g)){
  new vm.Script(file?read(file):code,{filename:file||page});
 }
 assert(source.includes('localizeBuiltins(window.catalog)'));
}
for(const [browser,choice,saved,expected] of [['zh-CN','','','zh'],['en-US','','','en'],['ja-JP','','','ja'],['fr','','','en'],['zh','ja','en','ja'],['ja','xx','zh','zh'],['en','','ja','ja']]){
 const ctx=vm.createContext({URL,navigator:{language:browser},location:{href:'https://example.org/?lang='+choice},localStorage:{getItem:()=>saved,setItem(){}},document:{documentElement:{}}});
 ctx.window=ctx;
 const run=s=>vm.runInContext(s,ctx);
 const src=read('i18n.js');
 run(src.split('translateUI(document.querySelector')[0]+'window.current=lang; window.dict=copy;})();');
 assert.equal(ctx.current,expected);
 for(const file of ['catalog.js','examples.js','scores.js'])run(read(file));
 const chuan=read('chuan.html').match(/<script>\s*window.roomArt=[\s\S]*?<\/script>/)[0];
 run(chuan.slice(8,-9));
 const all=[ctx.catalog,ctx.examples,ctx.roomTypes,ctx.scores,ctx.roomPlan];
 const check=value=>{
  if(typeof value==='string'&&/[一-龥]/.test(value)) assert(Object.hasOwn(ctx.dict,value),value);
  else if(value&&typeof value==='object')Object.values(value).forEach(check);
 };
 check(all);
 assert(Object.values(ctx.dict).every(v=>v.length===2&&v.every(Boolean)));
 run('localizeSamples();localizeBuiltins(catalog);localizeBuiltins(scores);localizeBuiltins(roomPlan)');
 if(expected==='en')assert(!/[一-龥]/.test(JSON.stringify(all)));
 assert.equal(ctx.catalog.dog,{en:'White puppy',zh:'白色小狗',ja:'白い子犬'}[expected]);
 assert.equal(ctx.roomTypes.length,8);
 assert.equal(Object.keys(ctx.catalog).length,66);
 assert.equal(ctx.roomPlan.items.filter(x=>x.name===ctx.tr('麻辣香肠')).length,8);
}
console.log('Language detection, overrides, scripts and built-in content OK');
