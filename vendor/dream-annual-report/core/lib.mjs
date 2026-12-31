// 读统一格式的记录、几样小工具。这里的东西不碰文件、不认 Node，浏览器里也能用；从文件里读是 scripts/lib.mjs 的事。
// 格式的说明在 references/记录格式.md。

// 一句话是这样的一行：
// { "at": "2026-03-01T23:15:42+08:00", "who": "user", "text": "…", "kind": "image", "n": 2, "secs": 14, "model": "…", "chat": "…", "self": true }
//   at    必有。说这句话的时候，用的人手边的钟（年月日时分秒）加时区。「几点说的」按前半截算，后面的时区只用来排先后
//   who   必有。user 是用的人，ai 是陪着的那位
//   text  打的、说的字。app 自己加的注、按钮、系统提示，转换的时候就该去掉
//   kind  不写是字；image 图（n 几张）、sticker 表情包、voice 语音（secs 几秒）。图和语音可以同时带字
//   model 回这一句的是哪个模型（只有 ai 的话有）；chat 这句在哪个窗口里；self 这句是不是 ai 自己先开的口
// text：messages.jsonl 的全文。opt.year：报告做哪一年（不指定就取话最多的那一年）
export function parse(text, opt = {}) {
  const all = [], seen = new Set();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const m = JSON.parse(line), t = Date.parse(m.at); if (isNaN(t) || (m.who !== 'user' && m.who !== 'ai')) continue;
    const text = String(m.text ?? '').trim(), key = `${m.who}|${m.at}|${text.slice(0, 40)}`; if (seen.has(key)) continue; seen.add(key);      // 同一句只算一次
    const local = m.at.slice(0, 19).replace('T', ' ');
    all.push({ t, who: m.who, text, local, day: local.slice(0, 10), hour: +local.slice(11, 13), wd: new Date(Date.parse(m.at.slice(0, 19) + 'Z')).getUTCDay(),
      kind: m.kind || 'text', imgs: m.kind === 'image' ? m.n || 1 : 0, voice: m.kind === 'voice' ? +m.secs || 0 : null, model: m.model || '', chat: m.chat || '', self: !!m.self });
  }
  const years = {}; for (const m of all) inc(years, m.day.slice(0, 4));
  const year = String(opt.year || top(years, 1)[0]?.[0] || '');      // 报告做哪一年：不指定就取话最多的那一年
  const mine = all.filter((m) => m.day.startsWith(year)).sort((a, b) => a.t - b.t);
  return { year, user: mine.filter((m) => m.who === 'user'), ai: mine.filter((m) => m.who === 'ai') };
}

// 数字不算空白；emoji 算一个
export const chars = (s) => { let n = 0; for (const ch of s) if (!/\s/.test(ch)) n++; return n; };
export const count = (s, w) => s.split(w).length - 1;
export const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
export const top = (o, n = 20) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n);
export const flat = (s) => s.replace(/\s+/g, '');
// story 里引的一句原话 { who, at, text } 在记录里是哪一句：at 写到分钟或者秒都行（按开头对），字只要是那一句的一段
export const findQuote = (list, o) => list.find((m) => m.local.startsWith(o.at) && flat(m.text).includes(flat(o.text)));
export const quoteKey = (o) => `${o.who}|${o.at}|${[...flat(o.text)].slice(0, 12).join('')}`;
// 不往外带的话：太私密的原话不进候选。探针和捞素材都用它。只收意思明确的词——单个的常用字（蹭、硬、湿、性、阴……）会把「风蹭了我一下」「阴天」这种正常的话也滤掉，
// （让别的模型照任务书试写的时候，全年最好的一句就是这么被滤掉的）。剩下的分寸靠写文案的那位自己把握
export const PRIVATE = /做爱|高潮|自慰|肉棒|精液|内裤|阴茎|阴道|阴蒂|乳头|乳房|奶子|屁股|腿根|呻吟|娇喘|发情|调教|项圈|淫|屄|肏|操我|操你|操死|插进|插入|射了|射在|射进|湿了|好湿|硬了|好硬|撸|舔|裸体|全裸|色色|涩涩|没穿|脱光|小穴|勃起/;
