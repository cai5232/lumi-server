// Sample-accurate looping, including reverb tails across the bar line.
function compose(score, rate=24000){
  const {chords, melody, beats=4, bpm=80, swing=0, voice='bell', rhythm='drift'}=score;
  if(![3,4].includes(beats)||!(bpm>=45&&bpm<=160)||!(swing>=0&&swing<=.3)||
     !chords.length||chords.length>32||chords.length!==melody.length||
     !['keys','bell','chime'].includes(voice)||!['soul','waltz','drift'].includes(rhythm))throw Error('检查速度、拍号、音色或小节数');
  const beat=60/bpm,N=Math.round(rate*beat*beats*chords.length),out=new Float32Array(N);
  let seed=123;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  function hz(note){
    const m=/^([A-G])([#b]?)([2-6])$/.exec(note);
    if(!m)throw Error('音名错误 '+note);
    return 440*2**((12*(+m[3]-4)+'C D EF G A B'.indexOf(m[1])-9+(m[2]==='#'?1:m[2]?-1:0))/12)
  }
  function tone(t,key,d,g,kind){
    const start=Math.round(t*rate*beat), len=d*beat, w=2*Math.PI*hz(key);
    const pad=kind==='pad',bass=kind==='bass',metal=kind==='bell'||kind==='chime';
    const release=pad?.85:metal?.68:.22,attack=pad?.21:metal?.007:.014;
    for(let j=0;j<(len+release)*rate;j++){
      const s=j/rate,p=w*s;
      let sample=Math.sin(p);
      if(metal)sample+=.37*Math.sin(p*2.006)*Math.exp(-4*s)+.16*Math.sin(p*3.99)*Math.exp(-8*s);
      else if(pad)sample=.6*sample+.4*Math.sin(p*1.003);
      else sample+=.22*Math.sin(2*p)*Math.exp(-3*s)+.075*Math.sin(3*p)*Math.exp(-5*s);
      const env=Math.min(1,s/attack)*Math.exp(-s*(pad?.24:bass?1:metal?2.5:1.7))*Math.max(0,1-Math.max(0,s-len)/release)**2;
      out[(start+j)%N]+=g*sample*env
    }
  }
  function drum(t,kick,g){
    const start=Math.round(t*beat*rate);
    let prev=0;
    for(let j=0;j<rate*.32;j++){
      const s=j/rate,r=random()-.5;
      const v=kick?Math.sin(320*s+11*(1-Math.exp(-38*s)))*Math.exp(-15*s):(r-prev)*Math.exp(-32*s);
      out[(start+j)%N]+=g*v*Math.min(1,s*800);prev=r
    }
  }
  chords.forEach((row,i)=>{
    const [root,...notes]=row.trim().split(/\s+/),t=i*beats;
    if(!notes.length||notes.length>6)throw Error('检查第 '+(i+1)+' 小节和弦');
    tone(t,root,beats*.76,.21,'bass');
    notes.forEach((n,k)=>{
      if(rhythm==='waltz'){
        tone(t+1+k*.014,n,.55,.068,'keys');tone(t+2+k*.014,n,.52,.051,'keys')
      }else if(rhythm==='soul'){
        tone(t+.035*k,n,1.65,.085,'keys');tone(t+2.62+.022*k,n,.92,.065,'keys')
      }else tone(t+.08*k,n,beats-.25,.067,'pad')
    });
    if(rhythm==='soul'){
      drum(t,true,.23);drum(t+2.58,true,.15);
      drum(t+1,false,.09);drum(t+3,false,.1);
      for(let k=0;k<beats;k++)drum(t+k+.5+swing/2,false,.034)
    }
    if(rhythm==='waltz')for(let k=0;k<beats;k++)drum(t+k,false,.035);
    const line=melody[i].trim().split(/\s+/);
    if(line.length!==beats*2||line[0]==='-')throw Error('检查第 '+(i+1)+' 小节节拍');
    line.forEach((n,j)=>{
      if(n==='.'||n==='-')return;
      let end=j+1;while(line[end]==='-')end++;
      const offset=j%2*swing/2;
      tone(t+j/2+offset,n,(end-j)/2-offset,voice==='keys'?.21:.158,voice);
      if(voice==='chime')tone(t+j/2+offset+.024,n,.95,.054,'pad')
    })
  });
  const dry=out.slice();
  for(const [delay,gain] of [[.053,.13],[.089,.08],[beat*.75,.14],[beat*1.5,.065]]){
    const shift=Math.round(rate*delay);
    for(let i=0;i<N;i++)out[(i+shift)%N]+=gain*dry[i]
  }
  let peak=.001;for(const v of out)peak=Math.max(peak,Math.abs(v));
  for(let i=0;i<N;i++)out[i]*=.75/peak;
  return out
}
