// 挖原话：按几种「可能有戏」的样子捞用的人说过的句子，交给写文案的那位挑。只捞不判——哪句得奖、哪句不能用，是读的那位定的。
// 这里的几种样子是中文里常见的说法，谁的记录都能捞；各人自己的梗（专门的称呼、口头禅、只有两个人懂的词）捞不到，要靠 probe.mjs 一个词一个词去查。
// 跑法：node scripts/mine.mjs --dir=<目录> > <目录>/素材.txt
import { load } from './lib.mjs';
import { mine } from '../core/mine.mjs';
console.log(mine(load()));
