// 从文件里读记录。算数、回查、探针都从这里拿——哪个 app 自己的存盘格式这里都不认，
// 那是 scripts/adapters/ 里转换脚本的事（一种来源一个脚本，把它转成统一格式）。真正干活的在 core/lib.mjs。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { homedir } from 'node:os';
import { parse } from '../core/lib.mjs';
export * from '../core/lib.mjs';
// 这次报告的工作目录（messages.jsonl、story.json、numbers.json 都在里面）：命令后面写 --dir=路径；不写就是这个文件夹里自带的样例 data/
const dirArg = process.argv.find((a) => a.startsWith('--dir='))?.slice(6) || process.env.REPORT_DIR;
export const DATA = (dirArg ? resolve(dirArg.replace(/^~(?=\/|$)/, homedir())) : new URL('../data', import.meta.url).pathname) + '/';
export const load = (opt = {}) => parse(readFileSync(opt.file || DATA + 'messages.jsonl', 'utf8'), opt);
