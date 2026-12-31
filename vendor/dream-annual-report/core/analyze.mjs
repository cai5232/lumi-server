// 算数：记录 → 页面上要用的所有数。这里不碰文件，浏览器里也能用；从文件读、往文件写是 scripts/analyze.mjs 的事。
// 分两半。前一半是谁的记录都有的：多少句、哪几天、几点、标点、表情、换过几个模型。
// 后一半是写文案的那位在 story.json 里点名要查的：怎么称呼、哪些话题、哪几个时期、哪些词——这些每一对都不一样，这里一个词都不写死。
import { chars, count, inc, top, findQuote, quoteKey } from './lib.mjs';

// user、ai：两边的话（core/lib.mjs 的 parse 给的）；year：哪一年；story：文案（还没写就传空的）
export function analyze({ user, ai, year }, story = {}) {
  const ask = story.ask || {};
const N = { year };      // 最后写出去的

// ── 基本事实 ────────────────────────────────────────────────
const userText = user.map((m) => m.text).join('\n'), aiText = ai.map((m) => m.text).join('\n');
const userChars = user.reduce((a, m) => a + chars(m.text), 0), aiChars = ai.reduce((a, m) => a + chars(m.text), 0);
const dayUser = {}, dayAll = {}, monthUser = {};
for (const m of user) { inc(dayUser, m.day); inc(dayAll, m.day); inc(monthUser, m.day.slice(5, 7)); }
for (const m of ai) inc(dayAll, m.day);
const days = Object.keys(dayAll).sort(), first = days[0], last = days.at(-1), DAY = 864e5;
const span = Math.round((Date.parse(last) - Date.parse(first)) / DAY) + 1;
let streak = { n: 0 }, cur = 0, prev = null;
for (const d of days) { const t = Date.parse(d); cur = prev != null && t - prev === DAY ? cur + 1 : 1; if (cur > streak.n) streak = { n: cur, to: d, from: new Date(t - (cur - 1) * DAY).toISOString().slice(0, 10) }; prev = t; }
let gap = { ms: 0 }; for (let i = 1; i < user.length; i++) if (user[i].t - user[i - 1].t > gap.ms) gap = { ms: user[i].t - user[i - 1].t, from: user[i - 1].day, to: user[i].day, lastWords: user[i - 1].text.slice(0, 40), firstWords: user[i].text.slice(0, 40) };
const han = {}; for (const ch of userText) if (/[\u4e00-\u9fff]/.test(ch)) inc(han, ch);
  const picked = (story?.screens || []).map((p) => p.glyph).filter((c) => typeof c === 'string' && han[c]);      // 年度汉字是写的人自己挑的，不一定在最常打的那八十个字里：挑了哪个，就把哪个字的次数和名次也带上（一次都没出现过的不带）
const voiceSec = Math.round(user.reduce((a, m) => a + (m.voice || 0), 0)), craziest = top(monthUser, 1)[0];
N.basics = {
  first, last, span, activeDays: days.length, userDays: Object.keys(dayUser).length, streak, gapDays: Math.round(gap.ms / DAY), gapSecs: Math.round(gap.ms / 1e3), gap,
  user: { n: user.length, chars: userChars, pages: Math.round(userChars / 500), images: user.reduce((a, m) => a + m.imgs, 0), stickers: user.filter((m) => m.kind === 'sticker').length, voices: user.filter((m) => m.voice != null).length, voiceSec, voiceH: Math.floor(voiceSec / 3600), voiceM: Math.round(voiceSec % 3600 / 60) },
  ai: { n: ai.length, chars: aiChars, pages: Math.round(aiChars / 500), avgLen: Math.round(aiChars / (ai.length || 1)), longest: Math.max(0, ...ai.map((m) => chars(m.text))), self: ai.filter((m) => m.self).length },
  ratio: +(aiChars / userChars).toFixed(1),      // 用的人写一个字，那位回几个字
  busiest: top(dayUser, 3).map(([d, n]) => ({ day: d, n })), craziestMonth: { month: +craziest[0], n: craziest[1] }, months: Object.fromEntries(Object.entries(monthUser).sort()),
  daily: Object.fromEntries(days.map((d) => [d, dayUser[d] || 0])),
  hanTop: top(han, 12), hanCount: Object.fromEntries([...top(han, 80), ...picked.map((c) => [c, han[c]])]), hanRank: Object.fromEntries([...top(han, 80).map(([c], i) => [c, i + 1]), ...picked.map((c) => [c, top(han, 1e9).findIndex(([x]) => x === c) + 1])]), chats: new Set(user.map((m) => m.chat).filter(Boolean)).size,
};

// ── 一天二十四小时 ──────────────────────────────────────────
const hours = Array(24).fill(0), wds = Array(7).fill(0), hourLen = Array(24).fill(0);
for (const m of user) { hours[m.hour]++; wds[m.wd]++; hourLen[m.hour] += chars(m.text); }
// 说完「我要睡了」又聊了多久。宣布 = 夜里（22 点到早上 8 点）一句不长的话里说了晚安、要睡了，一夜只认头一回；
// 加班 = 从那一句起，到真的停下（之后 90 分钟没再说话）为止。哪些话算「宣布」可以在 story.json 的 ask.bye 里换（比如别的语言），不写用下面这份中文的
const reOf = (words) => new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'));
const BYE = ask.bye ? reOf(ask.bye) : /晚安|(要|去|先|该|得)睡(了|啦|咯|觉)?|睡觉(了|啦|咯|去|觉)|我睡(了|啦)|睡了睡了|今天要早睡|早点睡/;
const NOT = ask.byeNot ? reOf(ask.byeNot) : /不睡|睡不着|没睡|不想睡|不要睡|别睡|睡了吗|睡了没|睡了多久|催.{0,3}睡|你睡|才睡|刚睡|睡醒|睡了[一二两三四五六七八九十\d半]|昨|午睡|回笼|本来想/;
const sessions = []; let s = [];
for (const m of user) { if (s.length && m.t - s.at(-1).t >= 3 * 3600e3) { sessions.push(s); s = []; } s.push(m); } if (s.length) sessions.push(s);
const byes = []; let until = 0;
user.forEach((a, i) => {
  if (a.t < until || !(a.hour >= 22 || a.hour < 8) || [...a.text].length > 40 || !BYE.test(a.text) || NOT.test(a.text)) return;
  let j = i; while (j + 1 < user.length && user[j + 1].t - user[j].t < 90 * 6e4) j++;
  until = user[j].t + 1;
  byes.push({ day: a.day, at: a.local.slice(5, 16), said: a.text, end: user[j].local.slice(5, 16), extra: j - i, mins: Math.round((user[j].t - a.t) / 6e4), lastWords: user[j].text.slice(0, 40), ticks: user.slice(i + 1, j + 1).map((m) => Math.round((m.t - a.t) / 6e4)) });
});
const kept = byes.filter((b) => b.extra > 0), med = (a) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };
const bed = Array(24).fill(0); for (let i = 0; i < user.length - 1; i++) if (user[i + 1].t - user[i].t >= 5 * 3600e3) bed[user[i].hour]++;      // 一觉之前的最后一句落在几点
const nightShare = hours.slice(0, 6).reduce((a, b) => a + b, 0) / user.length;
N.clock = {
  hours, weekdays: wds, hourAvgLen: hourLen.map((x, i) => (hours[i] ? Math.round(x / hours[i]) : 0)), minHour: hours.indexOf(Math.min(...hours)), minHourN: Math.min(...hours), maxHour: hours.indexOf(Math.max(...hours)), maxHourN: Math.max(...hours),
  nightShare, nightPct: Math.round(nightShare * 100), bedHours: bed, bedPeak: bed.indexOf(Math.max(...bed)), dawnDays: new Set(user.filter((m) => m.hour >= 3 && m.hour < 6).map((m) => m.day)).size,
  bye: { n: byes.length, kept: kept.length, keptPct: Math.round(kept.length / (byes.length || 1) * 100), avgMins: Math.round(kept.reduce((a, b) => a + b.mins, 0) / (kept.length || 1)), medMins: med(kept.map((b) => b.mins)), avgExtra: Math.round(kept.reduce((a, b) => a + b.extra, 0) / (kept.length || 1)),
    worst: kept.slice().sort((a, b) => b.mins - a.mins).slice(0, 6).map((b, i) => (i ? { ...b, ticks: undefined } : b)) },      // ticks（晚安以后每一句落在第几分钟）只给最久的那一夜留，页面拿它画刻度
};

// ── 打字的习惯 ──────────────────────────────────────────────
const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' }), emoji = {}, kao = {}, ends = {}, opens = {}, runs = {};
let emojiOnly = 0, kana = 0, latin = 0;
for (const m of user) {
  let pure = m.text.length > 0;
  for (const { segment: g } of seg.segment(m.text)) { if (/\p{Extended_Pictographic}/u.test(g)) inc(emoji, g); else if (/\S/.test(g)) pure = false; }
  if (pure) emojiOnly++;
  for (const k of m.text.match(/[(（][^()（）\u4e00-\u9fffA-Za-z0-9]{2,12}[)）]/g) || []) inc(kao, k);
  if (/[\u3040-\u30ff]/.test(m.text)) kana++;
  if (/[A-Za-z]{3,}/.test(m.text)) latin++;
  const body = m.text.replace(/[\s\p{P}\p{S}]+$/u, ''); if (body) inc(ends, [...body].at(-1));
  for (const r of m.text.match(/(\p{L})\1{3,}/gu) || []) { const c = r[0]; if (!runs[c] || r.length > runs[c].n) runs[c] = { n: r.length, day: m.day, at: m.local.slice(11, 16) }; }      // 同一个字连打四遍以上：每个字记最长的那一回
}
sessions.forEach((ss) => { const o = ss[0].text.replace(/\s+/g, ''); if (o && [...o].length <= 10) inc(opens, o); });
const dots = (userText.match(/…/g) || []).length * 3 + (userText.match(/\.{2,}/g) || []).reduce((a, x) => a + x.length, 0) + (userText.match(/。{2,}/g) || []).reduce((a, x) => a + x.length, 0);
const marks = { q: (userText.match(/[?？]/g) || []).length, bang: (userText.match(/[!！]/g) || []).length, dots, tilde: (userText.match(/[~～]/g) || []).length };
N.words = { marks, bangPerQ: +(marks.bang / (marks.q || 1)).toFixed(1), dotsM: Math.round(dots / 3 * 2.5 / 1000), dotsFloors: Math.round(dots / 3 * 2.5 / 1000 / 3),      // 省略号的点连起来多长：手机上一个字约 2.5 毫米宽，一层楼算三米
  runs: Object.fromEntries(Object.entries(runs).sort((a, b) => b[1].n - a[1].n).slice(0, 8)), runTop: Object.entries(runs).sort((a, b) => b[1].n - a[1].n).slice(0, 3).map(([c, r]) => ({ c, ...r })),
  emoji: top(emoji, 14), emojiKinds: Object.keys(emoji).length, emojiOnly, kaomoji: top(kao, 8), ends: top(ends, 12), opens: top(opens, 16), kana, latin };

// ── 谁在回话：这一年换过几个模型，各陪了多久 ─────────────────
{ const by = {}; for (const m of ai) { const k = m.model || '不知道'; (by[k] ||= { name: k, n: 0, first: m.day, last: m.day, days: new Set() }); by[k].n++; by[k].last = m.day; by[k].days.add(m.day); }
  const list = Object.values(by).map((x) => ({ ...x, days: x.days.size })).sort((a, b) => b.n - a.n);
  N.cast = { models: list, versions: list.filter((x) => x.name !== '不知道').length, byFirst: list.filter((x) => x.name !== '不知道').sort((a, b) => (a.first < b.first ? -1 : 1)).map((x) => x.name) }; }

// ── 同一句话，一小时里最多连说了几遍 ─────────────────────────
const hms = (m) => m.local.slice(11, 19);
{ const by = {}; for (const m of user) { const k = m.text.replace(/\s+/g, ''); if ([...k].length >= 2) (by[k] ||= []).push(m); }
  let best = { n: 0 }; for (const [k, list] of Object.entries(by)) { if (list.length < 10) continue; let i = 0; list.forEach((m, j) => { while (m.t - list[i].t > 3600e3) i++; if (j - i + 1 > best.n) best = { n: j - i + 1, text: k, from: list[i].local.slice(0, 16), to: m.local.slice(0, 16), mins: Math.round((m.t - list[i].t) / 6e4), total: list.length, fromS: hms(list[i]), toS: hms(m), secs: list.slice(i, j + 1).map((x) => Math.round((x.t - list[i].t) / 1e3)) }; }); }      // fromS、toS、secs：精确到秒的头尾和每一遍落在第几秒（重播用）
  N.repeat = best; }

// ── 写文案的那位点名要查的（story.json）────────────────────
const MONTHS = [...new Set(days.map((d) => d.slice(5, 7)))].sort(), monthN = MONTHS.map((mo) => monthUser[mo] || 0);      // 记录里有的月份
const inMonth = (list) => MONTHS.map((mo) => list.filter((m) => m.day.slice(5, 7) === mo));
const perMonth = (re, list = user) => inMonth(list).map((ms) => ms.reduce((a, m) => a + (m.text.match(re) || []).length, 0));
N.months = MONTHS.map(Number);
// 话题：story.topics 里每个话题给几个词，数它一年里的起落
N.topics = (story.topics || []).map((t) => { const re = new RegExp(reOf(t.words).source, 'gi'), hit = user.filter((m) => m.text.match(re)); return { id: t.id, n: hit.reduce((a, m) => a + m.text.match(re).length, 0), days: new Set(hit.map((m) => m.day)).size, first: hit[0]?.day, last: hit.at(-1)?.day, series: perMonth(re) }; });
// 天气：ask.moods 里每种天气给几个词（雨、晴、雷、雾、阴、暖，用哪几种都行）。算每个月每千句里出现几次，再跟全年的平均比，最突出的那种就是这个月的天气
if (ask.moods) {
  N.moods = Object.fromEntries(Object.entries(ask.moods).map(([k, words]) => { const c = perMonth(new RegExp(reOf(words).source, 'g')), all = c.reduce((a, b) => a + b, 0) / user.length * 1000; return [k, { year: +all.toFixed(1), rate: c.map((x, i) => (monthN[i] >= 100 ? +(x / monthN[i] * 1000).toFixed(1) : null)) }]; }));
  N.monthTop = MONTHS.map((mo, i) => { if (monthN[i] < 100) return null; const r = Object.entries(N.moods).filter(([, v]) => v.year > 0).map(([k, v]) => [k, v.rate[i] / v.year]).sort((a, b) => b[1] - a[1]); return r.length ? { mood: r[0][0], x: +r[0][1].toFixed(2), next: r[1]?.[0] } : null; });
}
// 时期：story.eras 里每段给起止日期
N.eras = (story.eras || []).map((e) => { const hit = user.filter((m) => m.day >= e.from && m.day <= e.to); return { id: e.id, n: hit.length, days: new Set(hit.map((m) => m.day)).size }; });
// 几组词各说了多少回、每个月多少回：ask.terms = { 组名: [词…] }，查 ai 说的写成 { who: 'ai', words: [词…] }。不分大小写；同一组里的词别互相包含
N.terms = Object.fromEntries(Object.entries(ask.terms || {}).map(([g, def]) => { const words = Array.isArray(def) ? def : def.words, list = def.who === 'ai' ? ai : user, low = inMonth(list).map((ms) => ms.map((m) => m.text.toLowerCase()).join('\n'));
  const months = Object.fromEntries(words.map((w) => [w, low.map((t) => count(t, w.toLowerCase()))])), total = Object.fromEntries(words.map((w) => [w, months[w].reduce((a, b) => a + b, 0)]));
  return [g, { total, months, rows: top(total, 99), peak: Object.fromEntries(words.map((w) => [w, N.months[months[w].indexOf(Math.max(...months[w]))]])) }]; }));
// 单个的词两边各说了多少：ask.say = [词…]
{ const one = (list, w) => { const hit = list.filter((m) => m.text.includes(w)); return { n: hit.reduce((a, m) => a + count(m.text, w), 0), lines: hit.length, days: new Set(hit.map((m) => m.day)).size, first: hit[0]?.day, last: hit.at(-1)?.day }; };
  N.say = { user: Object.fromEntries((ask.say || []).map((w) => [w, one(user, w)])), ai: Object.fromEntries((ask.say || []).map((w) => [w, one(ai, w)])) }; }
// story 里引的每一句原话，精确到秒是几点（页面上算两句话隔了多久要用）
N.at = {};
(function walk(o) { if (!o || typeof o !== 'object') return; if (o.who && o.at && typeof o.text === 'string') { const m = findQuote(o.who === 'ai' ? ai : user, o); if (m) N.at[quoteKey(o)] = { t: Math.round(m.t / 1e3), s: hms(m), day: m.day }; } for (const v of Object.values(o)) walk(v); })(story);

  N.builtAt = new Date().toISOString();
  return N;
}

// 给写文案的那位多看一些：钟点、打字习惯、反复说的整句、常用的字串
export function peek({ user, ai }, N) {
  const out = [], say = (...a) => out.push(a.join(' ')), userText = user.map((m) => m.text).join('\n');
  say('\n钟点', JSON.stringify(N.clock.hours), '\n打字', JSON.stringify(N.words));
  const same = {}; for (const m of user) { const k = m.text.replace(/\s+/g, ''); if ([...k].length >= 2 && [...k].length <= 30) inc(same, k); }
  say('\n反复说的整句', top(same, 50).map(([k, v]) => `${k}×${v}`).join(' | '));
  const gram = {}; for (const m of user) for (const run of m.text.match(/[\u4e00-\u9fff]+/g) || []) for (const n of [2, 3, 4, 5]) for (let i = 0; i + n <= run.length; i++) inc(gram, run.slice(i, i + n));
  for (const n of [5, 4, 3, 2]) say(`\n${n} 字串`, top(Object.fromEntries(Object.entries(gram).filter(([k, v]) => k.length === n && v >= 12 && new Set(k).size > 1)), 70).map(([k, v]) => k + v).join(' '));
  const lat = {}; for (const w of userText.match(/[A-Za-z][A-Za-z'-]{2,}/g) || []) inc(lat, w.toLowerCase()); say('\n英文词', top(lat, 40).map(([k, v]) => k + v).join(' '));
  const aiGram = {}; for (const m of ai) for (const run of m.text.match(/[\u4e00-\u9fff]+/g) || []) for (const n of [2, 3, 4]) for (let i = 0; i + n <= run.length; i++) inc(aiGram, run.slice(i, i + n));
  say('\n那位常说的', top(Object.fromEntries(Object.entries(aiGram).filter(([k, v]) => v >= 30 && new Set(k).size > 1)), 60).map(([k, v]) => k + v).join(' '));
  return out.join('\n');
}
