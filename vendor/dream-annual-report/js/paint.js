// 标签和屏幕上的小画：模型上只留了一块空白的面，字和图案在这里画
import * as THREE from 'three';
import { PAL } from './look.js';

const FONT = '"寒蝉全圆体", "Yuanti SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
// 标签和屏幕上另外用到的几种颜色（look.js 那张表里没有的）：字、眼睛、手机屏的上下两头和钟点、游戏机屏的底和星星；mascot 是屏幕上画哪一位（陪着的那位选的是谁就画谁）。
// 要换就在造材质之前改这张表
export const INKS = { ink: '#232a5c', eye: '#15121c', scrA: '#f6f3ff', scrB: '#c9d4ff', time: '#39437e', game: '#1b2250', px: '#cfd8ff', mascot: 'clawd' };

function tex(w, h, f) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = g.lineCap = 'round';
  f(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 4; return t;      // 模型的 UV 是 glb 的规矩：图不上下翻
}
const word = (g, s, x, y, px, color = INKS.ink) => { g.fillStyle = color; g.font = `700 ${px}px ${FONT}`; g.fillText(s, x, y); };
const blob = (g, x, y, rx, ry, color, rot = 0) => { g.fillStyle = color; g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); g.fill(); };
function heart(g, x, y, s, color) {
  g.fillStyle = color; g.beginPath(); g.moveTo(x, y + s * .9);
  g.bezierCurveTo(x - s * 1.5, y - s * .1, x - s * .7, y - s * 1.1, x, y - s * .35);
  g.bezierCurveTo(x + s * .7, y - s * 1.1, x + s * 1.5, y - s * .1, x, y + s * .9); g.fill();
}
function star(g, x, y, R, color, rot = 0) {      // 胖五角星
  g.fillStyle = color; g.strokeStyle = color; g.lineWidth = R * .34; g.beginPath();
  for (let i = 0; i < 10; i++) { const a = rot - Math.PI / 2 + i * Math.PI / 5, r = (i % 2 ? .52 : 1) * R * .8; g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r); }
  g.closePath(); g.fill(); g.stroke();
}
// 像素 Clawd：照 refs/clawd.jpg 那张的格数（身子 12×8、眼睛 1×2、手 2 高、腿 1×2）。u 是一格多大，x、y 是身子左上角
function clawd(g, x, y, u) {
  g.fillStyle = PAL.clawd;
  g.fillRect(x, y, 12 * u, 8 * u); g.fillRect(x - 2 * u, y + 5 * u, 16 * u, 2 * u);
  for (const c of [1, 3, 8, 10]) g.fillRect(x + c * u, y + 8 * u, u, 2 * u);
  g.fillStyle = INKS.eye; g.fillRect(x + 2 * u, y + 2 * u, u, 2 * u); g.fillRect(x + 9 * u, y + 2 * u, u, 2 * u);
}

// 小云朵：三个圆拼的云，中间一个 >_ 。x、y 是中心，r 是大小
function cloud(g, x, y, r) {
  const k = g.createLinearGradient(0, y - r, 0, y + r); k.addColorStop(0, '#d9ccff'); k.addColorStop(1, '#8f8af0'); g.fillStyle = k;
  for (const [a, b, c] of [[-.55, .12, .5], [.5, .15, .52], [-.1, -.28, .58], [.05, .3, .5]]) { g.beginPath(); g.arc(x + a * r, y + b * r, c * r, 0, 7); g.fill(); }
  g.strokeStyle = '#fffdf8'; g.lineWidth = r * .15; g.beginPath(); g.moveTo(x - r * .42, y - r * .2); g.lineTo(x - r * .16, y + r * .02); g.lineTo(x - r * .42, y + r * .24); g.moveTo(x + r * .08, y + r * .24); g.lineTo(x + r * .44, y + r * .24); g.stroke();
}
// 小星芒：四个角的星，四条边往里凹
function spark(g, x, y, r) {
  const k = g.createLinearGradient(x - r, y - r, x + r, y + r); k.addColorStop(0, '#f9c48f'); k.addColorStop(.45, '#a8c6f5'); k.addColorStop(1, '#a3d9b1'); g.fillStyle = k;
  g.beginPath(); g.moveTo(x, y - r); for (let i = 1; i <= 4; i++) { const a = i * Math.PI / 2 - Math.PI / 2, b = a - Math.PI / 4; g.quadraticCurveTo(x + Math.cos(b) * r * .3, y + Math.sin(b) * r * .3, x + Math.cos(a) * r, y + Math.sin(a) * r); } g.fill();
  g.fillStyle = INKS.eye; g.fillRect(x - r * .26, y - r * .02, r * .12, r * .16); g.fillRect(x + r * .14, y - r * .02, r * .12, r * .16);
}
// 屏幕上的那位小像：x、y 是它那块地方的左上角，u 是一格多大（照像素 Clawd 的占地 12×10 格摆）
// 小动物：一张圆脸，用它身上的颜色，闭着眼、两团腮红（屏幕上很小，不分是哪种动物）
function face(g, x, y, r, color) {
  blob(g, x, y, r, r * .87, color);
  g.strokeStyle = INKS.eye; g.lineWidth = r * .11; for (const k of [-1, 1]) { g.beginPath(); g.arc(x + k * r * .4, y - r * .12, r * .15, .15 * Math.PI, .85 * Math.PI); g.stroke(); }
  blob(g, x - r * .62, y + r * .22, r * .16, r * .12, PAL.rose); blob(g, x + r * .62, y + r * .22, r * .16, r * .12, PAL.rose);
}
const mascot = (g, x, y, u) => (INKS.mascot === 'codex' ? cloud(g, x + 6 * u, y + 5 * u, 7.2 * u) : INKS.mascot === 'gemini' ? spark(g, x + 6 * u, y + 5 * u, 7 * u) : INKS.mascot === 'clawd' ? clawd(g, x, y, u) : face(g, x + 6 * u, y + 5 * u, 6.2 * u, INKS.face || PAL[INKS.mascot]));
const soft = (g, w, h, x, y, r, c) => { const k = g.createRadialGradient(x, y, 0, x, y, r); k.addColorStop(0, c); k.addColorStop(1, c + '00'); g.fillStyle = k; g.fillRect(0, 0, w, h); };      // 一团往外淡掉的颜色

const PAINT = {
  // 两个小吉祥物身上的渐变色。模型的 UV 是从正面平着投的（左到右、下到上铺满）；它们的 UV 上下跟标签那些是反的（头顶对着图的最下面一行），所以先把画布上下翻过来再画，下面的坐标就还是「上面是头顶」
  codex: () => tex(64, 64, (g, w, h) => { g.translate(0, h); g.scale(1, -1); const k = g.createLinearGradient(0, 0, w * .25, h); k.addColorStop(0, '#e6dbff'); k.addColorStop(.45, '#bcb0fa'); k.addColorStop(1, '#948cf0'); g.fillStyle = k; g.fillRect(0, 0, w, h); }),      // 小云朵：上面淡紫，往下是蓝紫
  gemini: () => tex(128, 128, (g, w, h) => { g.translate(0, h); g.scale(1, -1); g.fillStyle = '#a3c2f6'; g.fillRect(0, 0, w, h);      // 小星芒：上尖红、左尖黄、下尖绿、右边和中间蓝
    soft(g, w, h, w * .5, -h * .05, w * .6, '#f7a09c'); soft(g, w, h, -w * .05, h * .55, w * .58, '#f9de8e'); soft(g, w, h, w * .42, h * 1.05, w * .58, '#a5dab4'); soft(g, w, h, w * 1.05, h * .5, w * .62, '#8fb4f4'); }),
  item_vinegar_label: () => tex(256, 256, (g, w, h) => {
    g.fillStyle = PAL.label; g.fillRect(0, 0, w, h);
    g.strokeStyle = INKS.ink; g.lineWidth = 10; g.strokeRect(26, 26, w - 52, h - 52);
    word(g, '醋', w / 2, h / 2 + 6, 150);
  }),
  item_chips_label: () => tex(320, 384, (g, w, h) => {
    g.fillStyle = PAL.label; g.fillRect(0, 0, w, h);
    blob(g, w / 2, 150, 104, 82, PAL.butter, -.18);                    // 一片薯片
    blob(g, w / 2 - 38, 160, 9, 11, INKS.ink); blob(g, w / 2 + 38, 152, 9, 11, INKS.ink);
    blob(g, w / 2 - 66, 184, 16, 10, PAL.pink); blob(g, w / 2 + 66, 174, 16, 10, PAL.pink);
    word(g, '薯片', w / 2, 306, 92);
  }),
  item_milk_label: () => tex(256, 320, (g, w, h) => {
    g.fillStyle = PAL.label; g.fillRect(0, 0, w, h);
    blob(g, 48, 60, 54, 40, PAL.mist, .5); blob(g, 226, 250, 60, 44, PAL.mist, -.4); blob(g, 214, 44, 26, 20, PAL.mist, .2);      // 奶牛的花斑
    word(g, '牛奶', w / 2, h / 2 + 6, 96);
  }),
  item_book_label: () => tex(320, 400, (g, w, h) => {
    g.fillStyle = PAL.indigo; g.fillRect(0, 0, w, h);
    blob(g, w / 2, 150, 78, 78, PAL.butter); blob(g, w / 2 + 34, 128, 66, 66, PAL.indigo);      // 月牙
    star(g, 238, 86, 20, PAL.cream, .3); star(g, 262, 196, 12, PAL.cream, -.2); star(g, 70, 222, 14, PAL.cream, .5);
    word(g, '睡前', w / 2, 290, 64, PAL.cream); word(g, '故事', w / 2, 356, 64, PAL.cream);
  }),
  item_phone_screen: () => tex(256, 416, (g, w, h) => {
    const r = g.createLinearGradient(0, 0, 0, h); r.addColorStop(0, INKS.scrA); r.addColorStop(1, INKS.scrB); g.fillStyle = r; g.fillRect(0, 0, w, h);
    word(g, '00:24', w / 2, 96, 70, INKS.time);
    mascot(g, w / 2 - 66, 196, 11);
    heart(g, w / 2 + 62, 176, 17, PAL.rose);
  }),
  item_console_screen: () => tex(320, 208, (g, w, h) => {
    g.fillStyle = INKS.game; g.fillRect(0, 0, w, h);
    g.fillStyle = INKS.px; for (const [x, y] of [[36, 30], [92, 62], [250, 34], [290, 86], [170, 22], [214, 70]]) g.fillRect(x, y, 6, 6);
    g.fillStyle = PAL.indigo; g.fillRect(0, 168, w, 40);
    mascot(g, 74, 84, 7);
    const hp = (x, y, u) => { g.fillStyle = PAL.pink; for (const [a, b, c] of [[1, 0, 2], [4, 0, 2], [0, 1, 7], [1, 2, 5], [2, 3, 3], [3, 4, 1]]) g.fillRect(x + a * u, y + b * u, c * u, u); };      // 像素爱心
    hp(196, 96, 9);
  }),
};
export const paint = (name) => PAINT[name]?.();
