window.tr ??= text=>text;
const $=s=>document.querySelector(s), room=$('#scene'), agent=$('#agent');
let p=window.roomPlan;
function assetUrl(name){return window.roomArt?.[name]||"assets/"+name}
const midnight=()=>{const d=new Date();return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())}
const latest=()=>Math.min(p.days.length-1,Math.floor((midnight()-Date.parse(p.start))/86400000));
let today=latest(), selected=today;
function configureRoom(){
$('h1').textContent=document.title=p.title;
room.style.backgroundImage=p.background?'url("'+assetUrl(p.background)+'")':'';
agent.querySelectorAll('.mascot-art').forEach(el=>el.toggleAttribute('hidden',!el.classList.contains('art-'+p.mascot)));
}
configureRoom();
function reloadRoom(){
 p=window.roomPlan;today=selected=latest();configureRoom();draw();
 const pan=$('.pan');pan.scrollLeft=(pan.scrollWidth-pan.clientWidth)/2
}
function popup(title,text){
  $('dialog h2').textContent=title;$('dialog p').textContent=text;$('dialog').showModal()
}
function place(el,{x,y,w,h,z}){
  Object.assign(el.style,{left:x+'%',top:y+'%',width:w+'%',height:h?h+'%':'auto',zIndex:z??Math.round(y*5)})
}
function draw(){
  const day=p.days[selected];
  setMusic(day?('bgm' in day?day.bgm:p.bgm):null);
  const d=p.days[selected]||{title:tr('门还没开'),text:tr('我们 {date} 见。').replace('{date}',p.start)};
  $('#title').textContent=d.title;$('#text').textContent=d.text;
  $('#date').textContent=selected<0?'✦':'DAY '+(selected+1)+'  ·  '+(selected<today?tr('回看'):tr('最新'));
  room.querySelectorAll('.item').forEach(el=>el.remove());
  const [x,y]=d.at||[50,94];agent.hidden=selected<0||p.mascot===null;
  place(agent,{x,y,w:d.size||13,z:d.z??999});
  agent.onclick=()=>popup(p.title,d.whisper||d.text);
  for(const item of p.items){
    if(item.day>selected+1||selected+1>(item.until??Infinity))continue;
    const gift=item.gift&&item.gift.day<=selected+1?item.gift:null;
    const el=document.createElement(gift||item.note?'button':'div');
    const img=new Image();img.src=assetUrl(item.file||item.asset+'.webp');
    img.alt=item.name||window.catalog[item.asset]||tr('摆件');
    el.className=gift?'item gift':'item';el.append(img);place(el,item);
    if(el.tagName==='BUTTON')el.onclick=()=>popup(gift?.title||img.alt,gift?.text||item.note);
    room.append(el)
  }
  const timeline=$('nav[aria-label]');
  timeline.replaceChildren();
  p.days.forEach((day,i)=>{
    const b=document.createElement('button'),date=new Date(Date.parse(p.start)+86400000*i);
    b.disabled=i>today;b.textContent=(document.documentElement.lang==='en'?date.toLocaleDateString('en',{month:'short',day:'numeric',timeZone:'UTC'}):(date.getUTCMonth()+1)+'.'+date.getUTCDate())+(b.disabled?' 🔒':'');
    if(i===selected)b.setAttribute('aria-current','true');
    b.onclick=()=>{if(i<=latest()){selected=i;draw();timeline.children[i].focus({preventScroll:true})}};
    timeline.append(b)
  });
}
function sync(){if(today!==latest()){today=selected=latest();$('dialog').close();draw()}}
draw();setInterval(sync,30000);document.addEventListener('visibilitychange',sync);
$('.pan').scrollLeft=(room.clientWidth-$('.pan').clientWidth)/2;
