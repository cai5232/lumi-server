// 打包：页面 + 这次的数和文案 + 模型 → 一个网页文件（<目录>/年度报告.html）。双击就能开，发给别人也是发这一个文件。
// 画图的库（three.js）和字体不打进去，打开的时候从公共地址取，所以看的时候要联网。
// 跑法：node scripts/pack.mjs --dir=<目录>        （先跑过 analyze 和 check）
import { readFileSync, writeFileSync } from 'node:fs';
import { DATA } from './lib.mjs';
import { pack, modelsFor } from '../core/pack.mjs';
const SITE = new URL('../', import.meta.url).pathname, read = (f) => readFileSync(SITE + f, 'utf8');
const story = JSON.parse(readFileSync(DATA + 'story.json', 'utf8')), numbers = JSON.parse(readFileSync(DATA + 'numbers.json', 'utf8'));
const html = pack({ html: read('index.html'), js: Object.fromEntries(['look', 'paint', 'stage', 'main'].map((n) => [n, read(`js/${n}.js`)])), art: JSON.parse(read('art.json')), numbers, story,
  models: Object.fromEntries(modelsFor(story).map((f) => [f, readFileSync(SITE + 'models/' + f).toString('base64')])) });
const outFile = DATA + '年度报告.html'; writeFileSync(outFile, html);
console.log(`打好了：${outFile}（${(Buffer.byteLength(html) / 1e6).toFixed(1)} MB，${story.screens.length} 页，陪着的那位是 ${story.ai?.avatar || 'clawd'}，用的人是 ${story.user?.avatar || 'rabbit'}）`);
