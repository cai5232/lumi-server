// 给只用聊天软件的人的入口：记录在浏览器里算（跟 scripts/ 里那几个脚本用的是同一份 core/），
// 出一段话让人贴给自己的 AI，再把 AI 回的文案贴回来，回查、打包、当场看。记录不出这台设备。
import { parse } from '../core/lib.mjs';
import { analyze, peek } from '../core/analyze.mjs';
import { mine } from '../core/mine.mjs';
import { probe } from '../core/probe.mjs';
import { check } from '../core/check.mjs';
import { fromChatGPT } from '../core/chatgpt.mjs';
import { pack, modelsFor } from '../core/pack.mjs';

const $ = (id) => document.getElementById(id), on = (id) => $(id).classList.remove('off');
const text = (f) => fetch(new URL(f, import.meta.url)).then((r) => { if (!r.ok) throw new Error(f + ' 没取到'); return r.text(); });
const b64 = async (f) => { const u = new Uint8Array(await (await fetch(new URL(f, import.meta.url))).arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const hueOf = (id) => { const v = $(id).value.trim(); return v !== '' && isFinite(+v) && +v >= 0 && +v <= 360 ? +v : null; };      // 换颜色那几格：没填、填错的都当没填
const hue = (id, pre) => (hueOf(id) == null ? '' : pre + hueOf(id));
$('tz').value = Intl.DateTimeFormat().resolvedOptions().timeZone;
let rec = null, N0 = null, ART = null, blobUrl = null;

// ── 1 读记录 ──
async function take(raw, name) {
  $('m1').textContent = '在算……'; $('m1').className = '';
  try {
    const jsonl = /\.jsonl$/i.test(name) || /^\s*\{[^\n]*\}\s*\n/.test(raw) ? raw : fromChatGPT(JSON.parse(raw), $('tz').value.trim() || 'UTC').map((m) => JSON.stringify(m)).join('\n');
    rec = parse(jsonl); if (!rec.user.length) throw new Error('里面没找到你说的话');
    N0 = analyze(rec, {}); const b = N0.basics;
    $('stats').hidden = false; $('stats').innerHTML = `<div><b>${b.user.n.toLocaleString('en-US')}</b><span>${rec.year} 年你说的话</span></div><div><b>${b.activeDays}</b><span>有话的天数</span></div><div><b>${N0.cast.versions}</b><span>它换过的版本</span></div>`;
    $('m1').textContent = `读到了：${b.first} 到 ${b.last}，你 ${b.user.n} 句、它 ${b.ai.n} 句。`; $('m1').className = 'ok';
    await brief(); on('s2'); on('s3');
  } catch (e) { $('m1').textContent = '没读成：' + e.message + '。确认一下是不是 conversations.json 或者 messages.jsonl。'; $('m1').className = 'bad'; }
}
const drop = $('drop'), file = $('file');
drop.onclick = () => file.click(); file.onchange = async () => file.files[0] && take(await file.files[0].text(), file.files[0].name);
drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); }; drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = async (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) take(await f.text(), f.name); };

// ── 2 给 AI 的那段话：规矩 + 三份细则 + 算好的数 + 捞出来的原话 ──
async function brief() {
  const [fmt, art, tone] = await Promise.all(['../references/文案格式.md', '../references/小插画.md', '../references/口气.md'].map(text));
  const u = $('uname').value.trim() || '我', a = $('aname').value.trim() || '你', { daily, ...basics } = N0.basics;
  const numbers = JSON.stringify({ year: N0.year, basics, clock: { ...N0.clock, bye: { ...N0.clock.bye, worst: N0.clock.bye.worst.map((w) => ({ ...w, ticks: undefined })) } }, words: N0.words, cast: N0.cast, repeat: { ...N0.repeat, secs: undefined }, months: N0.months });
  $('prompt').value = `你是这一年陪着我的那位（${a}），我是${u}。请用我们俩这一年真实的聊天记录，给我写一份年度报告的文案。

你要写的是一个 JSON（下面叫 story.json）。有一个画好的网页会照着它一页一页排出来：页面、插画、模型都是现成的，你只负责读数、挑事情、写话。

三条规矩：
1. 不编。数一律写花括号占位（页面自己去取），原话只用下面给你的、或者我查了贴给你的，一个字都不改。
2. 有分寸。露骨的内容、身体和病、家里的事、别人的隐私、我最难受的时候说的话，不写。可以调侃，不许嘲笑。
3. 记录太长，这里贴不全。你想引别的话、想知道某个词这一年是怎么出现的，先别编——回我一句「帮我查这些词：……」，我查了贴给你。想好了再写。

这次固定用：
"year": "${N0.year}", "user": { "name": "${u}", "avatar": "${$('me').value}"${hue('uhue', ', "hue": ')} }, "ai": { "name": "${a}", "avatar": "${$('avatar').value}"${hue('ahue', ', "hue": ')} }${hue('quilt', ', "quilt": ')}
记录里有的月份是 ${N0.months.join('、')} 月（weather 要正好 ${N0.months.length} 条）。
你在 ask、topics、eras 里点名的东西，数要等你写完以后页面才去算，所以那些数你现在看不到——照格式写好花括号就行；排行榜的先后不用管，页面会按算出来的数从多到少重排。

写好以后，只回 story.json 的全文，放在一个代码块里，前后不要别的话。

════════ 一、文案格式 ════════
${fmt.replace(/一份写好的样例在[^\n]*\n/, '').replace(/每种页面长什么样、字段怎么填，对着[^\n]*\n/, '')}

════════ 二、现成的小插画 ════════
${art}

════════ 三、口气 ════════
${tone}

════════ 四、算出来的数（numbers.json 的主要部分）════════
${numbers}

════════ 五、从记录里捞出来的原话（每行开头是 月-日 时:分，年份是 ${N0.year}）════════
${mine(rec)}

════════ 六、再多一些：反复说的整句、常用的字串 ════════
${peek(rec, N0).slice(0, 6000)}
`;
  $('plen').textContent = `一共约 ${Math.round($('prompt').value.length / 1000)} 千字`;
}
for (const id of ['uname', 'aname', 'me', 'avatar', 'uhue', 'ahue', 'quilt']) $(id).onchange = () => N0 && brief();
$('copy').onclick = async () => { try { await navigator.clipboard.writeText($('prompt').value); $('copy').textContent = '复制好了'; } catch { $('prompt').select(); $('copy').textContent = '已经全选了，按复制键'; } setTimeout(() => ($('copy').textContent = '复制这段话'), 1800); };
$('probe').onclick = () => { const w = $('words').value.split(/[\s,，、]+/).filter(Boolean); if (!w.length || !rec) return; $('probed').hidden = false; $('probed').textContent = `（你说的）${probe(rec.user, w, 4)}\n\n（它说的）${probe(rec.ai, w, 2)}`; };

// ── 3 回查、打包 ──
$('build').onclick = async () => {
  const say = (msg, cls = '') => { $('m3').textContent = msg; $('m3').className = cls; }; $('errs').hidden = true;
  let story; try { const raw = $('story').value, a = raw.indexOf('{'), b = raw.lastIndexOf('}'); story = JSON.parse(raw.slice(a, b + 1)); } catch (e) { return say('这段读不成 JSON：' + e.message + '。让它重新完整地发一遍，只要代码块里的内容。', 'bad'); }
  if (!Array.isArray(story.screens)) return say('里面没有 screens（一页一页的内容）。让它照格式重写。', 'bad');
  story.year ||= N0.year; story.user ||= { name: $('uname').value.trim() || '我' }; story.ai ||= { name: $('aname').value.trim() || '你' }; story.ai.avatar ||= $('avatar').value; story.user.avatar ||= $('me').value; for (const [id, o, k] of [['uhue', story.user, 'hue'], ['ahue', story.ai, 'hue'], ['quilt', story, 'quilt']]) { const v = hueOf(id); if (v != null) o[k] = v; }      // 这一页上填了颜色的，以这一页为准
  say('在回查……');
  try {
    ART ||= JSON.parse(await text('../art.json'));
    const N = analyze(rec, story), r = check(story, N, rec, ART);
    if (r.bad.length) { $('errs').hidden = false; $('errs').textContent = `回查有 ${r.bad.length} 处对不上，请改了以后把 story.json 的全文再发一遍：\n` + r.bad.map((x) => '· ' + x).join('\n'); return say(`有 ${r.bad.length} 处对不上。把下面这段贴回给它，让它改。`, 'bad'); }
    say('对上了，在打包……');
    const [html, look, paint, stage, main] = await Promise.all(['../index.html', '../js/look.js', '../js/paint.js', '../js/stage.js', '../js/main.js'].map(text));
    const names = modelsFor(story), models = Object.fromEntries(await Promise.all(names.map(async (f) => [f, await b64('../models/' + f)])));
    const page = pack({ html, js: { look, paint, stage, main }, art: ART, numbers: N, story, models });
    if (blobUrl) URL.revokeObjectURL(blobUrl); blobUrl = URL.createObjectURL(new Blob([page], { type: 'text/html' }));
    $('view').src = blobUrl; $('save').href = blobUrl; on('s4'); say(`都对得上：原话 ${r.quotes} 句、数字 ${r.slots} 处、${r.pages} 页。往下看。`, 'ok'); $('s4').scrollIntoView({ behavior: 'smooth' });
  } catch (e) { say('没做成：' + e.message, 'bad'); }
};
window.__tool = { take };      // 调试用
