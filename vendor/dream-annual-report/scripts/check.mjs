// 回查：story.json 里每一句带 who / at / text 的原话，回记录里找；每一个 {花括号} 回 numbers.json 里找；每种页面要的数在不在。有一处对不上就报错退出。
// 写文案的那位（不管是哪个模型）写完、改完都跑一遍：查不到的原话就是记错了或者编的，不能上页面。
// 跑法：node scripts/check.mjs          （先跑过 node scripts/analyze.mjs，数才是新的）
import { readFileSync } from 'node:fs';
import { load, DATA } from './lib.mjs';
import { check } from '../core/check.mjs';
const story = JSON.parse(readFileSync(DATA + 'story.json', 'utf8')), N = JSON.parse(readFileSync(DATA + 'numbers.json', 'utf8')), ART = JSON.parse(readFileSync(new URL('../art.json', import.meta.url), 'utf8'));
const r = check(story, N, load({ year: story.year }), ART);
for (const msg of r.bad) console.log('✗ ' + msg);
console.log(r.bad.length ? `有 ${r.bad.length} 处对不上` : `都对得上：原话 ${r.quotes} 句、数字 ${r.slots} 处、${r.pages} 页`);
process.exit(r.bad.length ? 1 : 0);
