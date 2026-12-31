// 打包：页面 + 数和文案 + 模型 → 一个网页文件的全文。这里不碰文件，浏览器里也能用；读文件、写文件是 scripts/pack.mjs 的事。
// 画图的库（three.js）和字体不打进去，打开的时候从公共地址取。
// src：{ html: index.html 的全文, js: { look, paint, stage, main 四份脚本的全文 }, art, numbers, story, models: { 'bed.glb': 转成 base64 的一长串, … } }

// 几份脚本并成一段：每一份包进自己的一层，对外交出它导出的那几个名字；main 放最后、不包（它里面有等待）
function wrap(name, src) {
  const out = [];
  src = src.replace(/^import \* as THREE from 'three';\n/m, '').replace(/^import \{ GLTFLoader \} from 'three\/addons\/loaders\/GLTFLoader\.js';\n/m, '')
    .replace(/^import \{([^}]+)\} from '\.\/(\w+)\.js';\n/gm, (_, names, from) => `const {${names.replace(/(\w+) as (\w+)/g, '$1: $2')}} = __m.${from};\n`)
    .replace(/^export (const|let|function|async function) (\w+)/gm, (_, kind, id) => { out.push(id); return `${kind} ${id}`; });
  if (/^\s*(import|export) /m.test(src)) throw new Error(`${name}.js 里还有没认出来的 import / export`);
  return name === 'main' ? src : `__m.${name} = (() => {\n${src}\nreturn { ${out.join(', ')} };\n})();\n`;
}
const safe = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');      // 写进 <script> 里：尖括号要转一下，不然遇到 </script> 就断了

export function pack({ html, js, art, numbers, story, models }) {
  const code = `import * as THREE from 'three';\nimport { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';\nconst __m = {};\n${['look', 'paint', 'stage', 'main'].map((n) => wrap(n, js[n])).join('\n')}`;
  html = html.replace(/<meta name="description"[^>]*>\n<!-- 分享卡片[\s\S]*?<!-- \/分享卡片 -->\n/, '');      // 样例页开头那段分享卡片（标题、说明、封面图的地址）是给公开的样例页用的，各人自己的报告里不带
  html = html.replace(/<!-- 样例页的按钮[\s\S]*?<!-- \/样例页的按钮 -->\n/, '');      // 样例页右上角去仓库的按钮也不带
  const head = html.indexOf('<script type="importmap">'), tail = html.lastIndexOf('</body>'); if (head < 0 || tail < 0) throw new Error('index.html 的样子变了，找不到要换掉的那一段');
  let out = html.slice(0, html.lastIndexOf('<!--', head)) + `<script type="importmap">
{ "imports": { "three": "https://cdn.jsdelivr.net/npm/three@0.184.0/build/three.module.js", "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.184.0/examples/jsm/" } }
</script>
<script>window.__REPORT = ${safe({ numbers, story, art, models })};</script>
<script type="module">
${code.replace(/<\/script/g, '<\\/script')}
</script>
` + html.slice(tail);
  if (story.title) out = out.replace(/<title>[^<]*<\/title>/, `<title>${story.title.replace(/[<&]/g, '')}</title>`);
  return out;
}
// 这份文案要带哪几份模型：床和小物一定带；陪着的那位选了小云朵、小星芒就带吉祥物那一份；两位用到的小动物各带一只（一只一个文件，同一种只带一份；用的人不写是小兔）
const PETS = ['cat', 'dog', 'rabbit', 'bear', 'fox', 'hamster', 'sheep', 'koala', 'chick', 'penguin', 'frog', 'panda'];      // 和 js/stage.js 的 PETS 是同一份名单
export const modelsFor = (story) => { const ai = story.ai?.avatar, me = PETS.includes(story.user?.avatar) ? story.user.avatar : 'rabbit';
  return ['bed.glb', 'items.glb', ...(ai === 'codex' || ai === 'gemini' ? ['mascots.glb'] : []), ...[...new Set([me, ai].filter((x) => PETS.includes(x)))].map((x) => `pets/${x}.glb`)]; };
