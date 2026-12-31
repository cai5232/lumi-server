// 画法：平涂两档明暗、布上的花纹、纸的颗粒；夜空；发光用的几张小图
import * as THREE from 'three';

// 深夜蓝这一路的色号（从原图左上、右下那两张床上取的，再提亮一点点）。以后做别的配色，换这一张表
export const PAL = {
  ink: '#0a0914', navy: '#25336b', indigo: '#4a548f', mist: '#a9b7dc', cream: '#ece0d2', white: '#f7f2ea',
  pink: '#dba0ae', rose: '#c4587a', lilac: '#b7a6e0', butter: '#efd79a', tan: '#c79a72',
  clawd: '#cf7a58', tomato: '#d5503c', leaf: '#6f9476', glass: '#cfe0f5', label: '#f4ecdf', screen: '#dfe9ff',
};
// 暗部 = 往这种夜色里掺 mix、再压暗到 mul。所有东西的暗部都带一点蓝紫，不发灰不发黑
export const NIGHT = { color: '#262a6e', mix: .46, mul: .8 };
export const SKY = { top: '#0b0e27', bottom: '#060612', haze: '#252d66' };
// 白纸底那一版：纸色、床底下那团影子的颜色，梦泡泡里面的夜色（比整屏夜空亮一点、蓝一点，压在白纸上才不发闷）
export const PAPER = { paper: '#f7f5f0', shadow: '#b4bcdb', top: '#151b4a', bottom: '#0f1338', haze: '#2d387e' };

const RAMP = (() => {      // 一条从黑到白的直线：让内置的卡通材质把「受光多少」原样交出来，几档明暗自己切
  const n = 256, d = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) d.set([i, i, i, 255], i * 4);
  const t = new THREE.DataTexture(d, n, 1, THREE.RGBAFormat); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
})();

export const GRAIN = { value: new THREE.Vector2(2, .1) };      // 纸的颗粒：一粒几个屏幕像素、深浅差多少
// 画法：一共五种，默认是网点（STYLE 的值是 2）。
// 另外四种没删，地址里写 ?style=0 这样还能看。所有材质和夜空共用这一个数，换画法不用重编着色器。
// 0 平涂：两档明暗，交界线手抖一点  1 贴纸：平涂，明暗差收小，每样东西外面一圈奶白的边（边是 main.js 另挂的壳）
// 2 网点：暗部不是一块色，是一粒粒越暗越大的网点  3 蜡笔：盖不匀、露纸，暗部是一道道斜排线，边是毛的  4 水彩：明暗晕开，颜料往轮廓上积，亮处透纸
export const STYLES = ['平涂', '贴纸', '网点', '蜡笔', '水彩'];
export const STYLE = { value: 2 };

const NOISE = /* glsl */`
  float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float vn2(vec2 x){ vec2 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
  vec2 rot(vec2 p, float a){ float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
  float vn3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
    return mix(mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), f.x), f.y), f.z); }`;

// 一种颜色的材质。o：color 颜色 / map 贴图 / flat 不分明暗（黑的、发光的面）/ alpha 半透明 /
// pat 花纹（1 颗粒绒 2 格子 3 圆点 4 横条）patCol 花纹的颜色 patScale 花纹的密度 / mix、mul 这一种暗部单独调 / fog 远了要不要化进夜色里
export function toon(slot, o = {}) {
  const m = new THREE.MeshToonMaterial({
    color: o.color ?? PAL[slot] ?? '#ff00ff', gradientMap: RAMP, map: o.map ?? null,
    transparent: o.alpha != null, opacity: o.alpha ?? 1, depthWrite: o.alpha == null, side: o.side ?? THREE.FrontSide,
  });
  m.fog = o.fog ?? true; m.name = slot;
  const u = {
    uNight: { value: new THREE.Vector4(...new THREE.Color(NIGHT.color).toArray(), 0) }, uShade: { value: new THREE.Vector2(o.mix ?? NIGHT.mix, o.mul ?? NIGHT.mul) },
    uPat: { value: new THREE.Vector2(o.pat ?? 0, o.patScale ?? 1) }, uPatCol: { value: new THREE.Color(o.patCol ?? '#ffffff') },
    uFlat: { value: o.flat ? 1 : 0 }, uGrain: GRAIN, uStyle: STYLE,
  };
  m.userData.u = u;
  m.customProgramCacheKey = () => 'dream-toon';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOp; varying vec2 vMyUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOp = position; vMyUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec4 uNight; uniform vec2 uShade, uPat, uGrain; uniform vec3 uPatCol; uniform float uFlat, uStyle;
        varying vec3 vOp; varying vec2 vMyUv;
        float gT = 0.;
        ${NOISE}`)
      .replace('#include <lights_toon_pars_fragment>', THREE.ShaderChunk.lights_toon_pars_fragment.replace('reflectedLight.directDiffuse +=', 'gT += irradiance.r;\n\treflectedLight.directDiffuse +='))
      .replace('#include <opaque_fragment>', /* glsl */`{
          vec3 base = diffuseColor.rgb;
          vec2 q = vMyUv * uPat.y;
          if (uPat.x > 3.5) {                             // 4 横条
            base = mix(base, uPatCol, step(.5, fract(q.y)));
          } else if (uPat.x > 2.5) {                      // 3 圆点：隔一行错半格
            q.x += step(1., mod(floor(q.y), 2.)) * .5;
            base = mix(base, uPatCol, 1. - smoothstep(.15, .19, length(fract(q) - .5)));
          } else if (uPat.x > 1.5) {                      // 2 格子：横竖两组条，叠到的地方最深
            vec2 g = step(.5, fract(q));
            base = mix(base, uPatCol, (g.x + g.y) * .5);
          } else if (uPat.x > .5) {                       // 1 颗粒绒：深色的布上撒一层浅一点的粗颗粒
            float s = vn2(q) * .6 + vn2(q * .31 + 7.) * .4;                 // 细颗粒，再叠一层大一点的疏密
            base = mix(base, uPatCol, smoothstep(.52, .7, s) * .55 * (1. - smoothstep(.7, 1.5, fwidth(q.x) + fwidth(q.y))));      // 离远了颗粒比像素还小，就收掉，免得闪
          }
          vec3 shade = mix(base, uNight.rgb, uShade.x) * uShade.y;
          float wob = (vn3(vOp * 9.) - .5) * .09;                               // 明暗的交界线手抖一点
          float lit = max(smoothstep(.47, .51, gT + wob), uFlat);
          vec3 col = mix(shade, base, lit);                                     // 0 平涂
          vec2 fc = gl_FragCoord.xy / uGrain.x;                                 // 屏幕上的位置，一粒纸颗粒算 1
          if (uStyle > 3.5) {                                                   // 4 水彩
            float ndv = clamp(dot(normalize(normal), normalize(vViewPosition)), 0., 1.);
            float wash = vn3(vOp * 2.3 + 4.) * .6 + vn3(vOp * 5.1) * .4;        // 水色深一块浅一块
            float soft = max(smoothstep(.22, .72, gT + wob * 2.), uFlat);       // 明暗是晕开的，没有硬边
            col = mix(mix(base, shade, .72), base, soft);
            col = mix(col, vec3(1.), (1. - smoothstep(.2, .7, wash)) * .24 * soft * (1. - uFlat * .8));      // 亮处水多的地方淡下去、透出纸（黑的、发光的面少淡一些，不然发花）
            col *= 1. - pow(1. - ndv, 2.5) * .34;                               // 颜料往边上积：轮廓深一圈
            col *= 1. + (wash - .5) * .18;
          } else if (uStyle > 2.5) {                                            // 3 蜡笔
            float tooth = vn2(fc * .9) * .6 + vn2(fc * 2.3 + 5.) * .4;          // 纸的牙口
            float streak = vn2(rot(fc, .78) * vec2(.07, .7) + 3.);              // 顺着一个方向的笔触
            float cov = smoothstep(.2, .6, tooth * .55 + streak * .55);         // 蜡笔盖住了几成
            float litC = max(smoothstep(.43, .55, gT + wob + (vn2(fc * .35) - .5) * .24), uFlat);      // 明暗的边是毛的
            float hatch = smoothstep(.3, .7, fract((fc.x + fc.y) * .16 + vn2(fc * .2) * .6));          // 暗部是一道道斜排线
            col = mix(mix(base, shade, .4 + .6 * hatch), base, litC);
            col = mix(mix(col, vec3(1.), .36), col, cov);                       // 没盖住的地方露纸
          } else if (uStyle > 1.5) {                                            // 2 网点
            float dark = (1. - smoothstep(.2, .72, gT + wob)) * (1. - uFlat);   // 0 亮 … 1 暗，连续的
            float r = sqrt(dark) * .64;                                         // 越暗，点越大
            float ink = 1. - smoothstep(r - .07, r + .07, length(fract(rot(fc, .52) / 3.4) - .5));
            col = mix(base, shade * .92, max(ink * step(.02, dark), smoothstep(.86, 1., dark)));      // 最暗的地方连成一片
          } else if (uStyle > .5) {                                             // 1 贴纸
            col = mix(mix(shade, base, .38), base, lit);
          }
          col *= 1. + (vn3(vOp * 3.1 + 11.) - .5) * .07;                        // 颜料涂得不太匀
          col *= 1. + (h21(floor(fc)) - .5) * uGrain.y;                         // 纸的颗粒
          outgoingLight = col;
        }
        #include <opaque_fragment>`);
  };
  return m;
}

// 贴纸那种画法的白边：把模型沿法线撑大一圈、只画背面。uW 是边有多宽（main.js 按屏幕高度换算好，在屏幕上远近一样粗）。
// 不写深度：它自己的身子随后画上来盖住里面，只剩外面一圈；谁先画谁后画由 main.js 按远近排
export const HULL = new THREE.ShaderMaterial({
  uniforms: { uColor: { value: new THREE.Color('#fbf6ec') }, uW: { value: .001 } }, side: THREE.BackSide, depthWrite: false,
  vertexShader: /* glsl */`attribute vec3 oNormal; uniform float uW;
    void main() { vec4 mv = modelViewMatrix * vec4(position, 1.); mv.xyz += normalize(normalMatrix * oNormal) * uW * -mv.z; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: /* glsl */`uniform vec3 uColor; void main() { gl_FragColor = vec4(uColor, 1.);
    #include <colorspace_fragment>
  }`,
});
// 撑大用的法线：同一个位置上的顶点（硬边会把一个角拆成好几个）法线加起来取平均，壳才不会在棱上裂开。每个几何体只算一次
export function hullNormals(geo) {
  if (geo.attributes.oNormal) return;
  const pos = geo.attributes.position, nn = geo.attributes.normal, map = new Map(), keys = new Array(pos.count), on = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const k = keys[i] = `${Math.round(pos.getX(i) * 4000)},${Math.round(pos.getY(i) * 4000)},${Math.round(pos.getZ(i) * 4000)}`;
    let a = map.get(k); if (!a) map.set(k, a = [0, 0, 0]);
    a[0] += nn.getX(i); a[1] += nn.getY(i); a[2] += nn.getZ(i);
  }
  for (let i = 0; i < pos.count; i++) { const a = map.get(keys[i]), l = Math.hypot(a[0], a[1], a[2]) || 1; on.set([a[0] / l, a[1] / l, a[2] / l], i * 3); }
  geo.setAttribute('oNormal', new THREE.BufferAttribute(on, 3));
}

// 夜空：上下一道渐变，树和床身后垫一团亮一点的雾蓝（东西靠它从底色里分出来），远处稀稀的小星星。
// 点了哪样东西，就把它的小像（tPat）斜着铺开，慢慢地飘。着色器里夜色上、白纸上各盖一遍。
// PAT：cell 一格多大（屏幕高度的几分之几）、tilt 整片斜多少、alpha 在夜色上盖上去几成、lift 盖之前先往白里提几成、tint 留几成它本来的颜色（1 = 不染）、dim 树身后再淡掉几成；
// paper 是白纸上的：alpha 盖上去几成、deepen 颜色压深到几成。
// 白纸上铺得实一些（.62），泡泡里不铺（alpha 0）：泡泡里铺了会跟前面的东西抢。
//
//
// 想看泡泡里也铺的样子：地址里写 ?patin=.34
// night 是整屏夜空那一版当时的数：像先往夜色里染过再盖
export const PAT = { cell: .17, tilt: -.44, alpha: 0, lift: .4, tint: 1, dim: .25, paper: { alpha: .62, deepen: 1 }, night: { cell: .19, alpha: .56, lift: 0, tint: .46, dim: .45 } };
const BLANK = new THREE.DataTexture(new Uint8Array(4), 1, 1); BLANK.needsUpdate = true;
export function makeSky(paper = false) {      // paper：白纸底，夜色只在梦泡泡里。泡泡多大、什么形状由 main.js 填（一整只云朵，或者比屏幕还大、只露下沿云边）
  const C = paper ? PAPER : SKY;
  const m = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: {
      uTop: { value: new THREE.Color(C.top) }, uBot: { value: new THREE.Color(C.bottom) }, uHaze: { value: new THREE.Color(C.haze) },
      uPaper: { value: paper ? 1 : 0 }, uPaperCol: { value: new THREE.Color(PAPER.paper) }, uShadowCol: { value: new THREE.Color(PAPER.shadow) },
      uBub: { value: new THREE.Vector4(.5, .6, .3, .3) }, uBump: { value: .05 }, uBumpN: { value: 24 }, uAnchor: { value: new THREE.Vector2(.4, .5) }, uRise: { value: 0 }, uShad: { value: new THREE.Vector4(.5, .1, .3, .05) },      // 泡泡鼓满时的中心和横竖半径、边上一个个小圆多大、一圈几个（最多 24）、从哪一点鼓起来、鼓了几成（0 没有 … 1 鼓满）；影子的中心和横竖半径（都按屏幕高度算，main.js 的 frame() 填）
      uApex: { value: new THREE.Vector2(.5, .9) }, uTree: { value: new THREE.Vector2(.5, .2) }, uC2: { value: new THREE.Vector2(.5, .2) }, uAspect: { value: 1 }, uDpr: { value: 1 }, uTime: { value: 0 }, uGrain: GRAIN, uStyle: STYLE,
      tPat: { value: BLANK }, uShow: { value: 0 }, uPat: { value: new THREE.Vector4(paper ? PAT.cell : PAT.night.cell, PAT.tilt, paper ? PAT.alpha : PAT.night.alpha, paper ? PAT.tint : PAT.night.tint) },
      uPatMore: { value: new THREE.Vector4(paper ? PAT.dim : PAT.night.dim, PAT.paper.alpha, PAT.paper.deepen, paper ? PAT.lift : PAT.night.lift) },
      uPatFade: { value: new THREE.Vector3(-2, -1, 0) },      // 白纸上那层小像从屏幕多高起淡、到多高淡完、最淡剩几成（年报的字压在下半截；默认不淡）
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 1., 1.); }',
    fragmentShader: /* glsl */`uniform vec3 uTop, uBot, uHaze; uniform vec2 uApex, uTree, uC2, uGrain; uniform float uAspect, uDpr, uTime, uShow, uPaper, uBump, uBumpN, uRise, uStyle; uniform sampler2D tPat; uniform vec4 uBub, uShad, uPat, uPatMore; uniform vec3 uPaperCol, uShadowCol, uPatFade; uniform vec2 uAnchor; varying vec2 vUv;
      ${NOISE}
      void main(){
        vec2 fc = gl_FragCoord.xy / uGrain.x;                                       // 屏幕上的位置，一粒纸颗粒算 1
        vec3 col = mix(uBot, uTop, smoothstep(0., 1., vUv.y));
        float wob = (vn2(vUv * vec2(uAspect, 1.) * 5.) - .5) * .1;                    // 雾的边不是正圆
        vec2 q = (vUv - uApex) * vec2(uAspect, 1.);                                   // 树身后一团树形的雾光：上尖下宽。以星星为原点，往下是负的
        float t = -q.y / uTree.y, hw = mix(.05, uTree.x, pow(clamp(t, 0., 1.), .85));  // t：0 树顶 … 1 树底；hw：这一高度上半边有多宽
        float tree = (1. - smoothstep(-.1, .13, abs(q.x) - hw + wob)) * smoothstep(-.16, .05, t) * (1. - smoothstep(.9, 1.3, t));
        if (uStyle > 1.5 && uStyle < 2.5) {                                         // 网点：雾光也是一粒粒的网点
          float r = sqrt(tree) * .6;
          col = mix(col, uHaze * 1.12, (1. - smoothstep(r - .07, r + .07, length(fract(rot(fc, .52) / 3.4) - .5))) * step(.02, tree));
        } else col = mix(col, uHaze, tree * .92);
        if (uStyle > 3.5) col *= 1. + (vn2(vUv * vec2(uAspect, 1.) * 7.) * .6 + vn2(vUv * vec2(uAspect, 1.) * 19.) * .4 - .5) * .34;      // 水彩：夜色深一块浅一块
        if (uStyle > 2.5 && uStyle < 3.5) col = mix(col, uHaze * 1.25, smoothstep(.45, .8, vn2(rot(fc, .78) * vec2(.05, .6))) * .3);      // 蜡笔：夜色上一道道笔触
        vec2 p;
        p = (vUv - uC2) * vec2(uAspect, 1.) / vec2(.36, .2);                          // 床身后再垫一团扁的、淡一点的：黑床头和黑床身靠它显出来
        float bedGlow = pow(1. - smoothstep(0., 1., length(p) + wob), 1.5);
        bedGlow *= 1. - uPaper;                                                      // 白纸底那一版床后面不垫光，改在纸上落一团影子
        col = mix(col, uHaze, bedGlow * .8);
        vec4 tx = vec4(0.);                                                         // 斜着铺满的那一样东西：先取出这一点上的像，夜色上、白纸上各盖一遍
        if (uShow > .002) {
          vec2 k = rot((vUv - .5) * vec2(uAspect, 1.), uPat.y) / uPat.x;            // 斜过来的格子
          k.x += uTime * .055;                                                      // 顺着斜线慢慢往一头飘
          float row = floor(k.y); k.x += mod(row, 2.) * .5;                         // 隔一行错半格
          vec2 cid = vec2(floor(k.x), row), f = fract(k) - .5;
          float sway = sin(uTime * .7 + cid.x * 1.7 + cid.y * 2.3);                 // 每一个自己再晃一点
          vec2 uv = rot(f - vec2(0., sway * .035), sway * .12) / .86 + .5;
          tx = texture2D(tPat, uv) * step(abs(uv.x - .5), .5) * step(abs(uv.y - .5), .5);
          tx = vec4(mix(uHaze * 1.3, tx.rgb / max(tx.a, .001), uPat.w), tx.a * uShow);
        }
        float stamp = tx.a * uPat.z * (1. - uPatMore.x * max(tree, bedGlow));        // 树和床身后淡一些，不跟前面的东西抢
        col = mix(col, mix(tx.rgb, vec3(1.), uPatMore.w), stamp);
        vec2 g = gl_FragCoord.xy / (uDpr * 34.), id = floor(g); float r = h21(id);
        if (r > .8) {                                                               // 五格里有一格有星
          vec2 o = (vec2(h21(id + 3.1), h21(id + 7.7)) - .5) * .7; float big = fract(r * 17.);
          float s = 1. - smoothstep(.012 + .028 * big, .03 + .045 * big, length(fract(g) - .5 - o));
          col += vec3(.7, .76, 1.) * s * (.2 + .18 * sin(uTime * (.25 + r) + r * 40.)) * (1. - min(1., stamp * 2.2));
        }
        if (uPaper > .5) {                                                          // 白纸底：夜色只在梦泡泡里
          vec2 sh = (vUv - uShad.xy) * vec2(uAspect, 1.) / uShad.zw;
          float sd = pow(1. - smoothstep(0., 1., length(sh)), 1.5) * .9;            // 床底下一团软影子：看得出床是浮着的
          if (uStyle > 1.5 && uStyle < 2.5) { float r = sqrt(sd) * .6; sd = (1. - smoothstep(r - .07, r + .07, length(fract(rot(fc, .52) / 3.4) - .5))) * step(.02, sd) * .8; }      // 网点：影子也是网点
          if (uStyle > 2.5 && uStyle < 3.5) sd *= .35 + .65 * smoothstep(.3, .7, fract((fc.x + fc.y) * .16 + vn2(fc * .2) * .6));      // 蜡笔：影子是斜排线
          vec3 paper = mix(uPaperCol, uShadowCol, sd);
          paper = mix(paper, tx.rgb * uPatMore.z, tx.a * uPatMore.y * mix(uPatFade.z, 1., smoothstep(uPatFade.x, uPatFade.y, vUv.y)));               // 那一样东西在白纸上照样铺：盖得更实、压深一点
          float inside = 0.;
          if (uRise > .002) {                                                       // 泡泡：一圈小圆围出来的云朵形，从 uAnchor 那一点鼓起来
            vec2 A = vec2(uAspect, 1.), b = (vUv * A - uAnchor * A) / uRise + (uAnchor - uBub.xy) * A, ax = uBub.zw - uBump;      // ax：小圆的圆心排在这一圈上
            float d = (length(b / ax) - 1.) * min(ax.x, ax.y);                      // 中间先垫一个椭圆
            for (int i = 0; i < 24; i++) {
              float fi = float(i); if (fi >= uBumpN) break;
              float th = (fi + .3 * sin(fi * 2.4)) / uBumpN * 6.2832;               // 圆心的间隔不太匀
              float br = uBump * (.84 + .34 * fract(sin(fi * 12.99) * 43758.5)) * (1. + .03 * sin(uTime * .9 + fi * 1.7));      // 大小不一，各自慢慢鼓一鼓
              d = min(d, length(b - ax * vec2(cos(th), sin(th))) - br);
            }
            d *= uRise;
            float fw = fwidth(d) * 1.2;
            if (uStyle > 3.5) { d += (vn2(vUv * A * 9.) - .5) * uBump * .16; fw = uBump * .05; col *= 1. - smoothstep(-uBump * .2, 0., d) * .28; }      // 水彩：边洇开一点，颜料往边上积
            else {
              if (uStyle > 2.5) d += (vn2(fc * .45) - .5) * uBump * .09;            // 蜡笔：边是毛的
              col = mix(col, uHaze, smoothstep(-uBump * .45, 0., d) * .42);         // 贴着泡泡的边亮一圈
            }
            inside = 1. - smoothstep(-fw, fw, d);
          }
          col = mix(paper, col, inside);
        }
        col *= 1. + (h21(floor(gl_FragCoord.xy / uGrain.x)) - .5) * uGrain.y;
        gl_FragColor = vec4(col, 1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
  mesh.frustumCulled = false; mesh.renderOrder = -1000;
  return mesh;
}

// 发光用的小图：一团光晕、四角星、小圆圈
function draw(size, f) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  f(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export const TEX = {
  halo: draw(256, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.25, 'rgba(255,255,255,.55)'); r.addColorStop(.6, 'rgba(255,255,255,.14)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  }),
  star: draw(128, (g, s) => {      // 四角星：四条往里凹的弧围成的
    const c = s / 2, R = s * .47, k = .13;
    g.translate(c, c); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -R);
    for (let i = 1; i <= 4; i++) { const a = i * Math.PI / 2 - Math.PI / 2, b = a - Math.PI / 4; g.quadraticCurveTo(Math.cos(b) * R * k, Math.sin(b) * R * k, Math.cos(a) * R, Math.sin(a) * R); }
    g.fill();
  }),
  ring: draw(64, (g, s) => { g.strokeStyle = '#fff'; g.lineWidth = s * .085; g.beginPath(); g.arc(s / 2, s / 2, s * .3, 0, Math.PI * 2); g.stroke(); }),
};
export function sprite(kind, color = '#ffffff', opacity = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX[kind], color, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
  s.raycast = () => {};
  return s;
}
