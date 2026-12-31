// ChatGPT 的导出 → 统一格式。导出：ChatGPT 设置 → 数据管理 → 导出数据，邮件里的压缩包解开，里面有一个 conversations.json
// 跑法：node scripts/adapters/chatgpt.mjs 路径/conversations.json --tz=Asia/Shanghai > data/messages.jsonl
//
// · 导出里的钟点是世界时，没记用的人当时在哪儿，所以要告诉它一个时区（--tz，写「洲/城市」那种名字；不写就按这台电脑的）。
//   出远门的那几天钟点会差出几个小时，这种导出里补不回来。
// · 一个窗口里重新生成过的回答、改过再发的话，导出里都留着（一棵树）；这里只收现在窗口里看得见的那一条线。
// · 系统提示、工具调用、思考过程不收；图只数张数。
// ⚠ 这个脚本是照我知道的导出文件的样子写的，只拿 sample/ 里编的那份假导出跑过，还没拿真的导出验过。
import { readFileSync } from 'node:fs';
import { fromChatGPT } from '../../core/chatgpt.mjs';
const args = process.argv.slice(2), file = args.find((a) => !a.startsWith('--')), tz = args.find((a) => a.startsWith('--tz='))?.slice(5) || Intl.DateTimeFormat().resolvedOptions().timeZone;
if (!file) { console.error('用法：node scripts/adapters/chatgpt.mjs conversations.json --tz=Asia/Shanghai > <目录>/messages.jsonl'); process.exit(1); }
const list = fromChatGPT(JSON.parse(readFileSync(file, 'utf8')), tz);
for (const m of list) console.log(JSON.stringify(m));
console.error(`转了 ${list.length} 句，时区按 ${tz}`);
