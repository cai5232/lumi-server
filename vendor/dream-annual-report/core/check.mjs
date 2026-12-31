// 回查：文案里每一句带 who / at / text 的原话，回记录里找；每一个 {花括号} 回数里找；每种页面要的数在不在；挑的小插画有没有这一款。
// 这里不碰文件，浏览器里也能用。交回 { bad: [对不上的地方…], quotes: 查了几句原话, slots: 查了几处数, pages: 几页 }
import { findQuote, quoteKey } from './lib.mjs';

export function check(story, N, { user, ai }, ART = {}) {
  let quotes = 0, slots = 0; const bad = [], no = (msg) => bad.push(msg);
  const get = (path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), { ...N, year: story.year });
  (function walk(o, where) {
    if (typeof o === 'string') { for (const m of o.matchAll(/\{([^{}|]+)(?:\|\w+)?\}/g)) { if (m[1] === 'between') continue; slots++; if (get(m[1]) == null) no(`没有这个数 {${m[1]}}　在 ${where}`); } return; }
    if (!o || typeof o !== 'object') return;
    if (o.who && o.at && typeof o.text === 'string') { quotes++; if (!findQuote(o.who === 'ai' ? ai : user, o)) no(`记录里找不到这句　${o.who} ${o.at}　${o.text.slice(0, 30)}`); }
    for (const [k, v] of Object.entries(o)) if (k !== 'scene') walk(v, `${where}.${k}`);
  })(story, 'story');
  // 每种页面要的数。文案里用了这种页面、数却没有，页面会画不出来
  const pair = (p) => N.at?.[quoteKey(p.a)] && N.at?.[quoteKey(p.b)];
  const NEED = {
    cal: () => N.basics?.daily || '要 basics.daily', clock: () => N.clock?.hours || '要 clock.hours',
    topics: () => (story.topics?.length && N.topics?.length === story.topics.length) || 'story.topics 要有，而且写完以后重跑过 analyze',
    weather: () => (N.monthTop && story.weather?.length === N.months.length) || `要 ask.moods，story.weather 要正好 ${N.months?.length} 条（记录里有几个月就几条）`,
    eras: (p) => p.pick?.every((i) => story.eras?.[i] && N.eras?.[i]) || 'pick 里的号要在 story.eras 里',
    list: (p) => p.play !== 'months' || (N.terms?.[p.terms] && p.rows.every(([k]) => N.terms[p.terms].months[k])) || 'play 是 months 的页面：terms 写 ask.terms 里的组名，每一行的名字要是那一组里的词',
    num: (p) => (!p.ruler || N.clock?.bye?.worst?.[0]?.ticks) && (!p.blocks || N.basics?.ratio) || '带 ruler 的要有「说了晚安又接着聊」的记录；带 blocks 的要 basics.ratio',
    versus: (p) => (!(p.play === 'expire' || /\{between\}/.test(p.gap || '')) || pair(p)) || '算两句隔了多久：a、b 两句都要在记录里找得到（写完重跑 analyze）',
    award: (p) => p.play !== 'wall' || (N.repeat?.n > 0 && N.repeat.secs) || 'play 是 wall 的页面要有复读（repeat）',
  };
  const validQuote = q => q && typeof q === 'object' && ['user','ai'].includes(q.who) && typeof q.at === 'string' && /^\d{4}-\d\d-\d\d/.test(q.at) && typeof q.text === 'string' && q.text.length > 0;
  story.screens.forEach((p, i) => {
    const ok = NEED[p.type]?.(p);
    if (typeof ok === 'string') no(`第 ${i} 页（${p.type}）：${ok}`);
    if ((p.quote != null && !validQuote(p.quote)) || (['award','card'].includes(p.type) && !validQuote(p.quote))) no(`第 ${i} 页 quote 需包含 who、at、text`);
    if (Array.isArray(p.replies) && p.replies.some(q => !validQuote(q))) no(`第 ${i} 页 replies 需包含完整引文`);
  });
  for (const k of ['user', 'ai']) if (!story[k]?.name) no(`story.${k}.name 没写（两位怎么称呼）`);
  { const PETS = ['cat', 'dog', 'rabbit', 'bear', 'fox', 'hamster', 'sheep', 'koala', 'chick', 'penguin', 'frog', 'panda'], FIG = { ai: ['clawd', 'codex', 'gemini', ...PETS], user: PETS };      // 能选的小像（小动物那一串和 js/stage.js 的 PETS 是同一份名单，加了新的几处都要添）
    for (const k of ['user', 'ai']) if (story[k]?.avatar && !FIG[k].includes(story[k].avatar)) no(`story.${k}.avatar 写的是「${story[k].avatar}」，没有这个小像。能选的：${FIG[k].join('、')}`); }
  for (const [k, v] of [['user.hue', story.user?.hue], ['ai.hue', story.ai?.hue], ['quilt', story.quilt]]) if (v != null && !(typeof v === 'number' && v >= 0 && v <= 360)) no(`story.${k} 是色相，要写 0 到 360 之间的一个数（0 红、30 橙、50 黄、120 绿、180 青、220 蓝、270 紫、330 粉），现在写的是 ${JSON.stringify(v)}`);
    // 每页挑的现成小插画，名字要在 art.json 里
  story.screens.forEach((p, i) => { if (p.art && !ART[p.art]) no(`第 ${i} 页：art.json 里没有「${p.art}」这一款`); else if (!p.art && !p.stage && !p.bub) no(`第 ${i} 页：没写用哪一款小插画（art）`); });
  return { bad, quotes, slots, pages: story.screens.length };
}
