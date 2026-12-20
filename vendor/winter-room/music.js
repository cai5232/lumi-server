window.tr ??= text=>text;
(()=>{
const music=document.createElement('section');
music.className='music';
music.innerHTML='<button class="listen">▶ 播放</button><div><b></b><small></small></div><button class="mute">静音</button>';
document.querySelector('header').after(music);window.translateUI?.(music);
const listen=music.querySelector('.listen'),mute=music.querySelector('.mute');
let ctx,level,source,track,playing=false,quiet=false;
const resolveScore=v=>typeof v==='string'?window.scores[v]:v;
function stop(){
  if(source){source.stop();source.disconnect();source=null}
  playing=false;listen.textContent=tr('▶ 播放')
}
async function play(){
  try{
    if(!ctx){
      ctx=new (window.AudioContext||window.webkitAudioContext)();
      level=ctx.createGain();level.connect(ctx.destination)
    }
    level.gain.value=quiet?0:.32;
    const resume=ctx.resume();
    const pcm=compose(track),buf=ctx.createBuffer(1,pcm.length,24000);
    buf.getChannelData(0).set(pcm);
    const node=ctx.createBufferSource();node.buffer=buf;node.loop=true;
    node.connect(level);source=node;playing=true;listen.textContent=tr('■ 停止');
    await resume;if(source===node)node.start()
  }catch(e){stop();music.querySelector('small').textContent=tr('播放失败 · ')+(document.documentElement.lang.startsWith('zh')?e.message:'♫')}
}
window.setMusic=function setMusic(value){
  const next=resolveScore(value);
  music.hidden=!next;
  if(track===next)return;
  const again=playing;stop();track=next;
  if(!track)return;
  music.querySelector('b').textContent='♫  '+track.title;
  music.querySelector('small').textContent=track.style||tr('小机原创');
  if(again)play()
}
listen.onclick=()=>playing?stop():play();
mute.onclick=()=>{
  quiet=!quiet;mute.textContent=quiet?tr('取消静音'):tr('静音');
  if(level)level.gain.setTargetAtTime(quiet?0:.32,ctx.currentTime,.018)
};
if(document.querySelector('#collection')){
  const list=document.createElement('nav');list.className='tracks';music.after(list);
  for(const score of Object.values(window.scores)){
    const btn=document.createElement('button');btn.textContent=tr('试听 · ')+score.title;
    btn.onclick=()=>{window.setMusic(score);if(!playing)play()};list.append(btn)
  }
}
})();
