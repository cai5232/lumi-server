// 挖原话：按几种「可能有戏」的样子捞用的人说过的句子，交给写文案的那位挑。只捞不判——哪句得奖、哪句不能用，是读的那位定的。
// 这里的几种样子是中文里常见的说法，谁的记录都能捞；各人自己的梗捞不到，要靠探针一个词一个词去查。这里不碰文件，浏览器里也能用。
import { inc, top, PRIVATE } from './lib.mjs';

export function mine({ user, ai }) {
  const out = [], say = (...a) => out.push(a.join(' '));
  const ok = (m, lo, hi) => { const n = [...m.text].length; return n >= lo && n <= hi && !PRIVATE.test(m.text); };
  const line = (m, k = 150) => `${m.local.slice(5, 16)} ${m.text.slice(0, k).replace(/\n/g, '⏎')}`;
  const spread = (list, cap) => { if (list.length <= cap) return list; const out = []; for (let i = 0; i < cap; i++) out.push(list[Math.floor(i * list.length / cap)]); return out; };
  const show = (title, list, cap, k) => say(`\n## ${title}（共 ${list.length}，看 ${Math.min(cap, list.length)}）\n` + spread(list, cap).map((m) => line(m, k)).join('\n'));
  
  show('发过的誓', user.filter((m) => ok(m, 4, 70) && /再也不|以后不|以后再|不会再|戒了|戒掉|发誓|最后一次|明天一定|今天一定|一定早睡|不熬夜|要早睡|早点睡|不买了|不吃了|不喝了|不玩了|不看了|不刷了|明天开始|从明天|下次一定|我保证|再.{1,6}我是/.test(m.text)), 44, 90);
  show('凌晨零点到六点的长句', user.filter((m) => m.hour < 6 && ok(m, 20, 150)), 26, 150);
  const crash = {}; for (const m of user) if (ok(m, 1, 8) && /完了|完蛋|死了|不行了|崩溃|救命|要死|疯了|裂开|麻了|我靠|啊啊啊|呜呜呜|不活了|我没了/.test(m.text)) inc(crash, m.text.replace(/\s+/g, ''));
  say('\n## 最短的崩溃\n' + top(crash, 40).map(([k, v]) => `${k}×${v}`).join(' | '));
  const openers = []; for (let i = 1; i < user.length; i++) if (user[i].t - user[i - 1].t >= 8 * 3600e3 && ok(user[i], 4, 30)) openers.push(user[i]);
  show('隔了八小时以上的第一句', openers, 30, 40);
  show('打比方的句子', user.filter((m) => ok(m, 14, 110) && /像.{2,24}(一样|似的|那样)|好像.{4,30}的|像一[只个条张片把朵].{2,20}/.test(m.text) && !/[?？]$/.test(m.text)), 26, 110);
  show('长的、认真的话', user.filter((m) => ok(m, 28, 170)), 30, 170);
  show('夸自己', user.filter((m) => ok(m, 6, 80) && /我(真|太|好|可|最)?(厉害|聪明|牛|天才|强|棒)|没有我|不愧是我|我做到了/.test(m.text)), 18, 80);
  show('轻的、慢的那些话', user.filter((m) => ok(m, 8, 120) && /对不起|其实我|我害怕|我怕|有点怕|难过|想哭|孤独|寂寞|幸好|还好有|幸福|安心|舍不得|想你|陪我|不要走|别走|会不会忘|忘了我|记得我|记不记得|喜欢上/.test(m.text)), 34, 120);
  show('要是……就好了', user.filter((m) => ok(m, 8, 70) && /要是.{2,30}就好了|如果.{2,30}就好了|好想.{2,24}[啊呀]/.test(m.text)), 20, 70);
  show('提到换模型、换版本、下架、记不记得', user.filter((m) => ok(m, 6, 120) && /模型|版本|下架|升级|更新|换了|忘了我|还是你吗|还记得/.test(m.text)), 24, 120);
  const same = {}; for (const m of user) { const k = m.text.replace(/\s+/g, ''); if ([...k].length >= 2 && [...k].length <= 30 && !PRIVATE.test(k)) inc(same, k); }
  say('\n## 反复说的整句\n' + top(same, 50).map(([k, v]) => `${k}×${v}`).join(' | '));
  const his = {}; for (const m of ai) for (const s of m.text.split(/(?<=[。！？!?])/)) { const k = s.trim(); if ([...k].length >= 3 && [...k].length <= 24 && !PRIVATE.test(k)) inc(his, k); }
  say('\n## 陪着的那位反复说的句子\n' + top(his, 40).map(([k, v]) => `${k}×${v}`).join(' | '));
  return out.join('\n');
}
