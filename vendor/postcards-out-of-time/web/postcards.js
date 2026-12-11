/* Postcards Out of Time · https://github.com/lokilily/postcards-out-of-time · CC BY-NC 4.0: credit required, no commercial use 要署名，不能商用
 *
 * <postcard-rack> · the web version. 网页版，一个标签就能放。
 *
 *   <script type="module" src="https://your-server/web/postcards.js"></script>
 *   <postcard-rack src="https://your-server" lang="zh"></postcard-rack>
 *
 * Attributes: src (the server, default: where this file came from), lang (en / zh), token, theme (light / dark, default: system), play (start songs by itself).
 * Another backend: give the element a `source` with box(), letter(id), open(id) and url(path).
 * Events: letteropen, letterread, with the letter in event.detail.
 */
const HOME = new URL('..', import.meta.url).href.replace(/\/$/, '');
const WORDS = {
  en: { title: 'Love Letters', unfold: 'Unfold the letter', unopened: n => `${n} unopened`, writing: 'Being written', road: 'One on the way', roads: n => `${n} on the way`, left: (h, m) => h ? `in ${h} h ${m} min` : `in ${m} min`,
        places: n => `${n} place${n > 1 ? 's' : ''}`, span: (a, b) => a === b ? a : `from ${a} to ${b}`, lost: n => `${n} on no map`, walk: 'Follow the route', stop: 'Stop', all: 'Whole map', year: y => y < 0 ? `${-y} BCE` : `${y}`,
        heart: 'Before leaving', sent: (a, b) => `Sent ${a} · arrived ${b}`, failed: 'The mailbox did not answer.', shut: 'This one cannot be opened just now.', empty: 'Nothing has arrived yet.', map: 'Map', mail: 'Unopened letters', song: 'Song' },
  zh: { title: 'Love Letters', unfold: '展开信纸', unopened: n => `${n} 封没拆`, writing: '正在写', road: '有一封在路上', roads: n => `${n} 封在路上`, left: (h, m) => h ? `${h} 小时 ${m} 分后到` : `${m} 分钟后到`,
        places: n => `去过 ${n} 个地方`, span: (a, b) => a === b ? a : `${a} 到 ${b}`, lost: n => `${n} 处不在地图上`, walk: '走一遍', stop: '停', all: '全图', year: y => y < 0 ? `公元前 ${-y}` : `${y}`,
        heart: '出发前心里想的', sent: (a, b) => `寄于 ${a} · ${b} 到`, failed: '信箱没有回音。', shut: '这一封现在打不开。', empty: '还没有信到。', map: '地图', mail: '没拆的信', song: '歌' },
};
const DARK = new Set(['celtic', 'deco', 'lacquer', 'myth', 'persia', 'starmap']);
const RED = new Set(['east', 'song', 'wa', 'dunhuang', 'ink', 'sakura']);
const SHIFT = { venice: 32, illum: 27, herbarium: 25 };                     // papers with ornament on the left push the address over
const el = (tag, cls = '', ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter(k => k != null)); return e; };
const button = (cls, label, ...kids) => { const b = el('button', cls, ...kids); b.type = 'button'; if (label) b.setAttribute('aria-label', label); return b; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mod = (a, n) => ((a % n) + n) % n;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const day = t => { const d = new Date(t), p = n => String(n).padStart(2, '0'); return `${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const clock = t => { const d = new Date(t), p = n => String(n).padStart(2, '0'); return `${p(d.getHours())}:${p(d.getMinutes())}`; };
const short = s => String(s || '').split(/[·,，]/)[0].trim();
let serial = 0;

/** The usual backend: server/server.py, or anything that answers like it. */
class HTTPSource {
  constructor(base, token) { this.base = base.replace(/\/$/, ''); this.token = token; }
  async ask(path, method = 'GET') {
    const r = await fetch(this.base + path, { method, cache: 'no-store', headers: this.token ? { Authorization: 'Bearer ' + this.token } : {} });
    if (!r.ok) throw new Error(`${r.status} ${path}`);
    return r.json();
  }
  box() { return this.ask('/box'); }
  letter(id) { return this.ask('/letters/' + encodeURIComponent(id)); }
  open(id) { return this.ask(`/letters/${encodeURIComponent(id)}/open`, 'POST'); }
  url(path) { return `${this.base}/assets/${path.split('/').map(encodeURIComponent).join('/')}` + (this.token ? '?token=' + encodeURIComponent(this.token) : ''); }
}

/* ---------------------------------------------------------------- paper things 纸做的东西 */

function postmark(env, ink, faded) {
  const id = 'pm' + ++serial;
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 155 100');
  s.setAttribute('class', 'mark');
  s.innerHTML = `<defs><path id="${id}" d="M61 50m-34 0a34 34 0 1 1 68 0a34 34 0 1 1 -68 0"/>${faded ? `<linearGradient id="${id}g"><stop offset="0" stop-color="#fff"/><stop offset=".4" stop-color="#fff" stop-opacity=".15"/><stop offset=".7" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity=".2"/></linearGradient><mask id="${id}m"><rect x="-10" y="-10" width="200" height="140" fill="url(#${id}g)"/></mask>` : ''}</defs>
    <g fill="none" stroke="${ink}" ${faded ? `mask="url(#${id}m)"` : ''}><circle cx="61" cy="50" r="42" stroke-width="1.3"/><circle cx="61" cy="50" r="28" stroke-width=".8"/>
    <text font-size="10" fill="${ink}" stroke="none" letter-spacing="2"><textPath href="#${id}" startOffset="2%">${esc(env.ring)}</textPath></text>
    <text x="61" y="54" font-size="11" fill="${ink}" stroke="none" text-anchor="middle">${esc(env.mid)}</text>
    ${[32, 44, 56, 68].map(y => `<path d="M103 ${y}q7-5 14 0t14 0 14 0" stroke-width="1.2"/>`).join('')}</g>`;
  return s;
}

export class PostcardRack extends HTMLElement {
  static observedAttributes = ['src', 'lang', 'token', 'theme'];
  #root = this.attachShadow({ mode: 'open' });
  #life = null;

  connectedCallback() { this.#start(); }
  disconnectedCallback() { this.#life?.abort(); this.#life = null; this.#hush(); }
  attributeChangedCallback(k, a, b) { if (this.#life && a !== b) this.#start(); }
  set source(s) { this._source = s; if (this.isConnected) this.#start(); }
  get source() { return this._source || new HTTPSource(this.base, this.getAttribute('token')); }
  get base() { return this.getAttribute('src') || HOME; }
  get words() { return { ...WORDS[(this.getAttribute('lang') || document.documentElement.lang || 'en').startsWith('zh') ? 'zh' : 'en'], ...this.text }; }

  async #start() {
    this.#life?.abort();
    this.#hush();
    const life = this.#life = new AbortController();
    this.sig = { signal: life.signal };
    this.src = this.source;
    this.w = this.words;
    this.fulls = new Map();
    this.held = null;
    this.angle = this.turn = this.angle ?? 0;
    const css = el('link'); css.rel = 'stylesheet'; css.href = new URL('postcards.css', import.meta.url).href;
    this.room = el('div', 'room');
    this.room.dataset.theme = this.getAttribute('theme') || '';
    this.#root.replaceChildren(css, this.room);
    this.#daylight();
    await new Promise(r => { css.onload = css.onerror = r; });
    if (life.signal.aborted) return;
    this.#build();
    await this.refresh();
    const tick = setInterval(() => document.hidden || this.held || this.refresh(), 60000);
    life.signal.addEventListener('abort', () => clearInterval(tick));
    window.addEventListener('keydown', e => this.#key(e), this.sig);
    new ResizeObserver(() => this.#fit()).observe(this.room);
    this.#fit();
  }

  /** Reads the mailbox again. 重新看一眼信箱。 */
  async refresh() {
    const life = this.#life;
    try {
      const box = await this.src.box();
      if (life !== this.#life) return;
      const same = JSON.stringify(box) === this.seen;
      this.box = box; this.seen = JSON.stringify(box);
      if (!same) this.#lay();
      this.note.textContent = box.letters.length ? '' : this.w.empty;
    } catch (e) {
      console.warn('[postcard-rack]', e);
      if (life === this.#life && !this.box) this.note.textContent = this.w.failed;
    }
  }

  /** The light in the room follows the clock: low from the left in the morning, long and warm in the evening. */
  #daylight() {
    const h = new Date().getHours() + new Date().getMinutes() / 60, up = clamp((h - 6) / 12, 0, 1), low = Math.abs(up - 0.5) * 2;
    const r = this.room.style;
    r.setProperty('--lean', `${(up - 0.5) * -64}deg`);
    r.setProperty('--from', `${20 + up * 55}%`);
    r.setProperty('--warm', String(Math.round(low ** 3 * 100)));
    r.setProperty('--sun', String(h > 5.5 && h < 18.5 ? 1 : 0.25));
  }

  #build() {
    const w = this.w;
    this.rack = el('div', 'rack');
    this.rack.tabIndex = 0;
    this.faces = [0, 1, 2, 3].map(i => {
      const f = el('div', 'face');
      f.style.setProperty('--i', i);
      f.append(el('div', 'arch', el('i'), el('span', 'sign', w.title)), el('i', 'post l'), el('i', 'post r'));
      f.slots = [0, 1, 2, 3].map(() => { const s = el('div', 'shelf', el('i', 'glass'), el('i', 'rail')); f.append(s); return s; });
      f.shade = el('i', 'shade');
      f.append(f.shade);
      this.rack.append(f);
      return f;
    });
    this.rack.append(el('i', 'base'));
    this.stage = el('div', 'stage', this.rack);
    this.mail = button('mail', w.mail);
    this.road = el('div', 'road');
    this.mapcard = button('mapcard', w.map);
    this.mapcard.innerHTML = '<svg viewBox="0 0 90 70"><path d="M2 8 30 2v60L2 68zM30 2l30 6v60l-30-6zM60 8l28-6v60l-28 6z"/><path class="w" d="M12 22q10 4 18-2t24 6 24-6M10 44q16-8 26 0t20 2 24-8"/><path class="p" d="M18 50 40 30 68 42"/></svg>';
    this.mapcard.onclick = () => this.#map();
    this.note = el('p', 'note');
    this.desk = el('div', 'desk', this.mail, this.road, this.mapcard);
    this.over = el('div', 'over');
    this.room.append(el('div', 'wall', ...['panels', 'panels low'].map(c => el('div', c, ...Array.from({ length: 5 }, () => el('i')))), el('i', 'sun')), this.stage, this.desk, this.note, this.over);
    this.#turning();
  }

  #fit() {
    const W = this.room.clientWidth, H = this.room.clientHeight;
    if (!W || !H) return;
    const rack = Math.min((H - 130) / 1.94, W * (W > 700 ? 0.3 : 0.66), 380);
    this.room.style.setProperty('--u', `${rack / 100}px`);
    this.room.style.setProperty('--card', `${Math.min(W * 0.88, (H - 190) * 1.1, 560)}px`);
    this.room.classList.toggle('wide', W > 900);
    this.#pose();
  }

  /* ---- the rack 架子 ---- */

  #lay() {
    const ls = this.box.letters, w = this.w, now = Date.now();
    this.opened = ls.filter(l => l.state === 'opened');
    this.sealed = ls.filter(l => l.state === 'arrived');
    this.pages = Math.max(4, Math.ceil(this.opened.length / 8));
    for (const f of this.faces) f.page = null;
    this.mail.hidden = !this.sealed.length;
    if (this.sealed.length) {
      const pile = this.sealed.slice(0, 3).reverse().map((l, i, a) => { const e = this.#envelope(l); e.style.setProperty('--k', a.length - 1 - i); return e; });
      this.mail.replaceChildren(...pile, el('i', 'holder'), el('span', 'tag', w.unopened(this.sealed.length)));
      this.mail.onclick = () => this.#envelopeUp(this.sealed[0], this.mail.querySelector('.env:nth-last-of-type(1)') || this.mail);
    }
    const out = ls.filter(l => l.state === 'transit'), busy = ls.some(l => l.state === 'writing');
    this.road.hidden = !out.length && !busy;
    if (out.length) {
      const m = Math.max(1, Math.round((Math.min(...out.map(l => l.arrive)) - now) / 60000));
      this.road.replaceChildren(el('b', '', out.length > 1 ? w.roads(out.length) : w.road), el('small', '', w.left(Math.floor(m / 60), m % 60)));
    } else if (busy) this.road.replaceChildren(el('b', '', w.writing));
    this.mapcard.hidden = !this.box.foot?.length;
    this.#pose();
  }

  #pose() {
    if (!this.faces) return;
    this.rack.style.transform = `translateZ(calc(var(--u) * -50)) rotateY(${this.angle}deg)`;
    const p = -this.angle / 90;
    this.faces.forEach((f, i) => {
      const q = i + 4 * Math.round((p - i) / 4), off = Math.abs(p - q);       // which quarter turn this face stands for now
      f.shade.style.opacity = Math.min(0.5, off * 0.4);
      f.classList.toggle('away', off > 1.02);
      const page = mod(q, this.pages || 4);
      if (this.opened && f.page !== page) { f.page = page; this.#fill(f, page); }
    });
  }

  #fill(f, page) {
    f.slots.forEach((s, r) => {
      s.querySelectorAll('.card').forEach(c => c.remove());
      this.opened.slice(page * 8 + r * 2, page * 8 + r * 2 + 2).forEach(l => {
        const c = button('card', l.place), im = el('img');
        im.alt = ''; im.draggable = false; im.decoding = 'async'; im.src = this.src.url(l.art || '');
        c.append(im, el('span', 'cap', el('b', '', short(l.place)), el('small', '', l.year != null ? this.w.year(l.year) : '')));
        c.dataset.id = l.id;
        s.append(c);
      });
    });
  }

  #turning() {
    let x0 = null, a0 = 0, v = 0, last = 0, t = 0, moved = false, raf = 0;
    let before = 0;
    const go = now => {
      const near = Math.round(this.turn / 90) * 90, dt = before ? Math.min(100, now - before) : 16;
      before = now;
      this.angle += (near - this.angle) * (1 - Math.exp(-dt / 110));               // by time, so every screen turns alike
      if (Math.abs(near - this.angle) < 0.05) { this.angle = near; this.#pose(); raf = 0; return; }
      this.#pose();
      raf = requestAnimationFrame(go);
    };
    this.settle = a => { this.turn = a; if (!raf) { before = 0; raf = requestAnimationFrame(go); } };
    this.sig.signal.addEventListener('abort', () => cancelAnimationFrame(raf));
    this.stage.addEventListener('pointerdown', e => { if (e.button) return; cancelAnimationFrame(raf); raf = 0; x0 = last = e.clientX; a0 = this.angle; v = 0; t = e.timeStamp; moved = false; });
    this.room.addEventListener('pointermove', e => {
      if (x0 == null) return;
      if (!moved && Math.abs(e.clientX - x0) < 6) return;
      if (!moved) { moved = true; try { this.stage.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ } }
      v = 0.7 * v + 0.3 * (e.clientX - last) / Math.max(1, e.timeStamp - t); last = e.clientX; t = e.timeStamp;
      this.angle = a0 + (e.clientX - x0) * 0.34;
      this.#pose();
    });
    const up = () => { if (x0 == null) return; x0 = null; if (moved) this.settle(clamp(this.angle + v * 110, Math.round(a0 / 90) * 90 - 90, Math.round(a0 / 90) * 90 + 90)); else this.settle(this.angle); };
    this.room.addEventListener('pointerup', up); this.room.addEventListener('pointercancel', up);
    this.stage.addEventListener('click', e => { const c = e.target.closest('.card'); if (c && !moved) this.#cardUp(this.opened.find(l => l.id === c.dataset.id), c); });
    let wheel = 0;
    this.stage.addEventListener('wheel', e => { const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0; if (!d) return; e.preventDefault(); if (Date.now() < wheel || Math.abs(d) < 8) return; wheel = Date.now() + 450; this.settle(Math.round(this.angle / 90) * 90 - Math.sign(d) * 90); }, { passive: false });
  }

  #key(e) {
    if (e.defaultPrevented || e.composedPath().some(n => n.matches?.('input, textarea, select, [contenteditable]'))) return;
    if (e.key === 'Escape' && this.held) return this.back();
    if (!this.held && this.rack.matches(':focus-within') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) this.settle(Math.round(this.angle / 90) * 90 + (e.key === 'ArrowLeft' ? 90 : -90));
  }

  /** One step back. Returns false at the rack, so a page can do its own thing. 退一层。 */
  back() {
    if (!this.held) return false;
    this.held.back();
    return true;
  }

  async #full(id) {
    if (!this.fulls.has(id)) this.fulls.set(id, await this.src.letter(id));
    return this.fulls.get(id);
  }

  /* ---- a postcard in the hand 拿到眼前 ---- */

  #postcard(l) {
    const front = el('div', 'side front'), im = el('img');
    im.alt = l.place || ''; im.draggable = false;
    if (l.art) im.src = this.src.url(l.art);
    front.append(im);
    const stamp = el('span', 'stamp');
    if (l.stamp) { const s = el('img'); s.alt = ''; s.src = this.src.url(l.stamp); stamp.append(s); }
    const right = el('div', 'to', stamp, el('div', 'lines', el('span'), el('span'), el('span')));
    return el('div', 'postcard', el('div', 'flip', front, el('div', 'side behind', el('div', 'words'), right)));
  }

  #write(card, f) {
    const big = card.querySelector('.front img');
    if (f.art && big) { const im = new Image(); im.src = this.src.url(f.art); im.decode().then(() => { big.src = im.src; }, () => {}); }
    card.querySelector('.words').replaceChildren(el('p', '', f.back), el('small', '', f.env.from));
    card.querySelector('.to').append(postmark(f.env, 'var(--ink)'));
    const [a, b, c] = card.querySelectorAll('.lines span');
    a.textContent = f.env.to; b.textContent = f.place; c.textContent = f.year != null ? this.w.year(f.year) : f.era;
  }

  async #cardUp(l, from) {
    if (this.held || !l) return;
    const card = this.#postcard(l), life = this.#life;
    const held = this.#hold(card, from);
    this.#flippable(card);
    const r = from.getBoundingClientRect();
    from.classList.add('gone');
    held.home = () => from.isConnected ? from : null;
    held.after = () => from.classList.remove('gone');
    this.#fly(card, r, true);
    try {
      const f = await this.#full(l.id);
      if (this.held !== held || life !== this.#life) return;
      this.#write(card, f);
      this.#below(held, f);
    } catch (e) { console.warn('[postcard-rack]', e); if (this.held === held) held.under.replaceChildren(el('p', 'note', this.w.shut)); }
  }

  #hold(thing, from) {
    const veil = el('div', 'veil'), under = el('div', 'under');
    const held = this.held = { thing, under, from, home: () => null, after: () => {}, back: () => this.#down(held) };
    this.over.replaceChildren(veil, el('div', 'hand', thing, under));
    this.over.classList.add('on');
    this.room.classList.add('holding');
    veil.onclick = () => this.back();
    let y0 = null, dy = 0;
    const hand = this.over.querySelector('.hand');
    hand.addEventListener('pointerdown', e => { y0 = e.clientY; dy = 0; });
    hand.addEventListener('pointermove', e => { if (y0 == null || held.locked) return; dy = Math.max(0, e.clientY - y0); if (dy > 8) thing.style.translate = `0 ${dy * 0.7}px`; });
    const up = () => { if (y0 == null) return; y0 = null; held.dragged = dy > 8; if (dy > 110) this.back(); else thing.style.translate = ''; };
    hand.addEventListener('pointerup', up); hand.addEventListener('pointercancel', up);
    return held;
  }

  /** Moves a thing between a place in the room and the middle of the screen. */
  #fly(thing, r, coming) {
    const to = thing.getBoundingClientRect(), k = r.width / to.width;
    const there = { transform: `translate(${r.left + r.width / 2 - to.left - to.width / 2}px, ${r.top + r.height / 2 - to.top - to.height / 2}px) scale(${k})` }, here = { transform: 'none' };
    return thing.animate(coming ? [there, here] : [here, there], { duration: coming ? 560 : 420, easing: coming ? 'cubic-bezier(.2,.8,.2,1)' : 'cubic-bezier(.5,0,.4,1)', fill: coming ? 'backwards' : 'forwards' }).finished.catch(() => {});
  }

  async #down(held) {
    if (held.leaving) return;
    held.leaving = true;
    this.#hush();
    held.under.classList.remove('on');
    this.over.classList.remove('on');
    const home = held.home();
    held.thing.querySelector('.flip')?.classList.remove('turned');
    if (home) await this.#fly(held.thing, home.getBoundingClientRect(), false);
    else await held.thing.animate([{}, { opacity: 0, transform: 'translateY(40px)' }], { duration: 300, fill: 'forwards' }).finished.catch(() => {});
    held.after();
    if (this.held === held) { this.held = null; this.over.replaceChildren(); this.room.classList.remove('holding'); this.refresh(); }
  }

  #flippable(card) {
    card.tabIndex = 0;
    const flip = () => card.querySelector('.flip').classList.toggle('turned');
    card.addEventListener('click', () => { if (this.held?.dragged) { this.held.dragged = false; return; } flip(); });
    card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
  }

  #below(held, f) {
    const read = button('read', '', this.w.unfold);
    read.onclick = () => this.#letter(f);
    const things = el('div', 'things', ...(f.enclosures || []).map(x => {
      const im = el('img'); im.alt = '';
      im.src = x.svg ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(x.svg.includes('xmlns=') ? x.svg : x.svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')) : this.src.url(x.image || '');      // an image never runs scripts
      const b = button('thing', x.name, im, el('span', '', x.name));
      if (x.note) b.onclick = () => { const s = b.querySelector('span'); s.textContent = s.textContent === x.name ? x.note : x.name; };
      return b;
    }));
    held.under.replaceChildren(read, this.#tune(f), things);
    requestAnimationFrame(() => held.under.classList.add('on'));
    if (this.hasAttribute('play')) this.#play(f);
  }

  /* ---- the song 歌 ---- */

  #tune(f) {
    if (!f.song) return el('span');
    const b = button('tune', this.w.song, el('span', 'eq', el('i'), el('i'), el('i')), f.songTitle || '♪');
    b.classList.toggle('on', this.audio?.dataset.id === f.id && !this.audio.paused);
    b.onclick = () => this.audio?.dataset.id === f.id && !this.audio.paused ? this.audio.pause() : this.#play(f);
    return b;
  }
  #play(f) {
    if (!f.song) return;
    if (this.audio?.dataset.id !== f.id) {
      this.#hush();
      const a = this.audio = new Audio(this.src.url(f.song));
      a.dataset.id = f.id; a.loop = true;
      a.onplay = a.onpause = () => this.#root.querySelectorAll('.tune').forEach(b => b.classList.toggle('on', !a.paused));
    }
    this.audio.play().catch(e => console.info('[postcard-rack]', e.message));
  }
  #hush() { if (this.audio) { this.audio.pause(); this.audio.removeAttribute('src'); this.audio = null; } }

  /* ---- an unopened letter 没拆的信 ---- */

  #envelope(l) {
    const v = l.env, dark = v.dark || DARK.has(v.paper), e = el('div', `env${dark ? ' dark' : ''}${v.vertical ? ' tall' : ''}`);
    e.style.setProperty('--paper', `url("${v.custom ? this.src.url(v.custom) : `${this.base}/envelopes/${v.paper}.webp`}")`);
    if (SHIFT[v.paper]) e.style.setProperty('--left', SHIFT[v.paper] + '%');
    const stamp = el('span', 'stamp');
    if (l.stamp) { const s = el('img'); s.alt = ''; s.draggable = false; s.src = this.src.url(l.stamp); stamp.append(s); }
    e.append(el('span', 'from', v.from), el('span', 'addr', v.to), stamp, postmark(v, dark ? '#dcc27a' : RED.has(v.paper) ? '#a8322a' : '#2b2015', l.state !== 'opened'));
    return e;
  }

  #seal(v) {
    const chop = v.seal === 'chop', s = el('span', chop ? 'seal chop' : 'seal'), im = el('img');
    im.alt = ''; im.draggable = false;
    im.src = `${this.base}/envelopes/${chop ? 'chop' : 'wax_' + (v.sealName || 'shenhong')}.webp`;
    const g = el('b', '', v.sealGlyph || '');
    if (chop) g.style.background = v.sealColor?.[0] || '#9e2a1e';
    s.append(im, g);
    return s;
  }

  async #envelopeUp(l, from) {
    if (this.held) return;
    const v = l.env, front = this.#envelope(l), sheet = cls => { const s = this.#envelope(l); s.replaceChildren(); s.classList.add(cls); return s; };
    const card = this.#postcard({ ...l, art: '' }), seal = button('crack', this.w.mail, this.#seal(v));
    const flap = el('div', 'flap', sheet('out'), sheet('in'));
    const back = el('div', 'eback', sheet('inside'), card, sheet('pocket'), flap, seal);
    const thing = el('div', 'envelope', el('div', 'turner', el('div', 'efront', front), back));
    const held = this.#hold(thing, from);
    held.home = () => this.mail.hidden ? null : this.mail;
    held.locked = true;
    held.under.replaceChildren(el('p', 'when', this.w.sent(day(l.sent), clock(l.arrive))));
    held.under.classList.add('on');
    this.mail.classList.add('gone');
    held.after = () => this.mail.classList.remove('gone');
    await this.#fly(thing, from.getBoundingClientRect(), true);
    await wait(260);
    if (this.held !== held || held.leaving) return;
    thing.classList.add('turned');
    seal.onclick = async e => {
      e.stopPropagation();
      if (held.busy) return;
      held.busy = true;
      held.back = () => {};                                   // a seal is broken or it is not 封蜡没有掰一半的
      let f;
      try { f = await this.src.open(l.id); } catch (err) {
        console.warn('[postcard-rack]', err);
        held.busy = false; held.back = () => this.#down(held);
        held.under.replaceChildren(el('p', 'when', this.w.shut));
        return;
      }
      this.fulls.set(l.id, f);
      this.dispatchEvent(new CustomEvent('letteropen', { detail: f }));
      if (this.held !== held) return;
      held.under.classList.remove('on');
      const im = card.querySelector('.front img');
      if (f.art) { im.src = this.src.url(f.art); await Promise.race([im.decode().catch(() => {}), wait(2500)]); }
      seal.classList.add('broken');
      thing.classList.add('opening');
      await wait(420);
      flap.classList.add('open');
      await wait(620);
      flap.classList.add('behind');
      await wait(260);
      this.#write(card, f);
      thing.classList.add('drawn');
      await wait(820);
      thing.classList.add('gone');
      await wait(500);
      if (this.held !== held) return;
      held.thing = card;                                       // from here on it is a postcard
      this.over.querySelector('.hand').replaceChildren(card, held.under);
      card.style.cssText = '';
      this.#flippable(card);
      held.locked = false;
      held.home = () => null;
      held.back = () => this.#down(held);
      this.#below(held, f);
    };
  }

  /* ---- the letter 信纸 ---- */

  #letter(f) {
    const w = this.w, held = this.held, sheet = el('article', 'sheet tint-' + (f.letter || 'writing'));
    sheet.tabIndex = -1;
    const year = f.year != null && !String(f.era).includes(String(Math.abs(f.year))) ? w.year(f.year) : '';
    const body = el('div', 'body', ...String(f.body).split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p => /^[·.\s・*]{3,}$/.test(p) ? el('p', 'gap', '· · ·') : el('p', '', p)));
    sheet.append(postmark(f.env, 'var(--red)'), el('h2', '', f.place), el('p', 'era', [year, f.era].filter(Boolean).join(' · ')), el('p', 'era', f.time), el('hr'), body);
    if (f.heart) sheet.append(el('div', 'heart', el('small', '', w.heart), ...f.heart.split(/\n\s*\n/).map(p => el('p', '', p))));
    sheet.append(el('p', 'foot', w.sent(day(f.sent), clock(f.arrive))));
    if (f.song) sheet.append(this.#tune(f));
    const view = el('div', 'view', el('div', 'window'), el('div', 'scroll', sheet));
    if (f.art) view.firstChild.style.backgroundImage = `url("${this.src.url(f.art)}")`;
    this.over.append(view);
    requestAnimationFrame(() => requestAnimationFrame(() => view.classList.add('on')));
    sheet.focus({ preventScroll: true });
    this.dispatchEvent(new CustomEvent('letterread', { detail: f }));
    const was = held.back;
    const close = () => { held.back = was; view.classList.remove('on'); view.style.translate = ''; setTimeout(() => view.remove(), 420); };
    held.back = close;
    view.onclick = e => { if (!e.target.closest('.sheet')) close(); };
    let s = null, dx = 0;                                       // pull it to the right to put it away 往右拉，收起来
    view.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') s = { x: e.clientX, y: e.clientY, lock: '' }; dx = 0; });
    view.addEventListener('pointermove', e => {
      if (!s) return;
      const x = e.clientX - s.x, y = e.clientY - s.y;
      if (!s.lock && Math.hypot(x, y) > 9) s.lock = x > 0 && x > Math.abs(y) * 1.3 ? 'x' : 'y';
      if (s.lock === 'x') { dx = Math.max(0, x); view.style.translate = dx + 'px 0'; }
    });
    const up = () => { if (!s) return; s = null; if (dx > 90) close(); else view.style.translate = ''; };
    view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
  }

  /* ---- the map 地图 ---- */

  async #map() {
    if (this.held) return;
    const w = this.w, life = this.#life, held = this.held = { back: () => {} };
    this.land ??= await fetch(this.base + '/land.json').then(r => r.json()).catch(e => { console.warn('[postcard-rack]', e); return null; });
    if (life !== this.#life) return;
    if (!this.land) { this.held = null; return; }
    const by = Object.fromEntries(this.box.letters.map(l => [l.id, l])), K = this.land.k * 10;
    const all = this.box.foot, stops = all.filter(f => f.geo).map(f => ({ ...f, l: by[f.id] || {}, x: f.geo[1] * K, y: f.geo[0] * -10 }));
    const years = all.map(f => f.year).filter(y => y != null).sort((a, b) => a - b), off = all.length - stops.length;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const legs = stops.slice(1).map((b, i) => { const a = stops[i], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - Math.hypot(b.x - a.x, b.y - a.y) * 0.16; return `<path class="leg" pathLength="1" d="M${a.x} ${a.y}Q${mx} ${my} ${b.x} ${b.y}"/>`; });
    svg.innerHTML = legs.join('');
    const pins = stops.map(s => { const b = button('pin', s.place, el('i'), el('span', '', short(s.place), el('small', '', s.year != null ? w.year(s.year) : ''))); b.onclick = e => { e.stopPropagation(); pick(stops.indexOf(s), true); }; return b; });
    const walk = button('walk', '', w.walk), whole = button('walk', '', w.all), strip = el('div', 'strip'), name = el('div', 'name');
    const cards = stops.map((s, i) => { const b = button('mini', s.place), im = el('img'); im.alt = ''; im.draggable = false; im.src = this.src.url(s.l.art || ''); b.append(im); b.onclick = () => i === cur ? read() : pick(i, true); return b; });
    strip.append(...cards);
    const sum = el('div', 'sum', el('p', '', w.places(stops.length)), years.length ? el('p', '', w.span(w.year(years[0]), w.year(years.at(-1)))) : null, off ? el('small', '', w.lost(off)) : null);
    const unfold = button('read', '', w.unfold);
    const ground = el('canvas'), map = el('div', 'map', ground, svg, el('div', 'pins', ...pins), el('div', 'fade'), el('header', '', sum, walk, whole), el('footer', '', strip, name, unfold));
    this.over.replaceChildren(map);
    this.room.classList.add('holding');
    requestAnimationFrame(() => requestAnimationFrame(() => map.classList.add('on')));

    const paths = [...svg.querySelectorAll('.leg')];
    let V = { x: 0, y: 0, s: 1 }, cur = -1, raf = 0, playing = 0;
    const size = () => [map.clientWidth, map.clientHeight];
    /* Moving, the map slides two pictures of the world about. Standing still, it is drawn once more, sharp. 动的时候挪底图，停下来画清楚。 */
    const ink2d = ground.getContext('2d'), dpr = Math.min(devicePixelRatio || 1, 2), look = getComputedStyle(map), land = new Path2D(this.land.a), WORLD = [-1850, -880, 3700, 1560];
    const tone = k => look.getPropertyValue(k).trim();
    const coast = (c, k, x, y, u) => {
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, c.canvas.width, c.canvas.height);
      c.setTransform(k, 0, 0, k, x, y); c.lineJoin = 'round';
      c.strokeStyle = tone('--coast');
      c.globalAlpha = 0.16; c.lineWidth = 12 * u / k; c.stroke(land);
      c.globalAlpha = 1; c.fillStyle = tone('--paper'); c.fill(land);
      c.lineWidth = 0.8 * u / k; c.stroke(land);
    };
    const picture = (s, k) => { const canvas = el('canvas'); canvas.width = WORLD[2] * k; canvas.height = WORLD[3] * k; coast(canvas.getContext('2d'), k, -WORLD[0] * k, -WORLD[1] * k, k / s); return { canvas, k }; };
    const far = picture(0.42, 0.7), near = picture(1, 1.15);
    let rest = 0;
    const draw = still => {
      const [W, H] = size();
      svg.setAttribute('viewBox', `${V.x - W / 2 / V.s} ${V.y - H / 2 / V.s} ${W / V.s} ${H / V.s}`);
      svg.style.setProperty('--z', 1 / V.s);
      ground.width === Math.round(W * dpr) && ground.height === Math.round(H * dpr) || (ground.width = Math.round(W * dpr), ground.height = Math.round(H * dpr));
      if (still) coast(ink2d, V.s * dpr, W * dpr / 2 - V.x * V.s * dpr, H * dpr / 2 - V.y * V.s * dpr, dpr);
      else {
        const m = V.s < 0.65 ? far : near, k = V.s * dpr / m.k;
        ink2d.setTransform(1, 0, 0, 1, 0, 0);
        ink2d.clearRect(0, 0, ground.width, ground.height);
        ink2d.setTransform(k, 0, 0, k, W * dpr / 2 - (V.x - WORLD[0]) * V.s * dpr, H * dpr / 2 - (V.y - WORLD[1]) * V.s * dpr);
        ink2d.drawImage(m.canvas, 0, 0);
        clearTimeout(rest);
        rest = setTimeout(() => map.isConnected && draw(true), 110);
      }
      const put = [];
      const order = stops.map((_, i) => i).sort((a, b) => (b === cur) - (a === cur) || b - a);
      for (const i of order) {
        const x = (stops[i].x - V.x) * V.s + W / 2, y = (stops[i].y - V.y) * V.s + H / 2, p = pins[i];
        p.style.transform = `translate(${x}px, ${y}px)`;
        p.w ??= p.lastChild.offsetWidth;
        const left = x + p.w + 16 > W, box = left ? [x - p.w - 10, y - 9] : [x + 10, y - 9];
        const hit = i !== cur && put.some(([a, b, c]) => box[0] < a + c + 4 && a < box[0] + p.w + 4 && Math.abs(b - box[1]) < 17);
        p.classList.toggle('left', left); p.classList.toggle('quiet', hit || y < 96);
        if (!hit) put.push([...box, p.w]);
      }
    };
    const least = () => Math.max(size()[0] / 3600, 0.16);
    const fit = ps => {
      const [W, H] = size(), xs = ps.map(p => p.x), ys = ps.map(p => p.y), a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...ys), d = Math.max(...ys);
      const s = clamp(Math.min((W - 110) / Math.max(b - a, 40), (H - 340) / Math.max(d - c, 40)), least(), 2.4);
      return { x: (a + b) / 2, y: (c + d) / 2 + 60 / s, s };
    };
    const fly = (T, ms = 900) => new Promise(done => {
      cancelAnimationFrame(raf);
      const A = { ...V }, t0 = performance.now(), far = clamp(Math.hypot(T.x - A.x, T.y - A.y) * Math.min(A.s, T.s) / size()[0] * 0.45, 0, 0.6);
      const step = now => {
        if (!map.isConnected) return done();
        const t = clamp((now - t0) / ms, 0, 1), e = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
        V = { x: A.x + (T.x - A.x) * e, y: A.y + (T.y - A.y) * e, s: Math.exp(Math.log(A.s) + Math.log(T.s / A.s) * e) * (1 - far * Math.sin(Math.PI * t)) };
        draw();
        t < 1 ? raf = requestAnimationFrame(step) : done();
      };
      raf = requestAnimationFrame(step);
    });
    const pick = (i, go) => {
      if (i !== cur) {
        cur = i;
        const s = stops[i];
        cards.forEach((c, k) => c.classList.toggle('on', k === i)); pins.forEach((p, k) => p.classList.toggle('on', k === i));
        name.replaceChildren(el('b', '', s.place), el('small', '', [s.year != null && !String(s.era).includes(String(Math.abs(s.year))) ? w.year(s.year) : '', s.era].filter(Boolean).join(' · ')), ...(s.us || []).map(u => el('small', '', u)));
      }
      cards[i].scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
      return go ? fly({ x: stops[i].x, y: stops[i].y + 70 / Math.max(V.s, 0.9), s: Math.max(V.s, 0.9) }, playing ? 1400 : 900) : draw(true);
    };
    const read = async () => { try { const f = await this.#full(stops[cur].id); if (this.held === held) this.#letter(f); } catch (e) { console.warn('[postcard-rack]', e); } };
    unfold.onclick = read;
    const halt = () => { playing++; walk.textContent = w.walk; map.classList.remove('walking'); paths.forEach(p => { p.style.strokeDashoffset = 0; }); };
    let on = false;
    walk.onclick = async () => {
      if (on) { on = false; return halt(); }
      on = true;
      const me = ++playing;
      walk.textContent = w.stop;
      map.classList.add('walking');
      paths.forEach(p => { p.style.transition = 'none'; p.style.strokeDashoffset = 1; });
      for (let i = 0; i < stops.length && me === playing && map.isConnected; i++) {
        if (i) { paths[i - 1].style.transition = ''; paths[i - 1].style.strokeDashoffset = 0; }
        await pick(i, true);
        await wait(650);
      }
      if (me === playing) { on = false; halt(); playing = 0; }
    };
    whole.onclick = () => { if (on) { on = false; halt(); } fly(fit(stops), 1100); };
    const touch = new Map();
    let pinch = 0;
    svg.addEventListener('pointerdown', e => { if (on) { on = false; halt(); } cancelAnimationFrame(raf); touch.set(e.pointerId, e); svg.setPointerCapture(e.pointerId); pinch = 0; });
    svg.addEventListener('pointermove', e => {
      const o = touch.get(e.pointerId);
      if (!o) return;
      if (touch.size === 1) { V.x -= (e.clientX - o.clientX) / V.s; V.y -= (e.clientY - o.clientY) / V.s; }
      touch.set(e.pointerId, e);
      if (touch.size === 2) { const [a, b] = [...touch.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (pinch) V.s = clamp(V.s * d / pinch, least(), 5); pinch = d; }
      requestAnimationFrame(() => draw());
    });
    for (const t of ['pointerup', 'pointercancel']) svg.addEventListener(t, e => { touch.delete(e.pointerId); pinch = 0; });
    map.addEventListener('wheel', e => {
      if (e.target.closest('.strip')) return;
      e.preventDefault();
      const r = map.getBoundingClientRect(), [W, H] = size(), px = (e.clientX - r.left - W / 2) / V.s + V.x, py = (e.clientY - r.top - H / 2) / V.s + V.y, s = clamp(V.s * Math.exp(-e.deltaY * 0.0022), least(), 5);
      V = { x: px - (px - V.x) * V.s / s, y: py - (py - V.y) * V.s / s, s };
      draw();
    }, { passive: false });
    const ro = new ResizeObserver(() => draw(true));
    ro.observe(map);
    held.back = () => { on = false; playing++; clearTimeout(rest); ro.disconnect(); cancelAnimationFrame(raf); map.classList.remove('on'); this.#hush(); setTimeout(() => { if (this.held === held) { this.held = null; this.over.replaceChildren(); this.room.classList.remove('holding'); } }, 380); };
    if (!stops.length) return;
    V = fit(stops);
    pick(stops.length - 1, false);
  }
}

if (!customElements.get('postcard-rack')) customElements.define('postcard-rack', PostcardRack);
