// 探针：某个词这一年是怎么出现的（哪几个月、头一回、最后一回、几句原话）。这里不碰文件，浏览器里也能用。
// list：一边的话（user 或者 ai）；words：要查的词；K：每个词看几句原话
import { inc, PRIVATE } from './lib.mjs';
export function probe(list, words, K = 3) {
  const out = [];
  for (const w of words) {
    const hit = list.filter((m) => m.text.includes(w)), months = {}, days = new Set();
    let n = 0; for (const m of hit) { const c = m.text.split(w).length - 1; n += c; inc(months, m.day.slice(5, 7), c); days.add(m.day); }
    out.push(`\n【${w}】${n} 次 / ${hit.length} 句 / ${days.size} 天　${hit[0]?.day ?? ''} → ${hit.at(-1)?.day ?? ''}　按月 ${Object.entries(months).sort().map(([k, v]) => `${+k}月${v}`).join(' ')}`);
    const clean = hit.filter((m) => !PRIVATE.test(m.text) && m.text.length <= 160), step = Math.max(1, Math.floor(clean.length / K));      // 太私密的原话不往外带
    for (let i = 0; i < clean.length && i / step < K; i += step) { const m = clean[i], at = m.text.indexOf(w); out.push(`  ${m.local.slice(0, 16)} ${m.text.slice(Math.max(0, at - 30), at + 60).replace(/\n/g, '⏎')}`); }
  }
  return out.join('\n');
}
