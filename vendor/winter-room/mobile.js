window.tr ??= text=>text;
// The reader accepts data only. Never load scripts, URLs or markup from a room file.
(()=>{
const main=document.querySelector('main'),pan=document.querySelector('.pan');
const style=document.createElement('style');
style.textContent=`
body{background:radial-gradient(ellipse at top,#483137,#19141b 75%) fixed}
main{max-width:920px;padding-top:max(10px,env(safe-area-inset-top))}
header{padding:8px 6px 12px;gap:8px}header small{white-space:nowrap;font-size:10px}
h1,h2{font-family:Georgia,'Songti SC',serif;letter-spacing:.04em;overflow-wrap:anywhere}
h1{font-size:21px}p,.music div{overflow-wrap:anywhere}
.music{margin-bottom:10px;padding:6px 8px;background:#ffffff0b;border:1px solid #ffffff12;gap:6px}
.music div{min-width:0}.music button{min-height:42px;white-space:nowrap}
#scene div.item{pointer-events:none}#scene button.item:before{content:'';position:absolute;left:50%;top:50%;width:100%;height:100%;min-width:36px;min-height:36px;transform:translate(-50%,-50%)}
#scene .gift:after{content:'✦';position:absolute;right:0;top:-12px;font-size:20px;color:#fff8ca;text-shadow:0 0 8px #ffb73d;pointer-events:none}
.bar{display:flex;align-items:center;justify-content:space-between;padding:0 4px 7px;color:#edcfaa;font-size:12px}
.bar button{padding:9px 14px;background:#ffe4c52b;border-radius:30px}
.pan{scrollbar-width:none}.pan.all #scene{width:100%}
article{padding:14px 18px 17px}article p{margin-top:4px}article:before{display:none}
nav[aria-label]{display:grid;grid-template-columns:repeat(auto-fit,minmax(66px,1fr));gap:5px;margin:10px auto}
nav[aria-label] button{padding:9px 2px;min-height:44px}
dialog{max-height:83dvh;overflow:auto}dialog button{width:44px;height:44px;background:#442a1710;border-radius:50%}
.reader{text-align:center;padding:10px 0}.reader button,.reader label{display:inline-block;padding:11px 16px;border-radius:23px;font-size:14px;cursor:pointer}
.reader label{background:#f9dfba;color:#46291f}.reader button{margin:3px;background:#ffffff12}
.reader p{font-size:12px;color:#c9b5aa;margin:8px auto}.reader input{position:absolute;width:1px;height:1px;opacity:0}.reader label:focus-within{outline:2px solid gold}
@media(max-width:680px){#scene{width:158vw}.music small{letter-spacing:0}h1{font-size:18px}main{width:95%}nav[aria-label]{grid-template-columns:repeat(4,1fr)}}
@media(min-width:681px){.bar button{display:none}}
`;
document.head.append(style);
const bar=document.createElement('div');bar.className='bar';pan.before(bar);
bar.innerHTML='<span></span><button></button>';bar.lastChild.textContent=tr('看全景');
const toggle=bar.querySelector('button');
toggle.onclick=()=>{const all=pan.classList.toggle('all');toggle.textContent=all?tr('放大逛逛'):tr('看全景');if(!all)pan.scrollLeft=(pan.scrollWidth-pan.clientWidth)/2};
const footer=document.createElement('div');footer.className='reader';main.append(footer);
footer.innerHTML='<label>打开我的小屋<input type="file" accept=".json,application/json"></label><button hidden>回到样板房</button><p role="status">选择小机发来的 JSON 文件。只在本机读取，不上传。</p><div></div>';
window.translateUI?.(footer);
const key='winter-room.mobile.1',status=footer.querySelector('p'),back=footer.querySelector('button'),file=footer.querySelector('input');
const own=(obj,k)=>Object.prototype.hasOwnProperty.call(obj,k);
function validate(data){
 const {plan:r,art={}}=data;
 if(!r||!Array.isArray(r.days)||!r.days.length||r.days.length>366||!Array.isArray(r.items)||r.items.length>500||!/^\d{4}-\d\d-\d\d$/.test(r.start)||!Number.isFinite(Date.parse(r.start))||typeof r.title!=='string')throw Error();
 for(const [k,v] of Object.entries(art))if(!/^[\w. -]+\.(webp|jpe?g|png)$/i.test(k)||typeof v!=='string'||!/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(v))throw Error();
 if(r.background&&!own(art,r.background)&&!window.examples.some(sample=>(sample.background||'room.webp')===r.background))throw Error();
 for(const item of r.items){
 if(item.file?!own(art,item.file):!own(window.catalog,item.asset))throw Error();
 if(![item.x,item.y,item.w,item.day].every(Number.isFinite)||item.w<=0)throw Error();
 }
 for(const d of [r,...r.days]){
 if(!d||typeof d.title!=='string'||(d.at&&(!Array.isArray(d.at)||!d.at.every(Number.isFinite))))throw Error();
 const s=d.bgm;if(s&&typeof s!=='string'&&(!Array.isArray(s.chords)||!Array.isArray(s.melody)||s.chords.length>32||[...s.chords,...s.melody].some(line=>typeof line!=='string'||line.length>100)))throw Error();
 }
 return data;
}
let saved;
try{const raw=localStorage.getItem(key);if(raw)saved=validate(JSON.parse(raw))}catch{}
function openRoom(data){
 window.roomPlan=data.plan;window.roomArt=data.art||{};
}
const chooser=document.createElement('div');
chooser.className='houses';
bar.before(chooser);
style.textContent+=`
.houses{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:5px;margin:0 0 8px}
.houses button{font:12px/1.8 system-ui;color:#efdbc6;padding:3px;border-radius:10px;border:1px solid transparent}
.houses img{display:block;width:100%;height:clamp(36px,10vw,66px);object-fit:cover;border-radius:7px}
.houses [aria-pressed=true]{border-color:#f5cf91;background:#ffddae18;color:#ffe1ac}
@media(max-width:680px){.houses{grid-template-columns:repeat(4,minmax(0,1fr))}.houses button{font-size:11px}.houses{gap:2px}}
.empty #scene .item,.empty #agent{display:none!important}
`;
const mode=document.createElement('button');
mode.textContent=tr('看空屋');
bar.firstChild.replaceWith(mode);
mode.style.display='block';
mode.onclick=()=>{mode.textContent=pan.classList.toggle('empty')?tr('看布置'):tr('看空屋')};
const demo=()=>{
 const gallery=document.createElement('a');
 gallery.href='catalog.html?v=12#collection';gallery.textContent=tr('逛素材图鉴 · 中式 / 日式 / 欧式');
 footer.lastChild.append(gallery);
 const names=window.roomTypes;
 const chosen=location.hash.slice(1);
 const id=chosen && names[Number(chosen)] ? Number(chosen) : 5;
 function select(i){
  const sample=window.examples[i];
  openRoom({plan:{...sample,start:'2020-12-18'}});
  for(const b of chooser.children)b.setAttribute('aria-pressed',b.dataset.index===String(i));
 }
 document.querySelector('header small').textContent=tr('✦  样板房');
 for(const i of window.roomOrder){
  const b=document.createElement('button'),img=new Image();
  b.dataset.index=i;img.alt='';img.src='assets/'+(window.examples[i].background||'room.webp');
  b.append(img,names[i]);b.onclick=()=>{
   select(i);reloadRoom();
   if(location.protocol!=='file:')history.replaceState(null,'','#'+i)
  };chooser.append(b)
 }
 select(id)
};
function personal(data){
 openRoom(data);back.hidden=false;footer.lastChild.replaceChildren();
 chooser.hidden=true;pan.classList.remove('empty');mode.hidden=true;document.querySelector('header small').textContent=tr('✦  我的小屋');
 status.textContent=tr('已记在此浏览器。回到样板房会清除这里的副本，请保留原文件。')
}
if(saved)personal(saved);else demo();
back.onclick=()=>{try{localStorage.removeItem(key)}catch{}location.reload()};
file.onchange=async()=>{
 const f=file.files[0];if(!f)return;
 try{
 if(f.size>16*1024*1024)throw Error();
 const raw=await f.text(),data=validate(JSON.parse(raw));
 personal(data);
 try{localStorage.setItem(key,raw)}catch{try{localStorage.removeItem(key)}catch{}status.textContent=tr('仅本次打开，请保留文件，下次重新选择。')}
 reloadRoom();window.scrollTo(0,0)
 }catch{status.textContent=tr('打不开这个文件，请选择小机生成的 winter-room.json（最大 16 MB）。')}
 finally{file.value=''}
};
})();

// Only the public Chengdu sample gets a second doorway.
(()=>{
 const scene=document.querySelector('#scene'),dialog=document.querySelector('dialog');
 const link=document.createElement('a');
 link.href='chuan.html?v=12';link.textContent=tr('闻到香味了？去树背后看看 →');
 link.style.cssText='display:block;margin-top:16px;background:#7c3023;color:#fff4de;text-align:center';
 scene.addEventListener('click',e=>{
  if(document.querySelector('.houses:not([hidden])') &&
    window.roomPlan.background==='chengdu.webp' &&
    e.target.closest('button.item')?.querySelector('img')?.alt===tr('中国结灯笼圣诞树')){
   dialog.append(link)
  }
 });
 dialog.addEventListener('close',()=>link.remove());
})();
