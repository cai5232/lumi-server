import {readFileSync} from 'node:fs';
const three=readFileSync(new URL('../vendor/dream-annual-report/three-bundle.js',import.meta.url),'utf8').replace(/<\/script/gi,'<\\/script');
const recovery=`<script>
(function(){
 let failed=false;
 function fallback(){
  const veil=document.getElementById('veil');
  if(failed||!veil||veil.classList.contains('off'))return;
  failed=true;
  const report=window.__REPORT||{}, screens=report.story?.screens||[], numbers=report.numbers||{};
  const panel=document.createElement('section');
  panel.style.cssText='position:fixed;inset:0;z-index:2147483647;overflow:auto;background:#fff3f6;color:#48333e;padding:28px;box-sizing:border-box;font:17px system-ui';
  let i=0;
  const resolve=s=>String(s||'').replace(/\\{([^{}|]+)(?:\\|\\w+)?\\}/g,(all,path)=>{let v=path.split('.').reduce((o,k)=>o?.[k],numbers);return v==null?all:String(v)});
  function draw(){
   panel.replaceChildren();
   const note=document.createElement('small');note.textContent='当前设备无法加载 3D 场景，已切换为文字阅读。';panel.append(note);
   const title=document.createElement('h1');title.textContent=report.story?.title||'梦里的年度报告';panel.append(title);
   const page=screens[i]||{};
   for(const value of [page.title,page.head,page.cap,page.text,page.body,page.sub]){
    if(typeof value!=='string'||!value)continue;
    const p=document.createElement('p');p.textContent=resolve(value);panel.append(p);
   }
   for(const [label,delta] of [['上一页',-1],['下一页',1]]){
    const b=document.createElement('button');b.textContent=label;b.disabled=i+delta<0||i+delta>=screens.length;
    b.style.cssText='padding:12px 20px;border:0;border-radius:20px;margin:8px;background:#e8c8d6;color:#48333e';
    b.onclick=()=>{i+=delta;draw()};panel.append(b);
   }
   const count=document.createElement('p');count.textContent=(i+1)+' / '+screens.length;panel.append(count);
  }
  document.body.append(panel);draw();
 }
 window.addEventListener('error',fallback,true);
 window.addEventListener('unhandledrejection',fallback);
 setTimeout(fallback,15000);
})();
</script>`;

// Also applied when serving reports generated before the bundled renderer existed.
export function makeAnnualReportReadable(html){
 // Older published reports may contain a plain string where a quote object
 // was expected. Adapt the renderer without changing the saved report data.
 if(!html.includes("for (const page of S.screens || []) if (typeof page.quote === 'string')")){
  html=html.replace('const AVA = ',()=>`for (const page of S.screens || []) if (typeof page.quote === 'string') page.quote = { text: page.quote, who: '', at: '' };\nconst AVA = `);
  html=html.replace("const md = (s) => ui('date',","const md = (s) => s ? ui('date',");
  html=html.replace("const md = (s) => s ? ui('date', { m: +s.slice(5, 7), d: +s.slice(8, 10) });","const md = (s) => s ? ui('date', { m: +s.slice(5, 7), d: +s.slice(8, 10) }) : '';");
 }
 if(html.includes('window.LumiThree')||html.includes('/* lumi bundled renderer */'))return html;
 const imports="import * as THREE from 'three';"+String.fromCharCode(10)+"import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';";
 if(!html.includes(imports))return html;
 html=html.replace(/<script type="importmap">[\s\S]*?<\/script>/i,'');
 html=html.replace(/<link\b[^>]*href=["']https:\/\/cdn\.jsdelivr\.net\/npm\/@chinese-fonts\/[^>]*>/gi,'');
 html=html.replace(imports,"const THREE = LumiThree.THREE; const GLTFLoader = LumiThree.GLTFLoader;");
 // A replacement callback preserves literal dollar sequences in the bundle.
 return html.replace('<script type="module">',()=>`<script>/* lumi bundled renderer */\n${three}\n</script>\n${recovery}\n<script type="module">`);
}
