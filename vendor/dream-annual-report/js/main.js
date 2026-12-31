// 年度报告（通用版）：一页一页翻。数在 data/numbers.json（scripts/analyze.mjs 算的），每一页写什么、配哪些小物在 data/story.json；这里只管把它们排出来、接手势。
// 这里不认任何人——两位叫什么、用哪个小像、怎么称呼、哪句话复读过，全从 story 和 numbers 里读。
// 舞台（床、泡泡、小物）在 stage.js。
import { makeStage, LOOK, K as LOOKK, PETS } from './stage.js';
document.documentElement.classList.add('look' + LOOK); if (LOOK >= 3) document.documentElement.classList.add('mac'); if (LOOKK.css) { document.documentElement.classList.add('pal'); for (const [k, v] of Object.entries(LOOKK.css)) document.documentElement.style.setProperty('--' + k, v); }      // 整套换的配色（6 以后）：页面上的颜色从色表里填进样式变量
document.documentElement.style.setProperty('--paper', LOOKK.paper); document.querySelector('meta[name=theme-color]').content = LOOKK.paper;      // 用哪一套颜色（stage.js 的 LOOKS：1 最早的、2 去过脏的、3 马卡龙、4 蓝也马卡龙、5 蓝放回原来的深蓝），html 上挂 look1…look5；3 以后的另挂一个 mac（共用的样式认它）

const Q = new URLSearchParams(location.search), STILL = Q.has('still'), VER = document.documentElement.dataset.v;
const $ = (s, el = document) => el.querySelector(s), esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const EMB = window.__REPORT;      // 打包成一个文件的时候，数、文案、小插画的摆法都直接写在页面里
const [N, S, ART] = EMB ? [EMB.numbers, EMB.story, EMB.art] : await Promise.all(['data/numbers', 'data/story', 'art'].map((f) => fetch(`${f}.json?v=${VER}`).then((r) => r.json())));
for (const page of S.screens || []) if (typeof page.quote === 'string') page.quote = { text: page.quote, who: '', at: '' };
const AVA = { user: [Q.get('user'), S.user?.avatar].find((x) => PETS.includes(x)) || 'rabbit', ai: [Q.get('ai'), S.ai?.avatar].find((x) => ['clawd', 'codex', 'gemini', ...PETS].includes(x)) || 'clawd' };      // 两位各用哪个小像。陪着的那位：clawd / codex（小云朵）/ gemini（小星芒），或者一只小动物；用的人：一只小动物（名单在 stage.js 的 PETS，不写是小兔）。地址里写 ?ai=codex、?user=cat 临时换一个看看
if (S.title) document.title = S.title;
// 页面自己写的那些字（不是文案）都收在这儿：换一种语言，在 story.json 里写 ui: { … } 盖掉对应的几条就行。花括号是现填的
const UI = { date: '{m} 月 {d} 日', month: '{m} 月', hourAt: '{h} 点', day: '天', hour: '小时', min: '分', sec: '秒', msg: '句', noMsg: '没有话', calKey: '一格是一天', orMore: '以上', midnight: '零点到六点',
  mention: '提到 {n} 次，{d} 天', times: '次', topicsFoot: '横着是 {a} 月到 {b} 月；每一行按它自己最多的那个月画满。点柱子看数。', peak: '「{name}」{m} 月最多，{n} {unit}', dot: '一颗 ＝ {n} 个', dots: '颗', flipped: '翻开了 {n} / {all}', medal: '奖', repeatUnit: '遍', loading: '翻账本', ...S.ui };
const ui = (k, o = {}) => String(UI[k]).replace(/\{(\w+)\}/g, (_, x) => o[x] ?? '');
{ const v = document.querySelector('#veil'); if (v) v.textContent = UI.loading; }
const who = (n) => (n === 'clawd' || n === 'codex' || n === 'gemini' ? 'ai' : n);      // 画里的两位写 ai / user（舞台上站着的两位就叫这两个名字）；老写法里的 clawd 也认
const HUE = { user: Q.get('uhue') ?? S.user?.hue, ai: Q.get('ahue') ?? S.ai?.hue, quilt: Q.get('quilt') ?? S.quilt };      // 换色相（不写就是原来的颜色）：两位的小动物、被子。地址里写 ?uhue=220&ahue=30&quilt=330 临时换着看
// 每页的小插画：story 里写 art: 现成款的名字，就把 art.json 里那一款的摆法接过来；页面自己写了的以页面为准
S.screens = S.screens.map((p) => { const { says, fits, ...a } = ART[p.art] || {}; return { ...a, ...p }; });

// ── 填数：{a.b.c} 去 numbers.json 里取；{a.b|wan} 这样的再换个写法 ──
const get = (path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), { ...N, year: S.year });
const comma = (v) => (typeof v === 'number' && Number.isInteger(v) ? v.toLocaleString('en-US') : String(v));
const md = (s) => s ? ui('date', { m: +s.slice(5, 7), d: +s.slice(8, 10) }) : '';
const FMT = {
  wan: (n) => { const w = n / 1e4; return w >= 100 ? Math.round(w).toLocaleString('en-US') : w.toFixed(1); },      // 万
  date: (s) => md(String(s)), hm: (s) => String(s).slice(-5), mdhm: (s) => `${md(String(s))} ${String(s).slice(-5)}`,
};
const F = (s) => String(s ?? '').replace(/\{([^{}|]+)(?:\|(\w+))?\}/g, (_, p, f) => { const v = get(p); return v == null ? '？' : f ? FMT[f](v) : comma(v); });
const T = (s) => esc(F(s));
// 排行榜按数从多到少排好再画（写文案的那位点名让算的那些数，它自己写的时候还看不到，先后可能写反）；那一页写了 sort: false 就照它写的顺序
for (const p of S.screens) if (p.type === 'list' && p.sort !== false && Array.isArray(p.rows)) { const v = p.rows.map((r) => +F(r[1]).replace(/,/g, ''));
  if (v.every(Number.isFinite)) { const order = v.map((_, i) => i).sort((x, y) => v[y] - v[x]); p.rows = order.map((i) => p.rows[i]); if (p.icons?.length === v.length) p.icons = order.map((i) => p.icons[i]); } }

// ── 零件 ──
const st = (name, cls = '') => (name ? `<img class="st ${cls}" data-st="${who(name)}" alt="">` : '');      // 一张小贴纸：舞台把那样东西拍成小图以后填进来
const lead = (s) => `<p class="lead a"><span class="mk">${T(s)}</span></p>`;      // 每页的题目，底下划一道荧光笔
// 原话装在对话气泡里：用的人说的从自己的小像嘴里出来，陪着的那位说的从那位的小像嘴里出来
const quote = (o, cls = '') => `<blockquote class="q a ${o.who} ${[...o.text].length > 54 ? 'long' : ''} ${cls}">${st(o.who === 'ai' ? 'ai' : 'user', 'ava')}<div class="bb"><p>${esc(o.text)}</p>${cls === 'mini' ? '' : `<cite>${md(o.at)} ${o.at.slice(11, 16)}</cite>`}</div></blockquote>`;
// 两句原话之间隔了多久（秒）：精确的钟点是算数脚本回记录里查好放在 numbers.at 里的
const atKey = (o) => `${o.who}|${o.at}|${[...o.text.replace(/\s+/g, '')].slice(0, 12).join('')}`, between = (a, b) => (N.at?.[atKey(b)]?.t ?? 0) - (N.at?.[atKey(a)]?.t ?? 0);
const span = (s) => (s >= 172800 ? `${Math.round(s / 86400)} ${UI.day}` : s >= 3600 ? `${Math.floor(s / 3600)} ${UI.hour} ${Math.floor(s % 3600 / 60)} ${UI.min}` : `${Math.floor(s / 60)} ${UI.min} ${s % 60} ${UI.sec}`);
const bigNum = (s, cls = '') => {      // 大数字：能数的（纯数字）进场时从零数上来
  const t = T(s), plain = /^[\d,]+(\.\d+)?$/.test(t), to = plain ? +t.replace(/,/g, '') : null;
  return `<span class="num ${cls}" data-t="${t}"${plain ? ` data-to="${to}" data-dec="${(t.split('.')[1] || '').length}"` : ''}>${t}</span>`;
};
const stars = '<i class="tw t1"></i><i class="tw t2"></i><i class="tw t3"></i>';      // 大数字旁边三颗会眨的小星星
function scallop(n, r, bump) {      // 一圈小圆围出来的花边圆（跟梦泡泡一个长相），奖章用
  let d = ''; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; d += `<circle cx="${(50 + Math.cos(a) * r).toFixed(1)}" cy="${(50 + Math.sin(a) * r).toFixed(1)}" r="${bump}"/>`; }
  return `<circle cx="50" cy="50" r="${r}"/>${d}`;
}
const medal = `<span class="medal a"><svg viewBox="0 0 100 130"><path d="M30 78 L22 128 L40 114 L50 128 Z M70 78 L78 128 L60 114 L50 128 Z" style="fill:var(--pink)"/><g style="fill:var(--blue, var(--ink))">${scallop(14, 34, 9)}</g><circle cx="50" cy="50" r="27" fill="none" style="stroke:var(--cream)" stroke-width="2" stroke-dasharray="2 4" stroke-linecap="round"/><text x="50" y="62" text-anchor="middle" font-size="32" style="fill:var(--cream)">${UI.medal}</text></svg></span>`;
const notes = (p) => `<ul class="notes">${p.notes.map((x, i) => `<li class="a">${st((p.icons || [])[i], 'dot')}${T(x)}</li>`).join('')}</ul>`;
const MONTH = N.months, DAILY = N.basics.daily;
// 能玩的几页用的零件：每页把数本身摆出来给人看、给人点（一格是一个字、一道是一句、一颗是几十个标点；牌能翻，复读能照当时的钟点重播）
const pad2 = (n) => String(n).padStart(2, '0'), ease3 = (k) => 1 - Math.pow(1 - k, 3);
const dur = (s) => `${s >= 3600 ? Math.floor(s / 3600) + ` ${UI.hour} ` : ''}${Math.floor(s % 3600 / 60)} ${UI.min} ${Math.floor(s % 60)} ${UI.sec}`;      // 不到一小时就不写「0 小时」
const clockAt = (hms, plus) => { const [h, m, x] = hms.split(':').map(Number), t = (h * 3600 + m * 60 + x + Math.floor(plus)) % 86400; return [t / 3600 | 0, t % 3600 / 60 | 0, t % 60].map(pad2).join(':'); };
function run(ms, step, done) {      // 跑一段动画：step 收到 0…1。截图模式直接到头
  if (STILL) { step(1); done?.(); return () => {}; }
  let on = true; const t0 = performance.now(), tick = (now) => { if (!on) return; const k = Math.min(1, (now - t0) / ms); step(k); if (k < 1) requestAnimationFrame(tick); else done?.(); };
  requestAnimationFrame(tick); return () => { on = false; };
}
const blocks = (p) => { const r = N.basics.ratio, full = Math.min(30, Math.floor(r));      // 你写一个字、我回几个：一格是一个字
  return `<div class="blk a"><div>${Array.from({ length: full + 2 }, (_, j) => `<i style="--j:${j}${j === full + 1 ? `;flex:${(r - full).toFixed(2)}` : ''}"></i>`).join('')}</div><p><span>${T(p.blocks[0])}</span><span>${T(p.blocks[1])}</span></p></div>`; };
const ruler = (p) => { const w = N.clock.bye.worst[0], start = w.at.slice(6), end = w.end.slice(6), sm = +start.slice(0, 2) * 60 + +start.slice(3);      // 说完晚安以后的每一句：一道刻度是一句，按当时的钟点排
  let marks = ''; for (let h = Math.ceil(sm / 60); h * 60 - sm < w.mins - 45; h++) marks += `<span style="left:${((h * 60 - sm) / w.mins * 100).toFixed(1)}%">${ui('hourAt', { h: h % 24 })}</span>`;
  return `<div class="ruler a"><i class="first" style="left:0;--j:0"></i>${w.ticks.map((t, j) => `<i style="left:${(t / w.mins * 100).toFixed(2)}%;--j:${j + 1}"></i>`).join('')}</div><div class="hours a"><span style="left:0">${start}</span>${marks}<span style="left:100%">${end}</span></div><p class="rcap a">${T(p.ruler)}</p>`; };

// ── 每一种页面怎么排 ──
const R = {
  cover: (p) => `<div class="cv"><div class="t a">${T(p.title)}</div><div class="s a">${T(p.sub)}</div><div class="w a">${T(p.who)}</div></div><div class="foot a"><p>${T(p.note)}</p><p>${T(p.hint)}</p></div>`,
  num: (p) => `<div class="body">${lead(p.lead)}<div class="big a">${bigNum(p.num)}<span class="unit">${T(p.unit)}</span>${stars}</div>${p.blocks ? blocks(p) : ''}<p class="cap a">${T(p.cap)}</p>${p.quote ? quote(p.quote) : ''}${p.ruler ? ruler(p) : ''}${p.after ? `<p class="after a">${T(p.after)}</p>` : ''}</div>`,
  glyph: (p) => `<div class="body">${lead(p.lead)}<div class="big a">${bigNum(p.glyph, 'glyph')}${stars}</div><p class="cap a">${T(p.cap)}</p></div>`,
  list: (p) => `<div class="body">${lead(p.lead)}<div class="rows ${p.rows.length > 6 ? 'many' : ''} ${p.play === 'months' ? 'pick' : ''}">${p.rows.map(([k, v], i) => `<div class="r a ${p.play === 'months' ? 'tap' : ''}" data-i="${i}">${p.icons ? st(p.icons[i % p.icons.length], 'ico') : `<b>${i + 1}</b>`}<span>${T(k)}</span><em>${T(v)}<small>${T(p.unit)}</small></em></div>`).join('')}</div>${p.play === 'months' ? `<div class="cb a"><div class="bars">${MONTH.map(() => '<i></i>').join('')}</div><div class="mo">${MONTH.map((m) => `<span>${m}</span>`).join('')}</div><p class="pk"></p></div>` : ''}`
    + `<p class="cap a">${T(p.cap)}</p>${p.quote ? quote(p.quote) : ''}${p.after ? `<p class="after a" style="margin-top:4px">${T(p.after)}</p>` : ''}</div>`,
  grid: (p) => `<div class="body">${lead(p.lead)}${p.tip ? `<p class="tip a">${T(p.tip)}</p>` : ''}<div class="tiles ${p.wide ? 'wide' : ''} ${p.play === 'dots' ? 'pick' : ''}">${p.tiles.map(([a, b, c], i) => { const pin = p.icons ? st(p.icons[i % p.icons.length], 'pin') : '', inner = `<b>${p.wide ? T(a) : `<i>${T(a)}</i>${T(b)}`}</b><p>${T(p.wide ? b : c)}</p>`;
    return p.play === 'flip' ? `<div class="tile flip tap a" data-i="${i}"><div class="in"><div class="bk">${p.icons ? st(p.icons[i % p.icons.length], 'big') : ''}<b>${pad2(i + 1)}</b></div><div class="ft">${inner}</div></div></div>`      // 翻牌：背面一张贴纸一个号，正面才是那件事
      : `<div class="tile a ${p.play === 'dots' ? 'tap' : ''}" data-i="${i}">${pin}${inner}</div>`; }).join('')}</div>${p.play === 'dots' ? `<canvas class="dotf a"></canvas><p class="lg a"><span class="un"></span><span class="tot"></span></p>` : ''}${p.cap ? `<p class="cap a">${T(p.cap)}</p>` : ''}</div>`,
  text: (p) => `<div class="body">${lead(p.lead)}<ol class="items">${p.items.map((x) => `<li class="a">${T(x)}</li>`).join('')}</ol></div>`,
  cal: (p) => {
    // 一格的深浅分四档，档位跟着这份记录自己的多少走（有人一天几句，有人一天几百句）：有话的日子里从少到多排，在三成五、七成、九成二的地方各切一刀，取整到好念的数
    const nz = Object.values(DAILY).filter((n) => n > 0).sort((a, b) => a - b), nice = (x) => [2, 3, 5, 8, 10, 15, 20, 30, 40, 50, 60, 80, 100, 120, 150, 180, 200, 250, 300, 400, 500, 800, 1000].find((v) => v >= x) || Math.ceil(x / 500) * 500, q = (k) => nz[Math.min(nz.length - 1, Math.floor(k * nz.length))] || 1;
    const c1 = nice(q(.35)), c2 = Math.max(nice(q(.7)), c1 + 1), c3 = Math.max(nice(q(.92)), c2 + 1), step = (n) => (n >= c3 ? 4 : n >= c2 ? 3 : n >= c1 ? 2 : n >= 1 ? 1 : 0);
    const rows = MONTH.map((m) => { const mm = String(m).padStart(2, '0'), dim = new Date(+S.year, m, 0).getDate(); let h = `<span>${ui('month', { m })}</span>`;
      for (let d = 1; d <= 31; d++) { const key = `${S.year}-${mm}-${String(d).padStart(2, '0')}`; h += d > dim || key < N.basics.first || key > N.basics.last ? '<i class="x"></i>' : `<i class="c${step(DAILY[key] || 0)}" data-tip="${ui('date', { m, d })}　${DAILY[key] ? DAILY[key] + ' ' + UI.msg : UI.noMsg}"></i>`; }
      return `<div class="row">${h}</div>`; }).join('');
    return `<div class="body">${lead(p.lead)}<div class="big a">${bigNum(p.num, 's')}<span class="unit">${T(p.unit)}</span>${stars}</div><div class="cal a" role="img" aria-label="全年每一天说了多少句">${rows}<div class="key">${UI.calKey}　<i class="c0"></i>${UI.noMsg}　<i class="c1"></i>1–${c1 - 1} ${UI.msg}　<i class="c2"></i>${c1}–${c2 - 1}　<i class="c3"></i>${c2}–${c3 - 1}　<i class="c4"></i>${c3} ${UI.orMore}</div></div>${notes(p)}</div>`;
  },
  clock: (p) => {
    const h = N.clock.hours, max = Math.max(...h), hi = h.indexOf(max), lo = h.indexOf(Math.min(...h));
    const bars = h.map((n, i) => `<i style="height:${(n / max * 100).toFixed(1)}%" data-tip="${ui('hourAt', { h: i })}　${n.toLocaleString('en-US')} ${UI.msg}" ${i === hi || i === lo ? `data-l="${n.toLocaleString('en-US')}"` : ''}></i>`).join('');
    return `<div class="body">${lead(p.lead)}<div class="clock a" role="img" aria-label="一天二十四个钟点各说了多少句"><div class="night" data-l="${UI.midnight}"></div><div class="bars">${bars}</div><div class="ax"><span>${ui('hourAt', { h: 0 })}</span><span>6</span><span>12</span><span>18</span><span>23</span></div></div>${notes(p)}</div>`;
  },
  topics: (p) => `<div class="body">${lead(p.lead)}${S.topics.map((t, i) => { const d = N.topics[i], max = Math.max(...d.series, 1);
    return `<div class="tp a"><div class="th">${st(t.icon, 'ico')}<b>${esc(t.name)}</b><em>${ui('mention', { n: d.n, d: d.days })}</em></div><div class="mini" role="img" aria-label="${esc(t.name)}每个月提到几次">${d.series.map((n, j) => `<i style="height:${n / max * 100}%" data-tip="${ui('month', { m: MONTH[j] })}　${n} ${UI.times}"></i>`).join('')}</div><p>${T(t.note)}</p></div>`; }).join('')}<div class="mo a">${MONTH.map((m) => `<span>${m}</span>`).join('')}</div><p class="cap a" style="margin-top:2px;font-size:11.5px">${ui('topicsFoot', { a: MONTH[0], b: MONTH.at(-1) })}</p></div>`,
  versus: (p) => `<div class="body">${lead(p.lead)}<div class="vs">${p.play === 'expire' ? `<span class="stamp">${T(p.stamp)}</span>` : ''}${quote(p.a)}<div class="gap a">${T(String(p.gap).replace('{between}', span(between(p.a, p.b))))}${p.play === 'expire' ? `<b class="timer">${dur(between(p.a, p.b))}</b>` : ''}</div>${quote(p.b)}<p class="verdict a">${T(p.verdict)}</p></div></div>`,
  weather: (p) => `<div class="body">${lead(p.lead)}${MONTH.map((m, i) => { const w = N.monthTop[i]; return `<div class="wx a"><b>${String(m).padStart(2, '0')}</b><i class="${w ? w.mood : '无'}">${w ? w.mood : '—'}</i><div>${T(S.weather[i].name)}<small>${T(S.weather[i].fact)}</small></div></div>`; }).join('')}<p class="cap a" style="font-size:11.5px;margin-top:8px">${T(p.cap)}</p></div>`,
  eras: (p) => `<div class="body">${lead(p.lead)}${p.pick.map((i) => { const e = S.eras[i], d = N.eras[i]; return `<div class="era a">${st(e.icon, 'side')}<p class="when">${md(e.from)} — ${md(e.to)}　${d.n.toLocaleString('en-US')} ${UI.msg}<u>${esc(e.call)}</u></p><h3>${esc(e.name)}</h3><p class="said">「${esc(e.quote.text)}」</p><p class="note">${T(e.note)}</p></div>`; }).join('')}</div>`,
  award: (p) => `<div class="body award"><div class="ah">${medal}<h2 class="a">${T(p.name)}</h2></div>${quote(p.quote)}${p.play === 'wall' ? `<div class="wallhd a"><span>${md(p.quote.at)}　<b class="now">${N.repeat.fromS}</b></span><button class="again tap">${T(p.again)}</button></div><div class="wall a"></div>` : ''}${p.times ? `<div class="times a">${p.play === 'wall' ? '<span class="num s cnt" data-t="0">0</span>' : bigNum(p.times.replace(/^×\s*/, ''), 's')}<span class="unit">${UI.repeatUnit}</span>${stars}</div>` : ''}<p class="said a">${T(p.body)}</p>${(p.replies || []).map((r) => quote(r, 'mini')).join('')}</div>`,
  card: (p) => `<div class="body"><div class="card a">${st('item_star', 'k1')}${st('item_heart', 'k2')}<p class="rare">${T(p.rare)}</p><h2>${T(p.name)}</h2><p class="desc">${T(p.desc)}</p><p class="said">「${esc(p.quote.text)}」</p><dl>${p.skills.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${T(v)}</dd>`).join('')}</dl></div></div>`,
  letter: (p) => `<div class="body letter"><p class="a">${T(p.to)}</p>${p.paras.map((x) => `<p class="a">${T(x)}</p>`).join('')}<p class="sign a">${T(p.sign)}${st('ai', 'sig')}</p></div>`,
  finale: (p) => `<div class="foot"><p class="said">${T(p.lead)}</p><p><span class="hint">${T(p.hint)}</span><button data-go="0">${T(p.again)}</button></p></div>`,
};

// ── 搭页面 ──
// 画里带着数的小插画：story 里那一页的 scene 写成 { make: 'crowd', who: 'ai', n: '{cast.versions}' }，几个版本就站几只那位的小像（最多十五只：前排三只大的、中间四只、后排八只小的）
const FRONT = [[-0.05, -0.5, 0.3, 0, 0.03], [-0.64, -0.52, 0.26, 0.25, -0.05], [0.56, -0.54, 0.24, -0.25, 0.05]], MID = [[-0.34, -0.02, 0.2, 0.15, 0.04], [0.27, -0.04, 0.19, -0.15, -0.04], [0.84, -0.08, 0.15, -0.3, 0.06], [-0.9, -0.06, 0.15, 0.3, -0.06]], BACK = [-0.11, 0.12, -0.34, 0.35, -0.57, 0.58, -0.8, 0.81];
// 信堆：几封信垒成一座塔（三到十五封，跟着数走），陪着的那位坐在塔尖，用的人在旁边抱着一封
const heap = (n) => { n = Math.max(3, Math.min(15, Math.round(n))); let b = 1; while (b * (b + 1) / 2 < n) b++;      // b：最底下那一排几封
  const sz = b <= 4 ? 0.19 : 0.155, dx = sz * 1.52, dy = sz * 1.68, ROLL = [0.12, -0.2, 0.25, -0.1, -0.22, 0.16, -0.14, 0.2, -0.18, 0.1, 0.22, -0.12, 0.15, -0.2, 0.1], out = []; let left = n, y = -0.8, k = 0;
  for (let row = b; row >= 1 && left > 0; row--, y += dy) { const m = Math.min(row, left), x0 = 0.24 - (m - 1) * dx / 2; for (let i = 0; i < m; i++, k++) out.push(['item_letter', x0 + i * dx, y, sz, k % 2 ? 0.1 : -0.12, ROLL[k], 0.6 - (b - row) * 0.15]); left -= m; }
  return [...out, ['ai', 0.24, y + 0.1, 0.32, -0.1, 0.03, 0], ['user', -0.66, -0.6, 0.3, 0.25, -0.04, 0.5], ['item_letter', -0.42, -0.86, 0.14, 0, 0.3, 0.75], ['mini_heart', -0.5, -0.12, 0.08, 0, 0.2, 0]]; };
const sceneOf = (p) => { const sc = p.scene, num = (x) => +F(String(x)).replace(/,/g, '') || 1; if (!sc) return sc; if (Array.isArray(sc)) return sc.map(([n, ...rest]) => [who(n), ...rest]);
  if (sc.make === 'heap') return heap(num(sc.n)).map(([n, ...rest]) => [who(n), ...rest]); if (sc.make !== 'crowd') return null;
  const n = Math.max(1, Math.min(15, Math.round(num(sc.n)))), fig = sc.who === 'user' ? 'user' : 'ai', lift = n <= 3 ? 0.35 : n <= 7 ? 0.18 : 0;      // 只有前排的时候往上提一点，别都蹲在底下
  return [...FRONT.slice(0, n).map((a) => [fig, a[0], a[1] + lift, a[2], a[3], a[4], 0.6]), ...MID.slice(0, Math.max(0, n - 3)).map((a) => [fig, a[0], a[1] + lift, a[2], a[3], a[4], 0.3]), ...BACK.slice(0, Math.max(0, n - 7)).map((x, k) => [fig, x, 0.42 + (k % 2 ? 0.06 : 0), 0.11, -x * 0.3, k % 2 ? 0.05 : -0.05, 0])]; };
const decoOf = (p) => (typeof p.deco === 'string' && Q.get('deco') !== 'bub' ? p.deco.split(':') : ['bub']);      // deco：这一页的小插画用哪种办法托着（stage.js 里有说明）。不写是泡泡；spot:pink、band:item_heart 这样的，冒号后面是颜色或者铺哪样东西。地址里写 ?deco=bub 是全用泡泡托着（这一遍之前每页都是泡泡）
const pagesEl = $('#pages'), bar = $('#bar'), chapEl = $('#chap'), tip = $('#tip');
const pages = S.screens.map((p, i) => {
  const el = document.createElement('section'); el.className = `pg ${p.bub ? `free ${/^[rl] /.test(p.bub) ? '' : 'col'} d-${decoOf(p)[0]}` : p.stage[0]} ${p.low ? 'low' : ''} t-${p.type}`; el.innerHTML = R[p.type](p);      // col：泡泡是横着的一条，页面从上到下排成一列，泡泡把剩下的高度撑满
  if (p.bub) { const body = $('.body', el), [pos, size] = p.bub.split(' '), b = document.createElement('div'); b.className = `bub ${pos.replace(/:.*/, '')} ${size}`;      // 泡泡的占位：泡泡照它的框画，字绕着它排。bub 写「放哪儿 多大」
    if (pos === 'end') body.append(b); else if (pos.startsWith('mid')) body.children[+pos.split(':')[1] || 0].after(b); else body.prepend(b); }
  el.querySelectorAll('.a').forEach((a, j) => a.style.setProperty('--i', j));
  pagesEl.append(el);
  return el;
});
// 进度：一条线，陪着的那位走在上面，用的人等在尽头；小圆点是每一章开头；整条线能点，点哪儿跳到哪一页
const LASTP = S.screens.length - 1;
bar.innerHTML = `<div class="track"><i class="done"></i>${S.screens.map((p, i) => (p.chap ? `<b class="tick" data-i="${i}" style="left:${(i / LASTP * 100).toFixed(2)}%"></b>` : '')).join('')}</div>${st('user', 'goal')}${st('ai', 'walker')}<div class="hit">${S.screens.map((_, i) => `<i data-go="${i}"></i>`).join('')}</div>`;
if (STILL) document.documentElement.classList.add('still');

await Promise.race([document.fonts.load('700 64px "寒蝉全圆体"', '薯片牛奶醋睡前故事0123456789:'), new Promise((r) => setTimeout(r, 2500))]).catch(() => {});      // 小物标签上的字是画上去的，画之前先把那几个字取到
const stage = await makeStage($('#gl'), { ...AVA, hue: HUE });
{ const made = {}; for (const img of document.querySelectorAll('img[data-st]')) img.src = made[img.dataset.st] ||= stage.sticker(img.dataset.st); }      // 贴纸：每样东西拍一张，哪儿要用就贴哪儿
const place = () => { const b = stage.bubblePx(); pagesEl.style.setProperty('--bx', b.x + 'px'); pagesEl.style.setProperty('--by', b.y + 'px'); };      // 封面的字放在泡泡正中

// 内容比一屏矮的页：底下腾出一条，摆一排小东西；还有多的地方，内容往下让一让，别全挤在上半截
const LANE = 132, floor = new Map();      // floor：哪一页底下那一条的正中在屏幕多高（0…1，从下往上）
function balance() {
  floor.clear();
  pages.forEach((el, i) => {
    const p = S.screens[i], body = $('.body', el); if (!body) return;
    body.style.zoom = ''; const need = body.lastElementChild.offsetTop + body.lastElementChild.offsetHeight;      // 屏幕矮（比如在浏览器里带着工具栏看）放不下的页：整块缩一点，缩到放得下
    if (need > body.clientHeight + 2) body.style.zoom = Math.max(.7, body.clientHeight / need * .98);
    if (p.type === 'letter' || p.type === 'card') return;
    const first = el.classList.contains('corner') ? body.querySelector('.lead + *, h2 + *') : null; if (first) first.style.marginTop = '';      // 泡泡自由摆的页面不往下让：让出来的那一截就是「诡异的空位」
    const last = body.lastElementChild, room = body.clientHeight - (last.offsetTop + last.offsetHeight), lane = room >= LANE + 8 && (p.who || p.deco) ? LANE : 0;
    if (lane) floor.set(i, 1 - (body.getBoundingClientRect().bottom - lane / 2) / innerHeight);
    if (first && room - lane > 24) first.style.marginTop = Math.min((room - lane) * .5, innerHeight * .22) + 'px';
  });
}
// 这一页纸上摆什么：泡泡边上一圈小彩屑；底下那一条里，两位主角和这一页的几样小物排排站。位置按页码定死，每次打开都一样
function propsFor(i) {
  const p = S.screens[i], m = p.stage[0]; if (m === 'bed' || m === 'tree' || m === 'nest') return [];      // 有床的页面：两位就在床上，底下不再排队
  let seed = 977 + i * 131; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296), out = [], asp = innerWidth / innerHeight;
  const fb = bubOf(i);
  const boxes = fb ? [...$('.body', pages[i]).children].filter((c) => !c.classList.contains('bub')).map((c) => c.getBoundingClientRect()) : [];      // 这一页的字都在哪儿：彩屑不往字上撒
  const onText = (u, v) => { const x = u * innerWidth, y = (1 - v) * innerHeight; return boxes.some((r) => x > r.left - 14 && x < r.right + 14 && y > r.top - 14 && y < r.bottom + 14); };
  const B = fb ? { u: fb.u, v: fb.v, a: fb.aw, b: fb.b, from: 0, to: 2, n: fb.aw > .3 ? 8 : 5, s: fb.aw > .3 ? .06 : .046 } : m === 'dream' ? { u: .5, v: .7, a: .43, b: .185, from: -.2, to: 1.6, n: 8, s: .062 } : { u: .822, v: .825, a: .178, b: .178 * asp, from: .62, to: 1.62, n: 5, s: .046 };      // from…to：彩屑撒在泡泡边上哪一段（按 π 算），躲开题目和进度条
  const MINI = ['mini_star', 'mini_heart', 'mini_ball', 'mini_candy'];
  if (fb && /^(hang|peek|band)$/.test(decoOf(p)[0])) B.n = 0;      // 挂着的、探进来的、铺花纹的页面：边上不撒彩屑
  for (let k = 0; k < B.n; k++) { const a = (B.from + (B.to - B.from) * (k + rnd() * .7) / B.n) * Math.PI, r = 1.02 + rnd() * .14; const u = B.u + Math.cos(a) * B.a * r, v = B.v + Math.sin(a) * B.b * r; if (fb && (u < .05 || u > .95 || v > .92 || v < .04 || onText(u, v))) continue; out.push([MINI[(k + i) % 4], u, v, B.s * (.75 + rnd() * .6), (rnd() - .5) * .8]); }
  const v = floor.get(i);
  if (v != null && !p.scene && !/^end/.test(p.bub || '')) { const names = [...(p.who || []), ...(Array.isArray(p.deco) ? p.deco : [])].map(who).slice(0, 5); names.sort(() => rnd() - .5);      // 有手摆小插画的页面，两位已经在画里了，底下不再排队
    names.forEach((n, k) => { const big = n === 'user' || n === 'ai'; out.push([n, .1 + (k + .5 + (rnd() - .5) * .25) / names.length * .8, v + (rnd() - .5) * .018, (big ? .2 : .14) * (.92 + rnd() * .2), (rnd() - .5) * .36]); }); }
  return out;
}

// 能玩的几页怎么玩（story 里那一页写了 play 的）。mount：搭好以后接一次线；enter：翻到这一页时，交回一个「翻走时停下」的函数
const stopPlay = new Map();
const PLAY = {
  months: { mount(el, p) {      // 六种叫法：点一行，看它哪几个月在叫
    const pick = (i) => { const name = p.rows[i][0], s = N.terms[p.terms].months[name], max = Math.max(...s, 1), pk = s.indexOf(max);      // 这一页查的是 story 里 ask.terms 的哪一组词，那一页写在 terms 里
      el.querySelectorAll('.r').forEach((r, j) => r.classList.toggle('sel', j === i));
      el.querySelectorAll('.cb .bars i').forEach((b, j) => { b.style.height = (s[j] / max * 100).toFixed(1) + '%'; b.classList.toggle('peak', j === pk); });
      $('.pk', el).textContent = ui('peak', { name, m: MONTH[pk], n: max.toLocaleString('en-US'), unit: p.unit || '' }); };
    el.addEventListener('click', (e) => { const r = e.target.closest('.r'); if (r) pick(+r.dataset.i); }); pick(0);
  } },
  dots: { mount(el, p) {      // 四种标点：点一格，底下的点阵告诉你它有多少。一颗 = unit 个
    const cv = $('canvas', el), g = cv.getContext('2d'), vals = p.tiles.map((t) => +F(t[1]).replace(/,/g, '')), unit = p.unit || [1, 2, 5, 10, 20, 40, 50, 100, 200, 500, 1000, 2000, 5000].find((u) => Math.max(...vals) / u <= 800) || 10000,      // 一颗算几个：story 里不写就自己挑，让最多的那种排满十来行
      cells = Math.ceil(Math.max(...vals) / unit), COLS = 40, rows = Math.ceil(cells / COLS); $('.un', el).textContent = ui('dot', { n: unit });
    let shown = 0, sel = -1, cancel = () => {};
    const draw = (n) => { const w = cv.clientWidth, d = Math.min(devicePixelRatio || 1, 3), pitch = w / COLS;
      if (cv.width !== Math.round(w * d)) { cv.width = Math.round(w * d); cv.height = Math.round(rows * pitch * d); cv.style.height = rows * pitch + 'px'; }
      g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, rows * pitch); { const cs = getComputedStyle(document.documentElement); g.fillStyle = cs.getPropertyValue('--blue2').trim() || cs.getPropertyValue('--bar').trim() || cs.getPropertyValue('--ink').trim(); }      // 点阵跟这一套配色里柱子的颜色走，没有就用字的颜色
      for (let i = 0; i < cells; i++) { g.globalAlpha = i < n ? 1 : .15; g.beginPath(); g.arc((i % COLS + .5) * pitch, ((i / COLS | 0) + .5) * pitch, pitch * (i < n ? .36 : .2), 0, 6.3); g.fill(); } };
    const pick = (i) => { if (i === sel) return; sel = i; const from = shown, to = Math.round(vals[i] / unit);
      el.querySelectorAll('.tile').forEach((t, j) => t.classList.toggle('sel', j === i)); $('.tot', el).textContent = `${p.tiles[i][0]}　${to.toLocaleString('en-US')} ${UI.dots}`;
      cancel(); cancel = run(700, (k) => { shown = Math.round(from + (to - from) * ease3(k)); draw(shown); }); };
    el.addEventListener('click', (e) => { const t = e.target.closest('.tile'); if (t) pick(+t.dataset.i); });
    draw(0); this.enter = () => { shown = 0; sel = -1; pick(p.first ?? 0); }; this.resize = () => draw(shown);
  } },
  expire: { enter(el, p) {      // 一句狠话的有效期：计时从零走到头，走完盖章
    const stamp = $('.stamp', el); stamp.classList.remove('on');
    return run(1900, (k) => { $('.timer', el).textContent = dur(between(p.a, p.b) * ease3(k)); }, () => stamp.classList.add('on'));
  } },
  wall: { mount(el) {      // 103 遍「你吃饭了吗」：照当时的钟点重播，38 分钟压成 7 秒，每一遍在它那一秒冒出来
    const wall = $('.wall', el), now = $('.now', el), cnt = $('.cnt', el), secs = N.repeat.secs, total = secs.at(-1); wall.style.height = Math.ceil(secs.length / 7) * 16 + 'px';      // 墙有多高跟着遍数走（一行七遍）
    let cancel = () => {};
    const play = () => { cancel(); wall.textContent = ''; let n = 0;
      cancel = run(7000, (k) => { const t = total * k; while (n < secs.length && secs[n] <= t + .001) { const s = document.createElement('span'); s.textContent = N.repeat.text; wall.append(s); if (!STILL) { s.className = 'new'; setTimeout(() => s.classList.remove('new'), 60); } n++; }
        now.textContent = clockAt(N.repeat.fromS, t); cnt.textContent = cnt.dataset.t = n; }); return () => cancel(); };
    $('.again', el).addEventListener('click', play); this.enter = play;
  } },
  flip: { mount(el, p) {      // 六件没必要的事：六张牌，点一张翻一张
    const tip = $('.tip', el), cards = [...el.querySelectorAll('.tile.flip')], tell = () => { const n = cards.filter((c) => c.classList.contains('on')).length; tip.textContent = n === cards.length ? F(p.done) : n ? ui('flipped', { n, all: cards.length }) : F(p.tip); };
    el.addEventListener('click', (e) => { const c = e.target.closest('.tile.flip'); if (c) { c.classList.toggle('on'); tell(); } });
    if (STILL) { [0, 3, 4].forEach((i) => cards[i].classList.add('on')); tell(); }      // 截图：翻开三张，正反面都看得到
  } },
};
let cur = -1;
function countUp(root) {
  for (const el of root.querySelectorAll('.num[data-to]')) {
    const to = +el.dataset.to, dec = +el.dataset.dec, show = (v) => { el.textContent = el.dataset.t = dec ? v.toFixed(dec) : Math.round(v).toLocaleString('en-US'); };
    if (STILL) { show(to); continue; }
    const t0 = performance.now() + 380, run = (now) => { const k = Math.min(1, Math.max(0, (now - t0) / 1100)); show(to * (1 - Math.pow(1 - k, 3))); if (k < 1 && pages[cur] === root) requestAnimationFrame(run); else show(to); };
    show(0); requestAnimationFrame(run);
  }
}
const bubOf = (i) => { const b = $('.bub', pages[i]); if (!b) return null; const r = b.getBoundingClientRect(), W = innerWidth, H = innerHeight;      // 占位的框 → 泡泡的中心和横竖半径
  return { u: (r.left + r.width / 2) / W, v: 1 - (r.top + r.height / 2) / H, a: r.width / 2 / H, b: r.height / 2 / H, aw: r.width / 2 / W, n: r.width > W * .7 ? 15 : r.width > W * .42 ? 12 : 10 }; };
const dress = (i) => { const p = S.screens[i], bubble = bubOf(i), [deco, arg] = decoOf(p); stage.show(bubble ? 'free' : p.stage[0], p.stage.slice(1).map(who), p.type !== 'letter' && p.type !== 'card', propsFor(i), { awake: p.awake, seed: i, scene: sceneOf(p), bubble, deco, spot: arg, band: deco === 'band' ? arg : null, ground: p.ground, low: p.low }); };
function go(i) {
  i = Math.max(0, Math.min(pages.length - 1, i)); if (i === cur) return;
  stopPlay.get(cur)?.(); pages[cur]?.classList.remove('on'); cur = i;
  const p = S.screens[i]; pages[i].classList.add('on'); tip.classList.remove('on'); dress(i);
  bar.style.setProperty('--k', i / LASTP); bar.querySelectorAll('.tick').forEach((t) => t.classList.toggle('on', +t.dataset.i <= i));
  const walker = $('.walker', bar); walker.classList.remove('hop'); void walker.offsetWidth; walker.classList.add('hop');      // 每翻一页，他蹦一下
  let chap = ''; for (let j = i; j >= 0 && !chap; j--) chap = S.screens[j].chap || (S.screens[j].type === 'cover' ? ' ' : '');
  chapEl.textContent = p.type === 'finale' ? '' : chap.trim(); chapEl.classList.toggle('on', !!chapEl.textContent);
  if (p.type === 'finale') $('.said', pages[i]).textContent = F(p.lead);
  countUp(pages[i]); { const off = PLAY[p.play]?.enter?.(pages[i], p); if (typeof off === 'function') stopPlay.set(i, off); }
  try { history.replaceState(null, '', `?p=${i}${STILL ? '&still' : ''}`); } catch {}      // 记住翻到第几页；嵌在别的页面里（预览框、沙盒）不让改地址，那就算了
}
addEventListener('resize', () => { place(); balance(); if (cur >= 0) { dress(cur); PLAY[S.screens[cur].play]?.resize?.(); if (STILL) stage.still(80); } }); place();      // 截图模式：窗口定下来以后新摆上的小物也快进到位

// ── 手 ──
const canvas = $('#gl'); let d = null;
canvas.addEventListener('pointerdown', (e) => { d = { x: e.clientX, x0: e.clientX, y0: e.clientY, t: performance.now(), far: 0 }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  if (!d) return;
  const dx = e.clientX - d.x; d.x = e.clientX; d.far = Math.max(d.far, Math.hypot(e.clientX - d.x0, e.clientY - d.y0));
  if (d.far > 8 && Math.abs(e.clientX - d.x0) > Math.abs(e.clientY - d.y0)) stage.drag(dx);      // 横着拖：转一转这一页的东西
});
canvas.addEventListener('pointerup', (e) => {
  if (!d) return;
  const dx = e.clientX - d.x0, dy = e.clientY - d.y0, tap = d.far <= 8 && performance.now() - d.t < 600, p = S.screens[cur]; d = null; stage.release(); tip.classList.remove('on');
  if (tap) {
    const hit = stage.tap(e.clientX, e.clientY);
    if (hit && p.type === 'finale') { const s = p.items[hit] ?? p.items[AVA[hit]]; if (s) $('.said', pages[cur]).textContent = F(s); }      // 点到两位：items 里写 ai / user
    else if (!hit) { if (p.type === 'finale') stage.unstamp(); go(cur + (e.clientX < innerWidth * .32 ? -1 : 1)); }      // 点空白：右边下一页，左边上一页
  } else if (Math.abs(dy) > 60 && Math.abs(dy) > Math.abs(dx) * 1.4) go(cur + (dy < 0 ? 1 : -1));      // 往上划也是下一页
});
canvas.addEventListener('pointercancel', () => { d = null; stage.release(); });
addEventListener('keydown', (e) => { if (['ArrowRight', 'ArrowDown', ' ', 'PageDown'].includes(e.key)) go(cur + 1); else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) go(cur - 1); else if (e.key === 'Home') go(0); });
$('#ui').addEventListener('click', (e) => {
  const jump = e.target.closest('[data-go]'); if (jump) return go(+jump.dataset.go);
  const t = e.target.closest('[data-tip]'); if (!t) return;      // 图上的一格、一根柱子：点了报数
  const r = t.getBoundingClientRect(); tip.textContent = t.dataset.tip; tip.style.left = Math.max(70, Math.min(innerWidth - 70, r.left + r.width / 2)) + 'px'; tip.style.top = r.top + 'px'; tip.classList.add('on');
});

await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);      // 字到了再量版面（等不到也不卡着）
await Promise.race([Promise.all([...document.querySelectorAll('img[data-st]')].map((im) => im.decode?.().catch(() => {}))), new Promise((r) => setTimeout(r, 500))]);      // 贴纸也先到，量出来的高度才对（同样不死等）
S.screens.forEach((p, i) => PLAY[p.play]?.mount?.(pages[i], p));
balance();
go(Math.max(0, +Q.get('p') || 0));
if (STILL) { stage.still(); $('#veil').remove(); } else $('#veil').classList.add('off');
stage.start();
document.fonts.ready.then(() => { balance(); if (cur >= 0) dress(cur); });      // 字是从外面一块块加载的，可能比页面晚到：到齐以后版面会变一点，重量一遍、把这一页的小插画重摆一遍
Object.assign(window, { __report: { go, stage, N, S } });      // 调试用
