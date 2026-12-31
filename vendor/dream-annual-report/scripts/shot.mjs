// 截图：开一个不带窗口的 Chrome，按手机的尺寸（440×956，两倍像素）把报告一页一页翻着拍下来 → <目录>/pages/00.png、01.png……
// 写文案的那位用它自己先看一遍每一页（字挤没挤、画压没压住字）；拍出来的图也可以直接拿去分享。
// 跑法：node scripts/shot.mjs --dir=<目录>                 拍 <目录>/年度报告.html（先跑过 pack）的每一页
//       后面可以加：--pages=0,3,7 只拍这几页　--size=390x844 换一种手机尺寸　--ai=codex 临时换陪着的那位的形象　--user=cat 临时换用的人的形象　--look=6 换一套配色
//       --url=http://… 不拍打包好的文件，拍这个地址（开发的时候用）　--out=别的文件夹
// 要装着 Chrome。为什么不用 Chrome 自带的那种一行命令截图：那种窗口最窄只能到 500，字是按像素定的，同一页在 500 宽和 440 宽上换行不一样，拍出来的不是手机上的样子。
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { DATA } from './lib.mjs';
const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => { const [k, ...v] = a.slice(2).split('='); return [k, v.join('=') || true]; }));
const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
if (!CHROME) { console.error('没找到 Chrome，这一步跳过：让用的人自己打开 年度报告.html 看'); process.exit(2); }
const base = opt.url || `file://${encodeURI(DATA + '年度报告.html')}`, out = opt.out || DATA + 'pages'; mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), port = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${tmpdir()}/dream-annual-report-shot`, '--enable-unsafe-swiftshader', '--hide-scrollbars', '--allow-file-access-from-files', '--window-size=500,1086', 'about:blank'], { stdio: 'ignore' });
let ws = null;
for (let i = 0; i < 150 && !ws; i++) { try { const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); if (page) ws = new WebSocket(page.webSocketDebuggerUrl); } catch {} if (!ws) await sleep(200); }      // 头一回开 Chrome 可能要十几秒，最多等三十秒
if (!ws) { chrome.kill(); console.error('Chrome 没起来（等了三十秒）。再跑一遍试试；要是在沙盒里跑的，可能得放开权限。还是不行就跳过截图，让用的人自己打开 年度报告.html 看'); process.exit(2); }
await new Promise((r) => { ws.onopen = r; });
let id = 0; const pending = new Map(), errors = [];
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value || a.description).join(' ')); };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result?.result?.value;
const [VW, VH] = String(opt.size || '440x956').split('x').map(Number);
await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url: `${base}${base.includes('?') ? '&' : '?'}still&p=0${opt.look ? '&look=' + opt.look : ''}${opt.ai ? '&ai=' + opt.ai : ''}${opt.user ? '&user=' + opt.user : ''}&t=${Date.now()}` });
let ok = false; for (let i = 0; i < 150 && !ok; i++) { ok = await ev("!!window.__report && !document.querySelector('#veil')"); if (!ok) await sleep(200); }
if (!ok) { console.log('页面没开起来。', errors.join(' | ')); ws.close(); chrome.kill(); process.exit(1); }
const fontsIn = "[...document.fonts].filter((f) => f.status === 'loading').length === 0";
for (let i = 0; i < 80; i++) { if (await ev(`document.fonts.status === 'loaded' && ${fontsIn}`)) break; await sleep(250); }      // 字是从外面一块块加载的，等到齐了再拍
await ev('dispatchEvent(new Event("resize")); 1'); await sleep(400);      // 字到齐以后版面会变一点，让页面重量一遍
const total = await ev('__report.S.screens.length'), pages = opt.pages ? String(opt.pages).split(',').map(Number) : Array.from({ length: total }, (_, i) => i), tight = [];
for (const p of pages) {      // 不用每页重开：翻过去、快进几秒等东西落定，再拍
  await ev(`__report.go(${p}); __report.stage.still(170); 1`); await sleep(300);
  for (let i = 0; i < 40; i++) { if (await ev(fontsIn)) break; await sleep(150); }
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${out}/${String(p).padStart(2, '0')}.png`, Buffer.from(shot.result.data, 'base64'));
  const z = await ev("(() => { const b = document.querySelector('.pg.on .body'); return b && b.style.zoom ? +b.style.zoom : 1; })()"); if (z < 0.97) tight.push(`第 ${p} 页（缩到了 ${Math.round(z * 100)}%）`);
}
if (tight.length) console.log('这几页的字放不下、被整块缩小了，文案要删短一些，或者换一款占地方小的小插画：', tight.join('、'));
if (errors.length) console.log('页面报的错：', [...new Set(errors)].join(' | '));
console.log(`拍了 ${pages.length} 页 → ${out}`); ws.close(); chrome.kill();
