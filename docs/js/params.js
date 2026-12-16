// Turns edit settings (slider units) into shader uniforms.
import { computeGeometry } from './geometry.js';
import { defaultMaskAdj } from './settings.js';

export const FILTER_IDS = 10;
// Slider response: gentle near zero, about 2x stronger at ±100 (v in slider units, returns a fraction).
export const boost = (v) => { const x = (v || 0) / 100; return x * (1 + x * x); };
const STRETCH_MODE = { none: 0, levels: 0, arcsinh: 1, ghs: 2 };

// Effective light/color values: user + auto (+ brilliance mix-in)
export function effectiveLight(s) {
  const L = { ...s.light }, C = { ...s.color };
  if (s.auto.on && s.auto.values) {
    const k = s.auto.strength / 100;
    for (const [key, v] of Object.entries(s.auto.values)) {
      if (key in L) L[key] += v * k; else if (key in C) C[key] += v * k;
    }
  }
  return { L, C };
}

function hsv2rgb(h, s, v) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
}

export function isIdentityCurve(c) { return c.length === 2 && c[0][0] === 0 && c[0][1] === 0 && c[1][0] === 1 && c[1][1] === 1; }
export function isDefaultLevels(l) { return l.lo === 0 && l.hi === 1 && l.gamma === 1 && l.olo === 0 && l.ohi === 1; }

// ctx: { W, H, kind, encoding }
export function buildUniforms(s, ctx, opts = {}) {
  const u = [];
  const f = (n, v) => u.push([n, '1f', v]);
  const { L, C } = effectiveLight(s);
  const b = boost(L.brilliance);
  const contrast = boost(L.contrast) + 0.12 * b;
  const highlights = boost(L.highlights) - 0.45 * b;
  const shadows = boost(L.shadows) + 0.5 * b;
  const P0 = [L.exposure, contrast, highlights, shadows];
  const P1 = [boost(L.whites), boost(L.blacks), boost(C.temp), boost(C.tint)];
  const P2 = [boost(C.saturation), boost(s.effects.clarity), boost(s.effects.dehaze), boost(s.effects.texture)];
  const P3 = [s.detail.sharpness / 100, s.detail.noise / 100, boost(C.vibrance), boost(s.effects.definition)];
  u.push(['uP0', '4f', P0], ['uP1', '4f', P1], ['uP2', '4f', P2], ['uP3', '4f', P3]);
  f('uBrightness', boost(L.brightness) + 0.1 * b);
  f('uBlackPoint', boost(L.blackPoint));
  const encoding = s.encoding || ctx.encoding;
  f('uSrcSRGB', encoding === 'srgb' ? 1 : 0);
  f('uIsRaw', ctx.kind === 'raw' ? 1 : 0);
  f('uRawEV', ctx.kind === 'raw' ? 0.5 : 0);
  // lens
  f('uVigCorr', s.lens.vigCorr / 100);
  u.push(['uCA', '2f', [1 + s.lens.caR * 0.0012, 1 + s.lens.caB * 0.0012]]);
  f('uDefringe', s.lens.defringe / 100);
  // astro
  const A = s.astro;
  const gOn = A.grad.on && A.grad.coef;
  f('uGradOn', gOn ? 1 : 0);
  const coef = new Float32Array(30);
  if (gOn) coef.set(A.grad.coef.slice(0, 30));
  u.push(['uGrad', '1fv', coef]);
  u.push(['uGradPed', '3f', gOn ? A.grad.ped : [0, 0, 0]]);
  f('uGradStr', A.grad.strength / 100);
  const nk = A.neutral.on ? A.neutral.strength / 100 : 0;
  u.push(['uNeutral', '3f', A.neutral.off.map((v) => v * nk)]);
  const st = A.stretch;
  u.push(['uStMode', '1i', STRETCH_MODE[st.mode] || 0]);
  if (st.mode === 'arcsinh') u.push(['uSt', '4f', [st.beta, st.black, 0, 0]]);
  else u.push(['uSt', '4f', [Math.exp(st.D) - 1, st.b, st.SP, st.gBlack]]);
  f('uStPreserve', st.preserve ? 1 : 0);
  const lvl = s.levels;
  const lvOn = !(isDefaultLevels(lvl.m) && isDefaultLevels(lvl.r) && isDefaultLevels(lvl.g) && isDefaultLevels(lvl.b));
  f('uLvOn', lvOn ? 1 : 0);
  const lvArr = [];
  for (const k of ['m', 'r', 'g', 'b']) { const q = lvl[k]; lvArr.push(q.lo, q.hi, 1 / Math.max(q.gamma, 0.01), q.olo); }
  u.push(['uLv', '4fv', new Float32Array(lvArr)]);
  u.push(['uLvHi', '4f', [lvl.m.ohi, lvl.r.ohi, lvl.g.ohi, lvl.b.ohi]]);
  f('uHot', A.hot / 100); f('uStar', A.star / 100); f('uScnr', A.scnr / 100);
  f('uColorNoise', s.detail.colorNoise / 100);
  f('uAirlight', 0.92);
  // effects
  u.push(['uVig', '2f', [Math.max(-1, Math.min(1, boost(s.effects.vignette) * 0.75 + s.effects.vignette / 400)), s.effects.vigMid / 100]]);
  u.push(['uGrain', '2f', [s.effects.grain / 100, Math.max(1, s.effects.grainSize / 25)]]);
  // HSL
  const hsl = new Float32Array(24); let hslOn = 0;
  for (let i = 0; i < 8; i++) {
    hsl[i * 3] = s.hsl.h[i] / 100; hsl[i * 3 + 1] = s.hsl.s[i] / 100; hsl[i * 3 + 2] = s.hsl.l[i] / 100;
    if (s.hsl.h[i] || s.hsl.s[i] || s.hsl.l[i]) hslOn = 1;
  }
  u.push(['uHsl', '3fv', hsl]); f('uHslOn', hslOn);
  // color grading
  const gr = s.grade;
  const tone = (t) => { const c = hsv2rgb(t.h, 1, 1); const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; const k = t.s / 100 * 0.15; return [(c[0] - y) * k, (c[1] - y) * k, (c[2] - y) * k, t.l / 100]; };
  u.push(['uGrSh', '4f', tone(gr.sh)], ['uGrMid', '4f', tone(gr.mid)], ['uGrHi', '4f', tone(gr.hi)]);
  u.push(['uGrBal', '2f', [gr.blending / 100, gr.balance / 100]]);
  f('uGrOn', (gr.sh.s || gr.mid.s || gr.hi.s || gr.sh.l || gr.mid.l || gr.hi.l) ? 1 : 0);
  // curves
  const cv = s.curves;
  f('uLutOn', (isIdentityCurve(cv.master) && isIdentityCurve(cv.r) && isIdentityCurve(cv.g) && isIdentityCurve(cv.b)) ? 0 : 1);
  // filter
  u.push(['uFilter', '1i', s.filter.type || 0]); f('uFilterStr', s.filter.strength / 100);
  // science
  f('uCmapOn', s.science.cmap && s.science.cmap !== 'none' ? 1 : 0);
  // masks
  const madj = new Float32Array(32 * 4), mstar = new Float32Array(8);
  let maxSlot = -1;
  let anyClar = P2[1] !== 0, anyDef = P3[3] !== 0, anyTex = P2[3] !== 0, anyLocal = P0[2] !== 0 || P0[3] !== 0 || P2[2] !== 0;
  let anyNoise = P3[1] !== 0, anySharp = P3[0] !== 0, anyStarMode = false;
  if (!opts.noMasks) {
    for (const m of s.masks) {
      if (m.slot == null || !m.on) continue;
      const a = { ...defaultMaskAdj(), ...m.adj };
      const o = m.slot * 16;
      const vals = [a.exposure, boost(a.contrast), boost(a.highlights), boost(a.shadows),
        boost(a.whites), boost(a.blacks), boost(a.temp), boost(a.tint),
        boost(a.saturation), boost(a.clarity), boost(a.dehaze), boost(a.texture),
        a.sharpness / 100, a.noise / 100, 0, 0];
      madj.set(vals, o);
      mstar[m.slot] = m.star || 0;
      maxSlot = Math.max(maxSlot, m.slot);
      if (a.clarity) anyClar = true; if (a.texture) anyTex = true;
      if (a.highlights || a.shadows || a.dehaze) anyLocal = true;
      if (a.noise) anyNoise = true; if (a.sharpness) anySharp = true;
      if (m.star) anyStarMode = true;
    }
  }
  u.push(['uMaskAdj', '4fv', madj], ['uMaskStar', '1fv', mstar], ['uMaskCount', '1i', maxSlot + 1]);
  u.push(['uFlags', '4f', [anyClar ? 1 : 0, anyDef ? 1 : 0, anyTex ? 1 : 0, anyLocal ? 1 : 0]]);
  const need = A.hot > 0 || A.star > 0 || anyNoise || anySharp || s.lens.defringe > 0 || anyStarMode;
  f('uNeed', need ? 1 : 0);
  const G = computeGeometry(s.geometry, s.lens, ctx.W, ctx.H);
  u.push(['uCrop', '4f', [G.crop.x, G.crop.y, G.crop.w, G.crop.h]], ['uFrame', '2f', [G.frameW, G.frameH]], ['uFlip', '2f', G.flip],
    ['uRotS', '3f', G.rotS], ['uPersp', '2f', G.persp], ['uRot90', '1f', G.k], ['uDist', '1f', G.dist]);
  return { u, G };
}

// Uniforms for rendering one mask's weight map
export function maskUniforms(m) {
  const T = { linear: 1, radial: 2, subject: 3, luminance: 4, color: 5, all: 6 };
  const M = { add: 0, subtract: 1, intersect: 2 };
  const comps = (m.comps || []).slice(0, 6);
  const type = new Int32Array(6), mode = new Int32Array(6), inv = new Float32Array(6), A = new Float32Array(24), B = new Float32Array(24);
  comps.forEach((c, i) => {
    type[i] = T[c.type] || 0; mode[i] = M[c.mode] || 0; inv[i] = c.invert ? 1 : 0;
    let a = [0, 0, 0, 0], b = [0, 0, 0, 0];
    if (c.type === 'linear') a = [c.x0, c.y0, c.x1, c.y1];
    else if (c.type === 'radial') { a = [c.cx, c.cy, c.rx, c.ry]; b = [c.angle || 0, (c.feather ?? 50) / 100, 0, 0]; }
    else if (c.type === 'luminance') a = [c.lo / 100, c.hi / 100, (c.feather ?? 10) / 100, 0];
    else if (c.type === 'color') { a = [c.r, c.g, c.b, 0]; b = [(c.tol ?? 30) / 100 * 1.2, 0, 0, 0]; }
    A.set(a, i * 4); B.set(b, i * 4);
  });
  return [
    ['uCompN', '1i', comps.length], ['uCType', '1iv', type], ['uCMode', '1iv', mode], ['uCInv', '1fv', inv],
    ['uCA_', '4fv', A], ['uCB_', '4fv', B], ['uMaskInv', '1f', m.invert ? 1 : 0],
  ];
}
