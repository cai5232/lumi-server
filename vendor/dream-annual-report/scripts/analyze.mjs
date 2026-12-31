// 算数：data/messages.jsonl → data/numbers.json（页面上所有的数都从这里来，一个都不手填）
// 分两半。前一半是谁的记录都有的：多少句、哪几天、几点、标点、表情、换过几个模型。
// 后一半是写文案的那位在 data/story.json 里点名要查的：怎么称呼、哪些话题、哪几个时期、哪些词——这些每一对都不一样，脚本里一个词都不写死。
// 所以要跑两回：先跑一遍 → 看着数（加 --peek 多打印一些）写 story.json → 再跑一遍，把它点名的也算进去 → node scripts/check.mjs 回查。
// 跑法：node scripts/analyze.mjs [--year=2026] [--peek]
import { writeFileSync, readFileSync } from 'node:fs';
import { load, DATA } from './lib.mjs';
import { analyze, peek } from '../core/analyze.mjs';

const tryIt = (f, d = null) => { try { return f(); } catch { return d; } };
const story = tryIt(() => JSON.parse(readFileSync(DATA + 'story.json', 'utf8')), {});
const rec = load({ year: process.argv.find((a) => a.startsWith('--year='))?.slice(7) || story.year });
if (!rec.user.length) { console.error(DATA + 'messages.jsonl 里没有用的人说的话'); process.exit(1); }
const N = analyze(rec, story);
writeFileSync(DATA + 'numbers.json', JSON.stringify(N, null, 1));
{ const { daily, ...b } = N.basics; console.log(JSON.stringify({ year: N.year, basics: b, bye: N.clock.bye.worst[0] && { ...N.clock.bye, worst: N.clock.bye.worst.map((w) => ({ ...w, ticks: w.ticks?.length })) }, cast: N.cast, repeat: { ...N.repeat, secs: N.repeat.secs?.length }, topics: N.topics, monthTop: N.monthTop, eras: N.eras, terms: Object.fromEntries(Object.entries(N.terms).map(([k, v]) => [k, v.rows])), say: N.say })); }

if (process.argv.includes('--peek')) console.log('\n' + peek(rec, N));
