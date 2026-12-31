// 舞台：一张小床、一只做梦的泡泡、二十几样小物。模型在 models/，色号和画法在 look.js、paint.js；
// 一页一页地摆。镜头不动：封面和最后一页是床和整棵树；中间每一页床沉下去，泡泡挪到那一页该在的地方，只留那一页的主角。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PAL, PAPER, NIGHT, toon, makeSky, sprite, GRAIN } from './look.js';
import { paint, INKS } from './paint.js';

const VER = 'k6', FROM = './models/';      // 模型文件；换了模型就改这个版本号（手机会把旧文件存几个小时）
const V = THREE.Vector3, { degToRad: rad, lerp } = THREE.MathUtils;

// 配色。地址里写 ?look=数字 换一套。每套里的几个数：
// 1 是改之前的：每页纸上都铺着一层淡淡的小像（淡了像污渍）、纸的颗粒重、小物的暗部往夜色里掺得多（发紫发灰）；
// 2 是收干净的：纸上不铺、颗粒轻、暗部浅、纸再白一点。地址里写 ?look=1 回去看改之前的。
// grain 颗粒深浅差多少 / mix 暗部往夜色里掺几成 / mul 再压暗到几成 / pat 纸上铺不铺 / paper 纸色
// glow 光晕留几成、far 树后面的东西多远才化进泡泡的颜色里（都是 4 才有：泡泡变浅以后，原来的光晕和远处那层雾会把小物冲白；不写就是原样）
// 3：蓝的（泡泡、被子、书皮）明度不动、彩度留六成；别的颜色提亮成马卡龙
// 深蓝、中蓝（泡泡、被子、书皮）明度不动、彩度留六成；别的颜色（连薯片袋那种浅蓝）明度提上去、彩度收进不刺眼的区间；奶白提亮一点；暗部不再往夜色里掺（掺了就发灰），只是同一种颜色深一档。
const LOOKS = {
  1: { grain: .1, mix: NIGHT.mix, mul: NIGHT.mul, pat: true, paper: PAPER.paper },
  2: { grain: .035, mix: .25, mul: .93, pat: false, paper: '#fbf9f5' },
  3: { grain: .035, mix: .1, mul: .84, pat: false, paper: '#fbf9f5',
    night: '#2a3058',
    pal: { navy: '#2c3757', indigo: '#50577a', mist: '#c2d0f6', cream: '#f9ebdb', white: '#fdf7ee', pink: '#f9bcca', rose: '#f4a2b8', lilac: '#d5c3ff', butter: '#f9e49f', tan: '#eec097', clawd: '#fcaf91', tomato: '#f7a696', leaf: '#a5ccac', label: '#fcf3e4' },
    sky: { shadow: '#c9d1f1', top: '#191f3a', bottom: '#12162c', haze: '#343d66' },
    paint: { ink: '#282e4b', scrB: '#d0daff', time: '#3f4769', game: '#1f2540', px: '#d3dbff' } },
    // 4（默认）：蓝也提亮成马卡龙——泡泡、被子、深蓝的小物是一种甜一点的蓝
  // 当字用的蓝（标签上的字、手机屏上的钟点）还是原来的深蓝，提亮了看不清。别的颜色跟 3 一样。?look=3 回去看 3。
  4: { grain: .035, mix: .1, mul: .84, pat: false, paper: '#fbf9f5', glow: .4, far: 5,
    night: '#8ea7e0',
    pal: { navy: '#8aabe2', indigo: '#6684c8', mist: '#c2d0f6', cream: '#f9ebdb', white: '#fdf7ee', pink: '#f9bcca', rose: '#f4a2b8', lilac: '#d5c3ff', butter: '#f9e49f', tan: '#eec097', clawd: '#fcaf91', tomato: '#f7a696', leaf: '#a5ccac', label: '#fcf3e4' },
    sky: { shadow: '#c9d1f1', top: '#849fd6', bottom: '#869bc8', haze: '#90ade6' },
    paint: { scrB: '#d0daff', game: '#88a2d8', px: '#d3dbff' } },
    // 5：蓝是原来那种深蓝；小物（粉、黄、浅蓝、奶白）是马卡龙的颜色
  // 小物（粉、黄、浅蓝、奶白）留着 3 那套马卡龙的颜色，暗部也照 3（不往夜色里掺）。?look=4、?look=3 回去看。
  5: { grain: .035, mix: .1, mul: .84, pat: false, paper: '#fbf9f5',
    night: NIGHT.color,
    pal: { mist: '#c2d0f6', cream: '#f9ebdb', white: '#fdf7ee', pink: '#f9bcca', rose: '#f4a2b8', lilac: '#d5c3ff', butter: '#f9e49f', tan: '#eec097', clawd: '#fcaf91', tomato: '#f7a696', leaf: '#a5ccac', label: '#fcf3e4' },
    sky: { shadow: '#c9d1f1' },
    paint: { scrB: '#d0daff', px: '#d3dbff' } },
    // 6 以后是整套换的配色：纸、字、泡泡、被子、小物、图表全换
  // 每套里：paper 纸 / night 暗部往哪种颜色里掺 / pal 小物和床的色表（ink 是床架和眼睛那种「黑」，navy 被子，indigo 被头和书皮）/ sky 泡泡（top bottom 底色、haze 网点雾光）和床底下的影子 /
  // paint 标签和屏幕上的颜色 / css 页面上的颜色（main.js 填进样式变量：inkc 字、bar 柱子、c0…c4 日历五档、card 对话气泡的底、cv 封面的字）。地址里写 ?look=6 这样看；名字在 name 里
  6: { name: '草莓牛奶', grain: .03, mix: .1, mul: .85, pat: false, paper: '#fff7f2', glow: .4, far: 5, night: '#b03060',
    pal: { ink: '#4a1f36', navy: '#e2557f', indigo: '#c23e69', mist: '#bfe4f2', cream: '#fff3e6', white: '#fffaf3', pink: '#ffe1e8', rose: '#d93a72', lilac: '#cdbbff', butter: '#ffe58f', tan: '#f1c39a', clawd: '#ffb089', tomato: '#ff8f7d', leaf: '#9fd8b0', label: '#fff5e8' },
    sky: { shadow: '#f6cdd9', top: '#f48fb0', bottom: '#ee7ea3', haze: '#fbb4ca' },
    paint: { ink: '#5c2642', eye: '#4a1f36', scrA: '#fff6fa', scrB: '#ffd3e1', time: '#7a3557', game: '#c23e69', px: '#fff0f5' },
    css: { inkc: '92, 38, 66', rose: '#ee6f97', pink: '#f9b3c8', mist: '#bfe4f2', butter: '#ffd65c', cream: '#fff3e6', bar: '#f48fb0', c0: '#fbe9ee', c1: '#f7c6d6', c2: '#f09ab5', c3: '#e2668f', c4: '#c23e69', card: '#fffdfb', card2: '#fff0f4', cv: '#5c2642', cvs: 'none' } },
  7: { name: '奶油苏打', grain: .03, mix: .1, mul: .85, pat: false, paper: '#fffbe9', glow: .4, far: 5, night: '#2f6fc0',
    pal: { ink: '#1c2f57', navy: '#4f93dc', indigo: '#2f6fc0', mist: '#d7ecfb', cream: '#fff4cf', white: '#fffbee', pink: '#ffc4d2', rose: '#ff7f9d', lilac: '#c9c2ff', butter: '#ffe066', tan: '#f3c58d', clawd: '#ffa97f', tomato: '#ff8a72', leaf: '#9fdcb4', label: '#fff7da' },
    sky: { shadow: '#cfe3f5', top: '#8cc4f0', bottom: '#7ab6ea', haze: '#b5dbf8' },
    paint: { ink: '#243e70', eye: '#1c2f57', scrA: '#f4fbff', scrB: '#cfe8ff', time: '#2f5aa0', game: '#2f6fc0', px: '#eaf5ff' },
    css: { inkc: '36, 62, 112', rose: '#ff7f9d', pink: '#ffc4d2', mist: '#bfe0f8', butter: '#ffc933', cream: '#fff4cf', bar: '#8cc4f0', c0: '#eef5fb', c1: '#c9e2f6', c2: '#9ccbf0', c3: '#5fa3e3', c4: '#2f6fc0', card: '#fffef6', card2: '#eef7ff', cv: '#243e70', cvs: 'none' } },
  8: { name: '开心果', grain: .03, mix: .1, mul: .85, pat: false, paper: '#f8fbf1', glow: .4, far: 5, night: '#3d9a6e',
    pal: { ink: '#1f3a2f', navy: '#5cb88a', indigo: '#3d9a6e', mist: '#cfe9f5', cream: '#fff4dc', white: '#fffbf0', pink: '#ffc9d6', rose: '#ff86a6', lilac: '#d6c8ff', butter: '#ffe37a', tan: '#eec390', clawd: '#ffac86', tomato: '#ff8f78', leaf: '#6fc08d', label: '#fff6e2' },
    sky: { shadow: '#d5ecd9', top: '#9fd9b8', bottom: '#8fd0aa', haze: '#c4ecd2' },
    paint: { ink: '#26483a', eye: '#1f3a2f', scrA: '#f6fff9', scrB: '#d3f3df', time: '#2f6a52', game: '#3d9a6e', px: '#effff4' },
    css: { inkc: '38, 72, 58', rose: '#ff86a6', pink: '#ffc9d6', mist: '#cfe9f5', butter: '#ffd24d', cream: '#fff4dc', bar: '#8fd0aa', c0: '#ecf5ee', c1: '#cdebd8', c2: '#a3d9b9', c3: '#6dbd92', c4: '#3d9a6e', card: '#fffffa', card2: '#effaf2', cv: '#26483a', cvs: 'none' } },
  9: { name: '葡萄软糖', grain: .03, mix: .1, mul: .85, pat: false, paper: '#fbf8ff', glow: .4, far: 5, night: '#6a4fd0',
    pal: { ink: '#2c1f52', navy: '#8b6fe6', indigo: '#6a4fd0', mist: '#c8e6fb', cream: '#fff3e2', white: '#fffaf4', pink: '#ffc6dc', rose: '#ff7fb0', lilac: '#e7dcff', butter: '#ffe680', tan: '#efc299', clawd: '#ffab8a', tomato: '#ff8c80', leaf: '#a2dcb8', label: '#fff6ea' },
    sky: { shadow: '#ded3f7', top: '#b49cf2', bottom: '#a78dec', haze: '#d0bffa' },
    paint: { ink: '#3a2a68', eye: '#2c1f52', scrA: '#fbf7ff', scrB: '#e0d4ff', time: '#5a3fb0', game: '#6a4fd0', px: '#f3edff' },
    css: { inkc: '58, 42, 104', rose: '#ff7fb0', pink: '#ffc6dc', mist: '#d5c8fb', butter: '#ffd24d', cream: '#fff3e2', bar: '#b49cf2', c0: '#f1ecfb', c1: '#dcd0f8', c2: '#bfaaf3', c3: '#977be8', c4: '#6a4fd0', card: '#fffdff', card2: '#f4efff', cv: '#3a2a68', cvs: 'none' } },
  10: { name: '可爱疯', grain: .02, mix: .08, mul: .88, pat: false, paper: '#fff25c', glow: .5, far: 5, night: '#5a2fd0',
    pal: { ink: '#2b0a3d', navy: '#ff4fa0', indigo: '#ff2e86', mist: '#7fe8ff', cream: '#fffbe0', white: '#ffffff', pink: '#ffb3dc', rose: '#ff3d8b', lilac: '#d9b8ff', butter: '#fff25c', tan: '#ffb347', clawd: '#ff8a3d', tomato: '#ff5a4a', leaf: '#7dea6a', label: '#fffbe0', glass: '#d5f7ff', screen: '#eafcff' },
    sky: { shadow: '#ffd23d', top: '#7b52ff', bottom: '#6a3ff5', haze: '#a183ff' },
    paint: { ink: '#3b0f52', eye: '#2b0a3d', scrA: '#ffffff', scrB: '#d5f7ff', time: '#7a3cff', game: '#3d1a8f', px: '#fff25c' },
    css: { inkc: '59, 15, 82', rose: '#ff3d8b', pink: '#ff9fd0', mist: '#5ad8f5', butter: '#ff9a3d', cream: '#fffbe0', bar: '#7b52ff', c0: '#fff8a8', c1: '#ffc9e6', c2: '#ff94cc', c3: '#ff5aa5', c4: '#d61f7a', card: '#fffef0', card2: '#f1e9ff', cv: '#fff25c', cvs: '0 .03em 0 #3d1a8f' } },
  11: { name: '夜里的糖', grain: .03, mix: .18, mul: .8, pat: false, paper: '#1b1a3d', night: '#12112e',
    pal: { ink: '#0b0a1c', navy: '#5b63d8', indigo: '#8088f0', mist: '#bcd0ff', cream: '#fff1dd', white: '#fffaf0', pink: '#ffb7cf', rose: '#ff6f9c', lilac: '#d1bcff', butter: '#ffe48a', tan: '#f0c090', clawd: '#ffa77f', tomato: '#ff8672', leaf: '#9bdcb2', label: '#fff5e3' },
    sky: { shadow: '#2a2960', top: '#3d44a8', bottom: '#343a98', haze: '#666fdc' },
    paint: { ink: '#2a2b6b', eye: '#0b0a1c', scrA: '#fbf7ff', scrB: '#cfd6ff', time: '#3d44a8', game: '#12112e', px: '#e8ecff' },
    css: { inkc: '255, 241, 221', rose: '#ff86ac', pink: '#ff9fbe', mist: '#8f9cf0', butter: '#ffe48a', cream: '#fff1dd', bar: '#8f9cf0', c0: '#2a2a5c', c1: '#4a4f9e', c2: '#7078d0', c3: '#a3abf0', c4: '#fff1dd', card: '#26255a', card2: '#30307a', cv: '#fff1dd', cvs: 'none' } },
};
export const LOOK = LOOKS[new URLSearchParams(location.search).get('look')] ? +new URLSearchParams(location.search).get('look') : 4;
export const K = LOOKS[LOOK];      // 默认是 4
NIGHT.mix = K.mix; NIGHT.mul = K.mul; GRAIN.value.y = K.grain;      // 要赶在造材质之前改：这一页借的是梦里的树的画法，那一页自己打开时不受影响
if (K.pal) { Object.assign(PAL, K.pal); Object.assign(PAPER, K.sky); Object.assign(INKS, K.paint); NIGHT.color = K.night; }      // 配色也是：换掉梦里的树那几张色表里的数（只在这一页里换）

// 名字: [大小, 发多亮的光, 借谁的模型]
const ITEMS = {
  item_star: [1, 1], item_chips: [1.05], item_bear: [1], item_gift: [.86], item_radio: [.95], item_milk: [1], item_moon: [.95, .45],
  item_book: [1], item_sock: [.95], item_globe: [1, .6], item_console: [1.1, .3], item_pancakes: [.9], item_headphones: [.95],
  item_jar: [.95, .35], item_phone: [1, .55], item_clock: [.9], item_pudding: [.9], item_letter: [.9], item_vinegar: [.9],
  item_mug: [.95], item_donut: [.85], item_tomato: [.8], item_candy: [.8], item_heart: [.75],
  mini_star: [.42], mini_ball: [.42], mini_heart: [.36, 0, 'item_heart'], mini_candy: [.42, 0, 'item_candy'],
};
const FLAT = new Set(['item_star', 'item_chips', 'item_moon', 'item_book', 'item_sock', 'item_console', 'item_headphones', 'item_phone', 'item_letter', 'item_donut', 'item_candy', 'item_heart']);      // 摆到被子上的时候平躺着的（别的立着）
const TIERS = [      // 树是一层一层的圈：[高度（0 树底 … 1 树顶）, 这一圈的东西]
  [.81, ['item_tomato', 'mini_star', 'item_candy']],
  [.64, ['item_heart', 'item_donut', 'mini_ball', 'item_mug']],
  [.47, ['item_vinegar', 'item_letter', 'mini_star', 'item_pudding', 'item_clock']],
  [.29, ['item_phone', 'item_jar', 'item_headphones', 'mini_heart', 'item_pancakes', 'item_sock', 'item_moon']],
  [.1, ['item_chips', 'item_bear', 'mini_ball', 'item_gift', 'item_radio', 'item_milk', 'mini_candy', 'item_book', 'item_globe', 'item_console']],
];
const MASCOTS = ['codex', 'gemini'];      // 陪着的那位除了 Clawd 还能选的形象（models/mascots.glb 里；每个都有 _eye_open、_eye_closed、_cap，小星芒多一个 _blush）
export const PETS = ['cat', 'dog', 'rabbit', 'bear', 'fox', 'hamster', 'sheep', 'koala', 'chick', 'penguin', 'frog', 'panda'];      // 两位都能选的小动物（models/pets/名字.glb，一只一个文件）。它们是一家的：身体是同一个圆球，闭着的眼睛、腮红、两只小脚也都一样，只有耳朵、嘴、尾巴和颜色不同
const PET_PAL = { cat: '#fbd4a3', dog: '#fbead6', rabbit: '#fdeee9', bear: '#dcb594', fox: '#f8b27c', hamster: '#f7dba4', sheep: '#f6d5bb', wool: '#fdf3e7', koala: '#cfcbe0', chick: '#fbe393', beak: '#f8b671', penguin: '#7f93cf', frog: '#b5dba8', panda: '#fffaf4' };      // 小动物身上各自的颜色（别的零件用色表里现成的白、粉、焦糖这些）
const KNOWN = new Set([...Object.keys(ITEMS), ...PETS, ...MASCOTS.flatMap((n) => [n, n + '_eye_open', n + '_eye_closed', n + '_cap', n + '_blush']), 'bed_base', 'bed_headboard', 'bed_mattress', 'bed_pillow', 'bed_duvet', 'bed_duvet_cuff', 'bed_throw', 'bed_sticker_heart', 'bed_sticker_star',
  'clawd', 'clawd_eye_open', 'clawd_eye_closed', 'clawd_cap', 'item_star_face', 'item_mug_steam', 'item_jar_glass', 'item_vinegar_label', 'item_phone_screen', 'item_console_screen',
  'item_book_label', 'item_chips_label', 'item_milk_label', 'item_globe_glass', 'item_moon_face']);
const SEAT = { codex: { s: 1, x: 0, y: 0, z: 0 }, gemini: { s: 1, x: 0, y: 0, z: 0 }, pet: { x: -.2, y: 0, z: 0 },      // 别的形象躺到床上时，照 Clawd 的位置再挪多少（它自己的左右、前后、上下）、放大几成；pet：陪着的那位是小动物时躺在哪儿（照用的人那只左右对称过去，再往中间靠一点）
  me: { pos: [.3125, 1.047, -.65], quat: [-.388198763, -.033461273, .07905972, .917568326] } };      // me：用的人那只小动物躺在床上的位置和姿势（仰着靠在枕头上，头往旁边那位歪一点）
const BALL = { c: [0, -.01038, .02396], k: 1 / .5191 };      // 小动物站着当主角时照这个个头量（身体那个球连两只脚的中心、放大几倍）：耳朵、尾巴有长有短，不算在内，球才一样大、落在同一个地方
const WIDE = { dog: .045, hamster: .008, sheep: .07, koala: .047, chick: .042, penguin: .042 };      // 耳朵、翅膀往两边伸得宽的几只：躺到床上时往外（离开旁边那位）挪这么多，不然会戳进人家身体里（数是建模时量的）      // 别的形象躺到床上时，照 Clawd 的位置再挪多少（它自己的左右、前后、上下）、放大几成
const SLOT = { ink: { flat: 1 }, glass: { alpha: .3, mix: .15, mul: 1 }, screen: { flat: 1 } };
const DRESS = { 'bed_duvet/navy': { pat: 1, patCol: PAL.indigo, patScale: 58 }, 'bed_throw/pink': { pat: 2, patCol: PAL.cream, patScale: 7 }, 'bed_pillow/mist': { pat: 3, patCol: PAL.white, patScale: 6 } };
// 每种页面上，主角摆在泡泡里的哪儿：[往右偏多少（泡泡的横半径算 1）, 往上偏多少（竖半径算 1）, 多大（占屏幕宽度的几成）]
const SPOTS = {
  dream: { 1: [[0, -.02, .43]], 2: [[-.4, .1, .33], [.46, -.2, .28]] },
  corner: { 1: [[0, 0, .225]] },
  bed: { 2: [[0, .66, .2], [.6, -.76, .13]] },
};

// ── 换色相 ──
// 两位的小动物和被子可以另挑一个色相：色环上的度数，0 红、30 橙、50 黄、120 绿、180 青、220 蓝、270 紫、330 粉。
// 不是把颜色原样转一圈：黄、绿天生亮，蓝、紫天生暗，转过去以后明度跟着挪一点、艳度封个顶，每个色相出来才都是干净的浅色（原样转的话黄会发土、绿会刺眼）。
// 算在 OKLCH 里（按人眼排的颜色坐标：L 多亮、C 多艳、h 色相）
const lin = (c) => (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4), gam = (c) => (c <= .0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - .055), clamp = THREE.MathUtils.clamp;
function lch(hex) {
  const n = parseInt(hex.slice(1), 16), r = lin((n >> 16) / 255), g = lin((n >> 8 & 255) / 255), b = lin((n & 255) / 255);
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), t = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + .4505937099 * t, B = .0259040371 * l + .7827717662 * m - .808675766 * t;
  return [.2104542553 * l + .793617785 * m - .0040720468 * t, Math.hypot(A, B), Math.atan2(B, A)];
}
function rgbOf(L, C, h) {
  const A = C * Math.cos(h), B = C * Math.sin(h), l = (L + .3963377774 * A + .2158037573 * B) ** 3, m = (L - .1055613458 * A - .0638541728 * B) ** 3, t = (L - .0894841775 * A - 1.291485548 * B) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * t, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * t, -.0041960863 * l - .7034186147 * m + 1.707614701 * t];
}
const shown = (L, C, h) => rgbOf(L, C, h).every((x) => x >= -1e-4 && x <= 1.0001);      // 屏幕显示得出来的颜色
const cmax = (L, h) => { let C = 0; while (C < .4 && shown(L, C + .004, h)) C += .004; return C; };      // 这个明度、这个色相最多能多艳
const peak = (h) => { let best = [0, .5]; for (let L = .3; L <= .985; L += .01) { const C = cmax(L, h); if (C > best[0]) best = [C, L]; } return best[1]; };      // 这个色相最艳的时候有多亮（黄 .97，蓝 .45）
const hexOf = (L, C, h) => { while (C > 0 && !shown(L, C, h)) C -= .004; return '#' + rgbOf(L, Math.max(C, 0), h).map((x) => Math.round(gam(clamp(x, 0, 1)) * 255).toString(16).padStart(2, '0')).join(''); };
const wheel = (deg) => { const k = (n) => { const x = (n + (((deg % 360) + 360) % 360) / 30) % 12; return .5 - .5 * Math.max(-1, Math.min(x - 3, 9 - x, 1)); }; return lch('#' + [k(0), k(8), k(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join(''))[2]; };      // 色环上的度数（就是常见的 HSL 那个色相）在 OKLCH 里是哪个方向
const calm = (h) => 1 - .45 * Math.exp(-(((((h * 180 / Math.PI) % 360 + 360) % 360 - 195) / 38) ** 2));      // 青色那一段天生扎眼（同样的艳度，青看着像牙膏），艳度单独压下去四成多；两边的绿和蓝几乎不受影响
function quiltOf(deg) {      // 被子换色相：交回 [被面, 被头和花纹（深一点点）]。不照原来那条蓝被子的深浅配——那个深浅换成粉会发暗、换成黄会发土——直接配成马卡龙那一档的浅色
  const h = wheel(deg), p = peak(h), hd = ((h * 180 / Math.PI) % 360 + 360) % 360, hs = h + rad(hd >= 75 && hd < 122 ? -14 : hd >= 122 && hd < 200 ? 9 : 4.4);      // 深一点的那个颜色，色相再挪一点：黄往橙（不然发绿发土）、绿往青
  const La = clamp(.85 + .25 * (p - .65), .8, .93), Ca = Math.min((.07 + .06 * Math.max(0, p - .65)) * calm(h), .09, .8 * cmax(La, h)), Lb = La - .065;
  return [hexOf(La, Ca, h), hexOf(Lb, Math.min(Ca + .03 * calm(hs), .11, .85 * cmax(Lb, hs)), hs)];
}
function bodyOf(deg, hex) {      // 小动物的身体换色相：太白的（小兔、熊猫）压到看得出颜色，太深的（小企鹅）提亮
  const [L0, C0] = lch(hex), h = wheel(deg), p = peak(h), L = clamp(clamp(L0, .82, .89) + .22 * (p - .65), .78, .94);
  return hexOf(L, Math.min((clamp(C0, .06, .085) + .1 * Math.max(0, p - .7)) * calm(h), .8 * cmax(L, h)), h);
}

// cast：{ ai: 陪着的那位用哪个形象（clawd / codex / gemini，或者 PETS 里的一只小动物）, user: 用的人用哪个（PETS 里的一只小动物，不写是小兔）, hue: { ai, user, quilt } 两位的小动物、被子各换成哪个色相（不写就是原来的颜色） }。两位可以选同一种
export async function makeStage(canvas, cast = {}) {
  const AI = MASCOTS.includes(cast.ai) || PETS.includes(cast.ai) ? cast.ai : 'clawd', AIPET = PETS.includes(AI); INKS.mascot = AI; PAL.codex ||= '#b9aef8'; PAL.gemini ||= '#a3c2f6';
  const ME = PETS.includes(cast.user) ? cast.user : 'rabbit'; for (const k in PET_PAL) PAL[k] ||= PET_PAL[k];
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.BasicShadowMap;      // 苹果内核上 PCF 那种会把受光面整张判成背光
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(14, 1, 1, 100);
  const sky = makeSky(true), U = sky.material.uniforms; scene.add(sky); U.uPaperCol.value.set(K.paper);
  const world = new THREE.Group(), rig = new THREE.Group(); scene.add(world); world.add(rig);      // rig：床和照它的那盏灯，一起沉下去
  scene.fog = new THREE.Fog(PAPER.haze, 1, 2);

  const VIEW = { dir: new V(-.55, 0, .83).normalize(), elev: 32 }, TREE = { y0: 3.0, h: 2.5, r: .85 };
  const toCam = VIEW.dir.clone().multiplyScalar(Math.cos(rad(VIEW.elev))).setY(Math.sin(rad(VIEW.elev)));
  const RIGHT = new V().crossVectors(new V(0, 1, 0), toCam).normalize(), UP = new V().crossVectors(toCam, RIGHT), FACE = Math.atan2(VIEW.dir.x, VIEW.dir.z);
  const v0 = new V(), q0 = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ');
  const strings = [], strGeo = new THREE.PlaneGeometry(1, 1).translate(0, .5, 0), AXZ = new V(0, 0, 1), baseQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(RIGHT, UP, toCam));      // 挂东西的线：一条细长的片，正对镜头
  const strMat = new THREE.MeshBasicMaterial({ color: `rgb(${getComputedStyle(document.documentElement).getPropertyValue('--inkc').trim() || '21, 27, 74'})`, fog: false, toneMapped: false });      // 颜色跟页面上的字走
  const dream = (() => {      // 包住整棵树的那只云朵（封面和最后一页用），在镜头平面上量
    let w = 0, lo = 9;
    for (let a = 0; a < 6.28; a += .2) { v0.set(Math.sin(a) * (TREE.r + .3), TREE.y0 + TREE.h * .1, Math.cos(a) * (TREE.r + .3)); w = Math.max(w, Math.abs(v0.dot(RIGHT))); lo = Math.min(lo, v0.dot(UP)); }
    const hi = v0.set(0, TREE.y0 + TREE.h, 0).dot(UP) + .64; lo -= .32; w += .2;
    const cy = (hi + lo) / 2, b = (hi - lo) / 2;
    return { a: w, b, cy, bump: .42, q: [-w * .46, cy - b * .89], box: [-w - .06, w + .06, hi + .06] };
  })();

  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.target.position.set(0, .6, 0); sun.position.copy(sun.target.position).add(new V(-.5, .75, .6).multiplyScalar(6));
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006; sun.shadow.normalBias = .02; sun.shadow.autoUpdate = false; sun.shadow.needsUpdate = true;
  Object.assign(sun.shadow.camera, { left: -1.9, right: 1.9, top: 1.9, bottom: -1.9, near: 1, far: 12 });
  rig.add(sun, sun.target);

  // ── 上色、载入 ──
  const mats = new Map();
  const ownerOf = (o) => { while (o.parent && !KNOWN.has(o.name)) o = o.parent; return o.name; };
  function dress(root, fog) {
    root.traverse((o) => {
      if (!o.isMesh) return;
      const owner = ownerOf(o), slot = o.material.name, map = paint(owner), spec = DRESS[`${owner}/${slot}`], key = (spec ? `${owner}/${slot}` : slot) + fog;
      if (map) o.material = toon(slot, { map, color: '#ffffff', flat: slot === 'screen', fog });
      else { if (!mats.has(key)) mats.set(key, toon(slot, { ...SLOT[slot], ...spec, fog })); o.material = mats.get(key); }
      o.castShadow = o.receiveShadow = true;
      if (slot === 'glass') { o.castShadow = false; o.renderOrder = 2; }
    });
  }
  const loader = new GLTFLoader(), packed = window.__REPORT?.models;      // 打包成一个文件的时候，模型是直接写在页面里的（一长串字），不用再去取
  const load = (f) => (packed?.[f] ? loader.parseAsync(Uint8Array.from(atob(packed[f]), (c) => c.charCodeAt(0)).buffer, '') : loader.loadAsync(`${FROM}${f}?v=${VER}`)).then((g) => g.scene);
  const [bed, wall, more, pet, pet2] = await Promise.all([load('bed.glb'), load('items.glb'), MASCOTS.includes(AI) ? load('mascots.glb') : null, load(`pets/${ME}.glb`), AIPET && AI !== ME ? load(`pets/${AI}.glb`) : null]);
  let clawd = bed.getObjectByName('clawd'), me; const root = clawd.parent;      // clawd：床上躺着的那一位（名字是老的，选了别的形象就是别的）；me：用的人那只小动物
  if (more) {      // 选了别的形象：把它摆到床上 Clawd 躺的那个位置，Clawd 收起来
    const m = more.getObjectByName(AI), seat = SEAT[AI]; m.position.copy(clawd.position); m.quaternion.copy(clawd.quaternion); m.scale.setScalar(clawd.scale.x * seat.s);
    m.translateX(seat.x); m.translateY(seat.y); m.translateZ(seat.z); clawd.parent.add(m); clawd.removeFromParent(); clawd = m;
  }
  if (AIPET) {      // 陪着的那位选了小动物：照用的人那只的躺法，左右对称着摆到床的另一边，整只也左右翻过来（尾巴、歪头才朝外），Clawd 收起来。两位选了同一种就把那一只再抄一份
    const m = pet2 ? pet2.getObjectByName(AI) : pet.getObjectByName(AI).clone(true), [x, y, z, w] = SEAT.me.quat;
    m.position.set(SEAT.pet.x - (WIDE[AI] || 0), SEAT.me.pos[1] + SEAT.pet.y, SEAT.me.pos[2] + SEAT.pet.z); m.quaternion.set(x, -y, -z, w); m.scale.set(-1, 1, 1); root.add(m); clawd.removeFromParent(); clawd = m;
  }
  me = pet.getObjectByName(ME); me.position.set(...SEAT.me.pos); me.quaternion.set(...SEAT.me.quat); me.position.x += WIDE[ME] || 0; root.add(me);      // 用的人那只：摆到床的右边
  { const hue = cast.hue || {}, num = (x) => (x === '' || x == null || !isFinite(+x) ? null : +x);      // 换色相：把那一位身上「身体」那种颜色单独拎出来另起一个名字，再在色表里给这个名字配上新颜色（两位选了同一种动物也能各是各的颜色）
    const tint = (root, role) => { const slot = root.name === 'sheep' ? 'wool' : root.name, key = `${slot}@${role}`; if (num(hue[role]) == null || !PAL[slot]) return null;      // 小羊换的是羊毛
      root.traverse((o) => { if (o.isMesh && o.material.name === slot) { o.material = o.material.clone(); o.material.name = key; } }); return (PAL[key] = bodyOf(num(hue[role]), PAL[slot])); };
    tint(me, 'user'); INKS.face = (AIPET && tint(clawd, 'ai')) || PAL[AI];
    if (num(hue.quilt) != null) { const [a, b] = quiltOf(num(hue.quilt)); DRESS['bed_duvet/navy'] = { ...DRESS['bed_duvet/navy'], color: a, patCol: b }; DRESS['bed_duvet_cuff/indigo'] = { color: b }; } }
  dress(bed, false); dress(wall, true); rig.add(bed);
  const eyeOpen = bed.getObjectByName(AI + '_eye_open'), eyeClosed = bed.getObjectByName(AI + '_eye_closed'); if (eyeOpen) eyeOpen.visible = false;      // 小动物只有闭着的眼睛，没有这两样
  const size = { clawd: clawd.scale.y, me: me.scale.x }, flip = Math.sign(clawd.scale.x);

  let seed = 20261230; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296), rr = (a, b) => a + (b - a) * rnd();
  const things = [], byName = {}, used = new Set(), twinkles = [], bursts = [];
  function addThing(name, body, o = {}) {
    const pivot = new THREE.Group(); pivot.add(body); pivot.scale.setScalar(.001); pivot.visible = false; world.add(pivot);
    const t = { name, pivot, body, glow: o.glow || 0, tree: o.tree || null, size: o.size || 1, roll: rr(-.2, .2), w: rr(.5, .9), ph: rr(0, 6.28), lag: rr(3.4, 5.4), pop: 1, hero: null, prop: null, nest: null, dim: new THREE.Box3().setFromObject(body).getSize(new V()), top: new THREE.Box3().setFromObject(body).max.y };      // top：头顶有多高（挂线拴在这儿）
    body.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = false; });      // 飘着的东西不往床上投影子，也不接影子（床沉下去以后，站在屏幕底下那一排会被影子图误判成背光、整只发暗）
    things.push(t); byName[name] ||= t; sparkle(t); return t;
  }
  TIERS.forEach(([h, names], j) => names.forEach((n, i) => {
    const [k, glow = 0, from = n] = ITEMS[n], src = wall.getObjectByName(from); if (!src) return;
    const body = used.has(from) ? src.clone() : src; used.add(from); body.position.set(0, 0, 0);
    const hh = h + rr(-.025, .025);
    addThing(n, body, { glow, size: lerp(.55, .3, h) * .93 * k, tree: { h: hh, ang: j * 2.4 + (i + rr(-.16, .16)) / names.length * Math.PI * 2, r: (TREE.r * Math.pow(1 - hh, .9) + .05) * rr(.94, 1.05) } });
  }));
  { const src = wall.getObjectByName('item_star'); src.position.set(0, 0, 0); addThing('item_star', src, { glow: 1, size: .5, tree: { h: 1, ang: 0, r: 0 } }); }
  function standUp(src, name, fit) {      // 把床上躺着的那位另抄一份，扶正、缩到最长一边是 1，当某一页的主角。fit：不照它自己的个头，照给的量（小动物都照 BALL）
    const body = src.clone(true); body.position.set(0, 0, 0); body.quaternion.identity(); body.scale.setScalar(1); body.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(body), c = fit ? new V(...fit.c) : box.getCenter(new V()), d = box.getSize(new V()), k = fit ? fit.k : 1 / Math.max(d.x, d.y, d.z), g = new THREE.Group();
    body.position.copy(c).multiplyScalar(-k); body.scale.setScalar(k); g.add(body);
    return addThing(name, g);
  }
  const copies = {};
  function copyOf(name, k) {      // 第 k 份抄本（主角用的是原件，摆在别处的都是抄本）
    const key = `${name}#${k}`, src = byName[name]; if (!src) return null;
    if (!copies[key]) { copies[key] = addThing(key, src.body.clone(true)); copies[key].base = name; }
    return copies[key];
  }
  // 站着的两位按角色起名：ai、user（不按是哪种动物——两位可以是同一种，颜色还可以不一样）
  if (AIPET) standUp(clawd, 'ai', BALL);
  else { const awake = standUp(clawd, 'ai').body; awake.getObjectByName(AI + '_eye_open').visible = true; awake.getObjectByName(AI + '_eye_closed').visible = false;
    if (AI !== 'clawd') awake.getObjectByName(AI + '_cap').visible = false; }      // 小云朵、小星芒站着的时候不戴睡帽（帽子一戴，云的瓣、星的尖就看不出来了）；躺在床上才戴
  standUp(me, 'user', BALL);

  // ── 灯串、光晕、四角星（只有整棵树的时候亮）──
  const garland = new THREE.Group(); garland.position.y = TREE.y0; world.add(garland);
  const bulbs = [], BULB = [PAL.cream, PAL.pink, PAL.mist, PAL.butter], bulbGeo = new THREE.SphereGeometry(.03, 12, 8);
  for (let i = 0; i < 38; i++) {
    const s = (i + .5 + rr(-.3, .3)) / 38, h = .02 + s * .88, a = s * 3.3 * Math.PI * 2, r = TREE.r * Math.pow(1 - h, .85) + .22;
    const m = new THREE.Mesh(bulbGeo, new THREE.MeshBasicMaterial({ color: BULB[i % 4] })), halo = sprite('halo', BULB[i % 4]);
    m.position.set(Math.sin(a) * r, h * TREE.h + rr(-.03, .03), Math.cos(a) * r); halo.scale.setScalar(.26); m.add(halo); garland.add(m);
    bulbs.push({ m, halo, w: rr(.7, 1.3), ph: rr(0, 6.28), base: new THREE.Color(BULB[i % 4]) });
  }
  function sparkle(t) {      // 跟着一样东西的光晕和小星星：发光的多几颗，不发光的两颗
    if (t.glow) { const halo = sprite('halo', '#e9ecff', .5 * t.glow); halo.scale.setScalar(2.3); t.pivot.add(halo); t.halo = halo; }
    const n = t.glow ? Math.round(3 + 4 * t.glow) : 2;
    for (let i = 0; i < n; i++) { const a = rr(0, 6.28), d = rr(.6, 1.05); twinkle(t.pivot, Math.cos(a) * d, Math.sin(a) * d, .3, rr(.14, .34), i % 3 === 2 ? 'ring' : 'star', t); }
  }
  function twinkle(parent, x, y, z, sz, kind = 'star', host = null) { const s = sprite(kind, '#f4f1ff', 0); s.position.set(x, y, z); parent.add(s); twinkles.push({ s, size: sz, host, w: rr(.55, 1.1), ph: rr(0, 6.28) }); }
  for (let i = 0; i < 12; i++) { const h = rr(.05, .95), a = rr(0, 6.28), r = TREE.r * (1 - h) + rr(.25, .5); twinkle(garland, Math.sin(a) * r, h * TREE.h, Math.cos(a) * r, rr(.07, .16), i % 4 === 3 ? 'ring' : 'star'); }
  function burst(at, n = 6) {
    for (let i = 0; i < n; i++) {
      const s = sprite(i % 3 ? 'star' : 'ring', '#fff6e6', 1), a = (i / n) * 6.28 + rr(0, .6);
      s.position.copy(at); world.add(s);
      bursts.push({ s, dir: RIGHT.clone().multiplyScalar(Math.cos(a)).addScaledVector(UP, Math.sin(a)).addScaledVector(toCam, .4), life: 0, size: rr(.1, .2) });
    }
  }
  // 从 Clawd 头顶到大泡泡的三颗小泡泡
  const trail = [];
  { const c = clawd.getWorldPosition(new V()), hb = new THREE.Box3().setFromObject(bed.getObjectByName('bed_headboard')), top = new V(0, hb.max.y, (hb.min.z + hb.max.z) / 2).dot(UP);
    const from = [c.dot(RIGHT) - .03, Math.max(c.dot(UP) + .42, top + .05)], to = [dream.q[0], dream.q[1] - .1], mat = toon('ink', { color: PAPER.bottom, flat: 1, fog: false });
    [.024, .04, .06].forEach((r, i) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16), mat), k = [.06, .44, .86][i];
      m.position.copy(RIGHT).multiplyScalar(lerp(from[0], to[0], k) + Math.sin(k * 3.1) * .05).addScaledVector(UP, lerp(from[1], to[1], k)).addScaledVector(toCam, 2);
      m.scale.setScalar(.001); rig.add(m); trail.push({ m, y: m.position.y, ph: i * 1.3 });
    }); }

  // ── 铺在白纸上的小像：这一页的主角单独画一张，交给夜空去斜着铺 ──
  const stampOf = { rt: new THREE.WebGLRenderTarget(320, 320, { samples: 4 }), scene: new THREE.Scene(), cam: new THREE.OrthographicCamera(-.62, .62, .62, -.62, .1, 10), show: 0, on: false, next: null };
  stampOf.cam.position.z = 4;
  { const l = new THREE.DirectionalLight(0xffffff, 1); l.position.set(-.5, .75, .6).applyAxisAngle(new V(0, 1, 0), -FACE); stampOf.scene.add(l); }
  function stamp(t) {
    const copy = t.body.clone(); copy.traverse((o) => { if (o.isSprite) o.visible = false; }); stampOf.scene.add(copy);
    renderer.setRenderTarget(stampOf.rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(stampOf.scene, stampOf.cam);
    renderer.setRenderTarget(null); renderer.setClearColor(0x000000, 1); stampOf.scene.remove(copy);
  }
  stamp(byName.item_star); U.tPat.value = stampOf.rt.texture;
  const shot = new THREE.WebGLRenderTarget(256, 256), GAMMA = Uint8Array.from({ length: 256 }, (_, i) => { const c = i / 255; return Math.round(255 * (c <= .0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - .055)); });
  function sticker(name, px = 132) {
    const t = byName[name]; if (!t) return '';
    const copy = t.body.clone(true), buf = new Uint8Array(256 * 256 * 4); stampOf.scene.add(copy);
    { copy.updateMatrixWorld(true); const bx = new THREE.Box3().setFromObject(copy), d = bx.getSize(new V());      // 耳朵、尾巴伸出画框的（长耳朵的小兔）：整只缩一点、挪到正中，别把耳朵裁掉
      if (Math.max(-bx.min.x, bx.max.x, -bx.min.y, bx.max.y) > .6) { const k = Math.min(1, 1.16 / Math.max(d.x, d.y)), c = bx.getCenter(new V()); copy.scale.multiplyScalar(k); copy.position.set(-c.x * k, -c.y * k, 0); } }
    renderer.setRenderTarget(shot); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(stampOf.scene, stampOf.cam);
    renderer.readRenderTargetPixels(shot, 0, 0, 256, 256, buf);
    renderer.setRenderTarget(null); renderer.setClearColor(0x000000, 1); stampOf.scene.remove(copy);
    const big = document.createElement('canvas'); big.width = big.height = 256;
    const g = big.getContext('2d'), img = g.createImageData(256, 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const i = ((255 - y) * 256 + x) * 4, j = (y * 256 + x) * 4; img.data[j] = GAMMA[buf[i]]; img.data[j + 1] = GAMMA[buf[i + 1]]; img.data[j + 2] = GAMMA[buf[i + 2]]; img.data[j + 3] = buf[i + 3]; }      // 画在里面的是线性的颜色、上下颠倒，这里换成屏幕上的颜色、翻正
    g.putImageData(img, 0, 0);
    const small = document.createElement('canvas'); small.width = small.height = px; small.getContext('2d').drawImage(big, 0, 0, px, px);
    return small.toDataURL('image/png');
  }

  // ── 摆一床：照梦里的树「醒来那一床」的摆法。大的先落，试四十个落点挑离别人最远的，压着别人一大半的就垫在上面 ──
  const ray = new THREE.Raycaster(), DOWN = new V(0, -1, 0), NEST = .78;      // NEST：摆到床上以后是树上的几成大
  function lay(names, seed0) {
    let sd = seed0 >>> 0; const r2 = (a, b) => a + (b - a) * ((sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296);
    const y0 = rig.position.y; rig.position.y = 0; rig.updateMatrixWorld(true);      // 落点按床在原位量（这时候床可能还沉在底下）
    const ground = (x, z) => { ray.set(v0.set(x, 4, z), DOWN); const hit = ray.intersectObject(bed, true).find((h) => { const o = ownerOf(h.object); return !o.startsWith(AI) && !o.startsWith(ME); }); return hit ? hit.point.y : .62; };
    const placed = [], list = names.map((n) => byName[n]).filter(Boolean).sort((a, b) => b.size - a.size);
    for (const t of list) {
      const flat = FLAT.has(t.name), sc = t.size * NEST, foot = (flat ? Math.max(t.dim.x, t.dim.y) : Math.max(t.dim.x, t.dim.z)) * sc * .5, thick = (flat ? t.dim.z : t.dim.y) * sc;
      let best = null;
      for (let i = 0; i < 70; i++) { const x = r2(-.66, .66), z = r2(-.04, .88), d = placed.reduce((m, q) => Math.min(m, Math.hypot(q.x - x, q.z - z) - q.foot - foot), 9); if (!best || d > best.d) best = { x, z, d }; }
      let y = ground(best.x, best.z); for (const q of placed) if (Math.hypot(q.x - best.x, q.z - best.z) < (q.foot + foot) * .62) y = Math.max(y, q.top);
      t.nest = { pos: new V(best.x, y + thick / 2 + r2(0, .012), best.z), e: [flat ? -Math.PI / 2 : 0, FACE + r2(-.6, .6), flat ? 0 : r2(-.1, .1)], scale: sc };
      placed.push({ x: best.x, z: best.z, foot, top: y + thick });
      t.body.traverse((o) => { if (o.isMesh && o.material.name !== 'glass') o.castShadow = true; });      // 落在被子上的要投影子
    }
    rig.position.y = y0; rig.updateMatrixWorld(true);
  }

  // ── 镜头和每种页面的摆法 ──
  const home = { pos: new V(), quat: new THREE.Quaternion() };
  let P = { cx: 0, cy: 0, half: 4 }, mode = 'bed', L = null, C = null;      // P：镜头对准哪儿、半屏多高；L：这一页泡泡该在哪儿；C：泡泡现在在哪儿（慢慢跟过去）
  // 不是每页都要泡泡。每页的小插画用哪种办法托着，story 里那一页的 deco 写：
  // bub 梦泡泡（只留给夜里、做梦的那几页）/ bare 直接落在纸上，脚下垫一团网点影子 / spot 身后一轮网点晕出来的圆（粉的、黄的）/ hang 一根根线从页面顶上挂下来，慢慢荡 /
  // peek 从页面边上探进来，不垫东西 / band 纸的上半截斜着铺满一样小物（梦里的树点东西时那种花纹）。床是另一种页面（nest）
  let deco = 'bub', ground = null, spotIn = 0, hangIn = 0, low = false;      // ground：影子、那轮圆摆在哪儿多大（story 里可以写，不写用默认的）；spotIn：换页以后它从小长大；hangIn：换页以后挂线晚半拍再出现（东西还在从上一页的位置挪过来，线跟着甩会乱）；low：看床的页面，床在下半屏（字在上面）
  let FREE = null, heroK = 1, SX = 0, SY = 0;      // SX、SY：手摆的小插画里「往右 1」「往上 1」在屏幕上是多远。泡泡高了扁了，一幅画还是按同一个比例摆，不跟着泡泡拉散      // free：泡泡照页面上占位的那个框画（main.js 量好交过来），每页的大小、形状、位置都可以不一样；heroK：里面的东西跟着泡泡缩放几成
  let PA = P, PB = P, PC = P, PN = P, LA = null, vk = 0, nestT = 0;      // PA 全景（床和整棵树）、PB 凑近只看床（nest：床占上半屏，字在下面）、PC 也是只看床，床在下半屏；PN 这一页用 PB 还是 PC；vk 现在凑近了几成；LA 全景下泡泡的位置
  function aim() {      // 照 P 摆镜头
    const dist = P.half / Math.tan(rad(camera.fov / 2)), target = RIGHT.clone().multiplyScalar(P.cx).addScaledVector(UP, P.cy);
    camera.near = dist - 8; camera.far = dist + 8; camera.position.copy(target).addScaledVector(toCam, dist); camera.up.copy(UP); camera.lookAt(target); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    home.pos.copy(camera.position); home.quat.copy(camera.quaternion); scene.fog.near = dist - .15; scene.fog.far = dist + (K.far ?? 2.4);
  }
  const wide = () => 2 * P.half * camera.aspect;      // 屏幕有多宽（世界里的长度）
  const spot = (u, v, d, out) => out.copy(RIGHT).multiplyScalar(P.cx + (u - .5) * wide()).addScaledVector(UP, P.cy + (v - .5) * 2 * P.half).addScaledVector(toCam, d);      // 屏幕上 (u, v) 那一点在世界里的位置，d 是往镜头这边提多少
  function layout(m) {      // u v：泡泡中心在屏幕上的位置（0…1，v 从下往上）；a b：横竖半径、bump：云边小圆多大（都按屏幕高度算）；ax ay：从哪儿鼓起来；h*：泡泡里那团网点雾光；fade：纸上小像从多高起淡
    const asp = camera.aspect, s = 1 / (2 * P.half), ux = (sx) => .5 + (sx - P.cx) * s / asp, uy = (sy) => .5 + (sy - P.cy) * s;
    if (m === 'free' && FREE) return FREE;
    if (m === 'dream') return { u: .5, v: .7, a: .43 * asp, b: .185, bump: .054, ax: .5, ay: .54, hu: .5, hv: .915, hw: .36 * asp, hh: .38, f0: .46, f1: .6, fk: .15 };
    if (m === 'corner') return { u: .822, v: .825, a: .178 * asp, b: .178 * asp, bump: .026, ax: .822, ay: .77, hu: .822, hv: .93, hw: .15 * asp, hh: .2, f0: .72, f1: .97, fk: .13 };
    if (LA) return LA;      // 床和整棵树那两种：泡泡的位置是照全景算的，量一次记着（镜头凑近看床的时候不能重量）
    const at = (y) => { v0.set(0, y, 0).project(camera); return [v0.x * .5 + .5, v0.y * .5 + .5]; }, apex = at(TREE.y0 + TREE.h), base = at(TREE.y0 - .2);
    return { u: ux(0), v: uy(dream.cy), a: dream.a * s, b: dream.b * s, bump: dream.bump * s, ax: ux(dream.q[0]), ay: uy(dream.q[1]), hu: apex[0], hv: apex[1], hw: (TREE.r + .3) * s, hh: apex[1] - base[1], f0: -2, f1: -1, fk: 0 };
  }
  function frame() {
    const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); camera.aspect = w / h;
    const pts = [[0, 1.3, -1.05], [-.3, 1.45, -.8], [.4, 1.45, -.8], [0, TREE.y0 + TREE.h + .38, 0]];
    for (const x of [-1.1, 1.1]) for (const z of [-1.1, 1.02]) pts.push([x, -.25, z], [x, .6, z]);
    let x0 = dream.box[0], x1 = dream.box[1], y0 = -1.02, y1 = dream.box[2];
    for (const [x, y, z] of pts) { v0.set(x, y, z); const sx = v0.dot(RIGHT), sy = v0.dot(UP); x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); }
    const padT = .1, padB = .085, half = Math.max((y1 - y0) / (1 - padT - padB) / 2, (x1 - x0) / .93 / 2 / camera.aspect);      // 上面给灵动岛和进度条留地方，下面留一行字
    PA = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 + (padT - padB) * half, half };
    { let bx0 = 9, bx1 = -9, by0 = 9, by1 = -9;      // 只框床：上面留进度条，下半屏留给字
      for (const [x, y, z] of pts.filter((_, i) => i !== 3)) { v0.set(x, y, z); const sx = v0.dot(RIGHT), sy = v0.dot(UP); bx0 = Math.min(bx0, sx); bx1 = Math.max(bx1, sx); by0 = Math.min(by0, sy); by1 = Math.max(by1, sy); }
      const fit = (pT, pB) => { const h2 = Math.max((by1 - by0) / (1 - pT - pB) / 2, (bx1 - bx0) / .97 / 2 / camera.aspect); return { cx: (bx0 + bx1) / 2, cy: (by0 + by1) / 2 + (pT - pB) * h2, half: h2 }; };
      PB = fit(.095, .5); PC = fit(.5, .075); PN = low ? PC : PB; }
    P = PA; aim(); LA = null; LA = layout('tree');
    vk = mode === 'nest' ? 1 : 0; if (vk) { P = PN; aim(); }
    U.uAspect.value = camera.aspect; U.uDpr.value = dpr; U.uBumpN.value = 15; GRAIN.value.x = dpr * 1.25;
    L = mode === 'nest' ? L || LA : layout(mode); C ||= { ...L };
  }
  addEventListener('resize', frame); frame();

  // ── 每一帧 ──
  let time = 0, spin = 0, spinVel = .1, yaw = 0, drag = false, rise = 0, lights = 0, bedY = 0, hop = 1;
  const out = { pos: new V(), quat: new THREE.Quaternion(), scale: 1 };
  const easeOut = (p) => 1 - Math.pow(1 - p, 3);
  function step(dt, draw = true) {
    time += dt;
    if (!drag) { spin += spinVel * dt; spinVel = lerp(spinVel, Math.sign(spinVel || 1) * .1, 1 - Math.exp(-dt * 1.6)); yaw = lerp(yaw, 0, 1 - Math.exp(-dt * .9)); }
    camera.position.copy(home.pos).addScaledVector(UP, -Math.sin(time * .55) * .03);
    camera.quaternion.copy(home.quat).multiply(q0.setFromAxisAngle(v0.set(0, 0, 1), Math.sin(time * .37) * .006));
    const tree = mode === 'tree', nest = mode === 'nest', withBed = tree || nest || mode === 'bed', k4 = 1 - Math.exp(-dt * 4);
    if (Math.abs(vk - (nest ? 1 : 0)) > .0005) {      // 镜头在全景和「凑近看床」之间挪
      vk = lerp(vk, nest ? 1 : 0, 1 - Math.exp(-dt * 3.4)); if (Math.abs(vk - (nest ? 1 : 0)) < .002) vk = nest ? 1 : 0;
      const k = vk * vk * (3 - 2 * vk); P = { cx: lerp(PA.cx, PN.cx, k), cy: lerp(PA.cy, PN.cy, k), half: lerp(PA.half, PN.half, k) }; aim(); sun.shadow.needsUpdate = true;
      camera.position.copy(home.pos).addScaledVector(UP, -Math.sin(time * .55) * .03); camera.quaternion.copy(home.quat).multiply(q0.setFromAxisAngle(v0.set(0, 0, 1), Math.sin(time * .37) * .006));
    }
    if (nest && vk === 1 && (Math.abs(P.cy - PN.cy) > 1e-4 || Math.abs(P.half - PN.half) > 1e-4)) {      // 从一种看床的页面直接跳到另一种（床在上半屏 ↔ 床在下半屏）：镜头已经凑近了，直接挪过去
      const k = 1 - Math.exp(-dt * 3.4); P = { cx: lerp(P.cx, PN.cx, k), cy: lerp(P.cy, PN.cy, k), half: lerp(P.half, PN.half, k) };
      if (Math.abs(P.cy - PN.cy) < .002 && Math.abs(P.half - PN.half) < .002) P = PN; aim(); sun.shadow.needsUpdate = true;
      camera.position.copy(home.pos).addScaledVector(UP, -Math.sin(time * .55) * .03); camera.quaternion.copy(home.quat).multiply(q0.setFromAxisAngle(v0.set(0, 0, 1), Math.sin(time * .37) * .006));
    }
    if (nest && nestT < 3) { nestT += dt; sun.shadow.needsUpdate = true; }      // 东西往被子上落的那几秒，影子跟着重画
    for (const key in L) C[key] = lerp(C[key], L[key], k4);
    const noBub = nest || (mode === 'free' && deco !== 'bub');
    rise = lerp(rise, noBub ? 0 : 1, 1 - Math.exp(-dt * (noBub ? 7 : 2.3)));      // 只有 bub 那种页面有泡泡
    U.uBub.value.set(C.u, C.v, C.a, C.b); U.uBump.value = C.bump; U.uAnchor.value.set(C.ax, C.ay); U.uRise.value = rise < .004 ? 0 : rise;
    U.uApex.value.set(C.hu, C.hv); U.uTree.value.set(C.hw, C.hh); U.uPatFade.value.set(C.f0, C.f1, C.fk);

    const by = lerp(bedY, withBed ? 0 : -9, 1 - Math.exp(-dt * (withBed ? 3.4 : 2.6)));      // 床：不在这一页就沉下去
    if (Math.abs(by - bedY) > 1e-4) sun.shadow.needsUpdate = true;
    bedY = Math.abs(by - (withBed ? 0 : -9)) < .002 ? (withBed ? 0 : -9) : by; rig.position.y = bedY; bed.visible = bedY > -8.8;      // 只藏床，不藏整个 rig：灯也在里面，藏了它中间那些页的小物就全没光、只剩暗部的颜色（第一版就是这么闷的）
    const show = Math.max(0, 1 + bedY / 3), s = 1 / (2 * P.half);      // 床底下那团影子跟着淡
    U.uShad.value.set(.5 + (.08 - P.cx) * s / camera.aspect, .5 + (-.78 + bedY - P.cy) * s, 1.2 * s * show, .42 * s * show);
    if (mode === 'free' && FREE) {      // 纸上那团网点：bare 是脚下一团扁影子 [往右, 往上, 横半径, 竖半径]；spot 是身后一轮圆 [往右, 往上, 半径]（都按小插画的格子算）；别的几种不垫
      spotIn = lerp(spotIn, 1, 1 - Math.exp(-dt * 3.2));
      const g = ground || (deco === 'spot' ? [0, 0, 1.15] : [0, -1.02, .82, .22]);
      if (deco === 'bare') U.uShad.value.set(L.u + g[0] * SX, L.v + g[1] * SY, g[2] * SX * camera.aspect * spotIn, g[3] * SY * spotIn);
      else if (deco === 'spot') U.uShad.value.set(L.u + g[0] * SX, L.v + g[1] * SY, g[2] * SY * spotIn, g[2] * SY * spotIn);
      else if (deco !== 'bub') U.uShad.value.set(.5, -1, 1e-4, 1e-4);
    }
    trail.forEach((b, i) => { const on = withBed && rise > .3 + i * .15; b.m.position.y = b.y + Math.sin(time * .9 + b.ph) * .02; b.m.scale.setScalar(lerp(b.m.scale.x, on ? 1 : .001, 1 - Math.exp(-dt * 9))); });
    if (hop < 1) hop = Math.min(1, hop + dt / .5);
    { const k = size.clawd * (1 + .014 * Math.sin(time * 1.5) + .1 * Math.sin(hop * Math.PI)); clawd.scale.set(k * flip, k, k); }
    me.scale.setScalar(size.me * (1 + .014 * Math.sin(time * 1.5 + 1.1)));

    for (const t of things) {
      const on = tree ? !!t.tree : !!(t.hero || t.prop || t.nest);
      if (on) {
        const bob = Math.sin(time * t.w + t.ph);
        if (tree) {
          const a = t.tree.ang + spin;
          out.pos.set(Math.sin(a) * t.tree.r, TREE.y0 + t.tree.h * TREE.h + bob * .028, Math.cos(a) * t.tree.r);
          E.set(-.16, FACE + Math.sin(time * t.w * .7 + t.ph * 2) * .13, t.roll + bob * .05); out.scale = t.size;
        } else if (t.nest) {      // 摆在被子上：跟着床走，不晃
          out.pos.copy(t.nest.pos); out.pos.y += bedY; E.set(...t.nest.e); out.scale = t.nest.scale;
        } else if (t.prop) {
          spot(t.prop[0], t.prop[1], 1.4, out.pos).addScaledVector(UP, bob * .022);
          E.set(-.1, FACE + Math.sin(time * t.w * .7 + t.ph * 2) * .22, t.prop[3] + bob * .06); out.scale = t.prop[2] * wide();
        } else if (t.pose && deco === 'hang' && mode === 'free') {      // 挂着的：线的上头钉在页面顶上，东西在线底下像钟摆一样各荡各的
          const u = L.u + t.hero[0] * SX, th = Math.sin(time * t.w * 1.15 + t.ph) * .032;
          spot(u, L.v + t.hero[1] * SY, 1.2 + t.pose[2], out.pos); spot(u, 1.04, 1.2 + t.pose[2], t.pin ||= new V());
          v0.copy(out.pos).sub(t.pin).applyAxisAngle(toCam, th); out.pos.copy(t.pin).add(v0);
          E.set(-.1 + t.pose[3], FACE + yaw + t.pose[0] + Math.sin(time * .5 + t.ph) * .05, t.pose[1] + th); out.scale = t.hero[2] * wide() * heroK;
        } else if (t.pose) {      // 一幅手摆的小插画里的一件：整幅一起慢慢浮（同一个节拍），各自不乱转，前后压着的关系才不散
          const all = Math.sin(time * .8);
          const free = mode === 'free' && FREE; spot(L.u + t.hero[0] * (free ? SX : L.a / camera.aspect), L.v + t.hero[1] * (free ? SY : L.b), 1.2 + t.pose[2], out.pos).addScaledVector(UP, all * .025);
          E.set(-.1 + t.pose[3], FACE + yaw + t.pose[0] + Math.sin(time * .5 + t.ph) * .04, t.pose[1] + all * .02); out.scale = t.hero[2] * wide() * heroK;
        } else {
          spot(L.u + t.hero[0] * L.a / camera.aspect, L.v + t.hero[1] * L.b, 1.2, out.pos).addScaledVector(UP, bob * .03);
          E.set(-.1, FACE + yaw + Math.sin(time * t.w * .7 + t.ph * 2) * .17, t.roll * .5 + bob * .04); out.scale = t.hero[2] * wide() * heroK;
        }
        out.quat.setFromEuler(E);
        if (!t.pivot.visible) { t.pivot.visible = true; t.pivot.position.copy(out.pos); t.pivot.quaternion.copy(out.quat); }      // 原来不在场的：在自己的位置上从小长大
        const k = 1 - Math.exp(-dt * t.lag);
        t.pivot.position.lerp(out.pos, k); t.pivot.quaternion.slerp(out.quat, k); t.pivot.scale.setScalar(lerp(t.pivot.scale.x, out.scale, k));
      } else if (t.pivot.visible) {      // 这一页没有它：原地缩没
        const sc = lerp(t.pivot.scale.x, 0, 1 - Math.exp(-dt * 9)); t.pivot.scale.setScalar(Math.max(sc, .001)); if (sc < .004) t.pivot.visible = false;
      }
      if (t.pop < 1) {      // 被点到：鼓一下、转一圈
        t.pop = Math.min(1, t.pop + dt / .7);
        t.pivot.scale.multiplyScalar(1 + .3 * Math.sin(t.pop * Math.PI) * (1 - t.pop));
        t.pivot.quaternion.multiply(q0.setFromAxisAngle(v0.set(0, 1, 0), (1 - easeOut(t.pop)) * Math.PI * 2));
      }
      if (t.halo) { t.halo.material.opacity = .5 * t.glow * (K.glow ?? 1) * (.85 + .15 * Math.sin(time * .8 + t.ph)); t.halo.scale.setScalar(2.3 * Math.min(1, .9 / t.pivot.scale.x)); }
    }

    { let n = 0; hangIn = Math.min(1, hangIn + dt / 1.1); const wk = Math.max(0, hangIn * 2.2 - 1.2);      // 挂东西的线：从每件东西的头顶拉到它钉在页面顶上的那一点
      if (mode === 'free' && deco === 'hang') for (const t of things) { if (!t.pose || !t.pin || !t.pivot.visible) continue;
        const m = strings[n] ||= (() => { const x = new THREE.Mesh(strGeo, strMat); world.add(x); return x; })(); n++;
        m.position.set(0, 1, 0).applyQuaternion(t.pivot.quaternion).multiplyScalar(t.top * t.pivot.scale.x * .97).add(t.pivot.position);
        v0.copy(t.pin).sub(m.position); m.quaternion.copy(baseQ).multiply(q0.setFromAxisAngle(AXZ, Math.atan2(-v0.dot(RIGHT), v0.dot(UP))));
        m.scale.set(1.3 * wk * 2 * P.half / innerHeight, v0.length(), 1); m.visible = wk > .01 && t.pivot.scale.x > .02; }
      for (; n < strings.length; n++) strings[n].visible = false; }
    lights = lerp(lights, tree && rise > .6 ? .95 : 0, 1 - Math.exp(-dt * 2.2));
    garland.rotation.y = spin; garland.visible = lights > .01;
    for (const b of bulbs) { const k = lights * (.72 + .28 * Math.sin(time * b.w + b.ph)); b.halo.material.opacity = k * .75 * (K.glow ?? 1); b.m.material.color.copy(b.base).multiplyScalar(.35 + .65 * k); b.m.scale.setScalar(.7 + .3 * lights); }
    // 跟着某样东西的星星：那样东西当主角放大了，星星不跟着大
    for (const tw of twinkles) { const a = Math.max(0, Math.sin(time * tw.w + tw.ph)), k = a * a * (tw.s.parent === garland ? lights : 1); tw.s.material.opacity = k; tw.s.scale.setScalar(tw.size * (.55 + .45 * a) * (tw.host ? Math.min(1, .5 / tw.host.pivot.scale.x) : 1)); tw.s.material.rotation = Math.sin(time * .3 + tw.ph) * .25; }
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i]; b.life += dt / .9;
      if (b.life >= 1) { b.s.removeFromParent(); b.s.material.dispose(); bursts.splice(i, 1); continue; }
      b.s.position.addScaledVector(b.dir, dt * .9 * (1 - b.life)); b.s.material.opacity = 1 - b.life * b.life; b.s.scale.setScalar(b.size * (.5 + b.life));
    }
    if (stampOf.next && stampOf.show < .03) { stamp(stampOf.next); stampOf.next = null; stampOf.on = true; }      // 淡到看不见了才换像
    stampOf.show = lerp(stampOf.show, stampOf.on && !stampOf.next ? 1 : 0, 1 - Math.exp(-dt * (stampOf.on && !stampOf.next ? 2.4 : 7)));
    U.uShow.value = stampOf.show; U.uTime.value = time;
    if (draw) renderer.render(scene, camera);
  }
  let last = performance.now() / 1000;
  const tick = () => { const now = performance.now() / 1000; step(Math.min(now - last, .05)); last = now; requestAnimationFrame(tick); };

  function pick(x, y) {
    const nx = x / innerWidth * 2 - 1, ny = 1 - y / innerHeight * 2, px = innerHeight / 2; let hit = null;
    const test = (obj, radius, what) => {
      obj.getWorldPosition(v0); const depth = v0.distanceTo(camera.position), r = radius / (depth * Math.tan(rad(camera.fov / 2))) * px;
      v0.project(camera); const d = Math.hypot((v0.x - nx) * px * camera.aspect, (v0.y - ny) * px);
      if (d < Math.max(r, 22) && (!hit || depth < hit.depth)) hit = { what, depth };
    };
    for (const t of things) if (t.pivot.visible && t.pivot.scale.x > .05) test(t.pivot, t.pivot.scale.x * .55, t);
    if (bedY > -.5) { test(clawd, AIPET ? .26 : .36, 'ai'); test(me, .26, 'user'); }
    return hit?.what ?? null;
  }

  return {
    // 换一页。m：bed 封面 / dream 泡泡在上半屏 / corner 泡泡缩在右上角 / tree 整棵树；heroes：这一页的主角；pat：纸上铺不铺第一个主角的小像
    // opt：bubble 小插画占的那块（main.js 照页面上占位的框量的）、scene 手摆的小插画、deco 用哪种办法托着（上面 deco 那几行）、spot 那轮圆的颜色、band 铺哪样东西、ground 影子或圆摆在哪儿、awake 床上的 Clawd 醒着、low 床在下半屏、seed 一床东西怎么摆
    show(m, heroes = [], pat = true, props = [], opt = {}) {
      heroK = 1; deco = m === 'free' ? opt.deco || 'bub' : 'bub'; ground = opt.ground || null; spotIn = 0; hangIn = 0;
      U.uShadowCol.value.set(deco === 'spot' && opt.spot ? PAL[opt.spot] || opt.spot : PAPER.shadow);      // 那轮圆用色表里的哪种颜色（也可以直接写色号）；别的页面（床底下的影子）还是原来那种
      if (m === 'free' && opt.bubble) { const B = opt.bubble, k = Math.min(B.a / (.43 * camera.aspect), B.b / .185 * 1.08);      // 里面的东西照泡泡窄的那一头缩      // B：中心（u、v 从下往上）、横竖半径（都按屏幕高度算）、云边一圈几个小圆
        FREE = { u: B.u, v: B.v, a: B.a, b: B.b, bump: Math.min(B.a, B.b) * .3, ax: B.u, ay: B.v - B.b * .3, hu: B.u, hv: B.v + B.b * 1.16, hw: B.a * .84, hh: B.b * 2.05, f0: -2, f1: -1, fk: 0 };
        U.uBumpN.value = B.n || 15; heroK = k < .6 ? k * 1.2 : k; SX = .43 * k; SY = .185 * k * Math.min(1.12, B.b / (.185 * k));
        if (deco === 'band') Object.assign(FREE, { f0: B.v - B.b - .03, f1: B.v - B.b + .05, fk: 0 }); }      // 花纹从占位框的下沿往上铺，往下淡掉
      mode = m; if (m !== 'nest') L = layout(m); yaw = 0; nestT = 0;
      if (m === 'nest') { low = !!opt.low; PN = low ? PC : PB; }
      if (eyeOpen) { eyeOpen.visible = !!opt.awake; eyeClosed.visible = !opt.awake; }      // 床上那只 Clawd：这一页醒着还是睡着
      const spots = SPOTS[m === 'free' ? 'dream' : m]?.[heroes.length] || [];
      for (const t of things) { t.hero = null; t.prop = null; t.pose = null; t.pin = null; if (t.nest) { t.nest = null; t.body.traverse((o) => { if (o.isMesh) o.castShadow = false; }); } }
      if (m === 'nest') lay(heroes, 97 + (opt.seed || 0) * 131);      // 每一页摆得不一样，同一页每次打开都一样
      const seen = {}; for (const [n, u, v, sz, roll = 0] of props) { const t = copyOf(n, (seen[n] = (seen[n] || 0) + 1)); if (t) t.prop = [u, v, sz, roll]; }
      heroes.forEach((n, i) => { if (byName[n] && spots[i]) byName[n].hero = spots[i]; });
      // 手摆的小插画：[名字, 往右偏（泡泡横半径算 1）, 往上偏（竖半径算 1）, 多大（占屏幕宽度几成）, 侧转, 歪头, 往前提多少（前后谁压谁）, 俯仰]。同一样东西用第二回是抄本
      { const used = {}; for (const [n, dx, dy, sz, turn = 0, roll = 0, dz = 0, tip = 0] of opt.scene || []) { const k = used[n] = (used[n] || 0) + 1, t = k === 1 ? byName[n] : copyOf(n, 10 + k); if (t) { t.hero = [dx, dy, sz]; t.pose = [turn, roll, dz, tip]; t.prop = null; } } }
      const p = opt.band ? byName[opt.band] : K.pat && pat && m !== 'tree' && m !== 'bed' ? byName[heroes[0]] : null;
      if (p) stampOf.next = p; else { stampOf.on = false; stampOf.next = null; }
    },
    // 点了一下：点到东西就让它鼓一下，回报它的名字（点到床上的两位回报 ai / user）；没点到回报 null
    tap(x, y) {
      const hit = pick(x, y); if (!hit) return null;
      if (hit === 'ai') { hop = 0; return 'ai'; }
      if (hit === 'user') { burst(me.getWorldPosition(new V()).add(new V(0, .28, 0)), 4); return 'user'; }
      hit.pop = 0; burst(hit.pivot.position);
      if (mode === 'tree') stampOf.next = hit;
      return hit.base || hit.name;
    },
    drag(dx) { drag = true; spin += dx * .009; spinVel = Math.max(-6, Math.min(6, dx * .5)); yaw = Math.max(-1.2, Math.min(1.2, yaw + dx * .012)); },
    release() { drag = false; },
    unstamp() { stampOf.on = false; },
    sticker, dbg: { things, sun, scene, camera, step },
    bubblePx() { const l = layout('bed'); return { x: l.u * innerWidth, y: (1 - l.v) * innerHeight, w: l.a * 2 * innerHeight, h: l.b * 2 * innerHeight }; },
    start() { last = performance.now() / 1000; tick(); },
    still(n = 160) { for (let i = 0; i < n; i++) step(.05, i === n - 1); },      // 不等时间，快进几秒画一张（后台标签页里时间走不动，截图靠它）
  };
}
