// 给写文案的那位用的探针：某个词这一年是怎么出现的（哪几个月、头一回、最后一回、几句原话）
// 跑法：node scripts/probe.mjs --dir=<目录> 词1 词2 …        加 --ai 查陪着的那位说的；--n=5 每个词多看几句
import { load } from './lib.mjs';
import { probe } from '../core/probe.mjs';
const args = process.argv.slice(2), words = args.filter((a) => !a.startsWith('--')), K = +(args.find((a) => a.startsWith('--n='))?.slice(4) || 3);
console.log(probe(load()[args.includes('--ai') ? 'ai' : 'user'], words, K));
