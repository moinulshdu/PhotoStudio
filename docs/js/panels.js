// Tool tabs. Every tab is rebuilt from the current settings when shown.
import { A, on, emit, changed, commit, requestRender, stageImage, runAuto, encoding, getMask, freeSlot, maskBits, uploadMaskBits, geometry, replaceSettings, viewMetrics } from './core.js';
import { el, icon, sliderRow, segmented, toggle, section, button, hint, toast, busy, modal, ask, confirmBox } from './ui.js';
import { SLIDERS, FILTERS, HSL_BANDS, MASK_ADJ, BUILTIN_PRESETS, getPath, setPath, clone, defaultSettings, defaultMaskAdj } from './settings.js';
import { monotoneCurve } from './engine.js';
import { fitGradient, neutralizeBackground, autoStretch, histogram } from './astro.js';
import { detectSubject } from './subject.js';
import { buildUniforms } from './params.js';
import * as MK from './markup.js';
import * as LY from './layers.js';
import { tabParticles } from './particles.js';

export const TABS = [
  ['favorites', 'star', 'Favorites'], ['auto', 'auto', 'Auto'], ['light', 'light', 'Light'], ['color', 'color', 'Color'],
  ['effects', 'effects', 'Effects'], ['curves', 'curves', 'Curves'], ['astro', 'astro', 'Astro'], ['masks', 'masks', 'Masks'],
  ['heal', 'heal', 'Heal'], ['crop', 'crop', 'Crop'], ['detail', 'detail', 'Detail'], ['lens', 'lens', 'Lens'],
  ['markup', 'markup', 'Markup'], ['layers', 'layers', 'Layers'], ['science', 'science', 'Science'], ['particles', 'particles', 'Particles'],
];

// ---------------------------------------------------------------- favorites
const DEFAULT_FAV = ['light.exposure', 'light.highlights', 'light.shadows', 'light.contrast', 'color.temp', 'color.vibrance', 'effects.clarity', 'effects.dehaze'];
export const ACTIONS = {
  'action.auto': { label: 'Auto on/off', run: () => toggleAuto() },
  'action.autostretch': { label: 'Auto-stretch (astro)', run: () => doAutoStretch() },
  'action.gradient': { label: 'Remove gradient (astro)', run: () => doGradient() },
  'action.neutral': { label: 'Neutralize background (astro)', run: () => doNeutral() },
  'action.subject': { label: 'New subject mask', run: () => createMask('subject') },
};
export function favorites() { try { return JSON.parse(localStorage.getItem('ps.fav')) || DEFAULT_FAV.slice(); } catch { return DEFAULT_FAV.slice(); } }
function saveFav(list) { localStorage.setItem('ps.fav', JSON.stringify(list)); }
function favStar(path) {
  const b = el('button', { class: 'favstar', title: 'Add to Favorites' });
  const upd = () => { const on = favorites().includes(path); b.textContent = on ? '★' : '☆'; b.classList.toggle('on', on); };
  b.onclick = (e) => { e.stopPropagation(); const f = favorites(); const i = f.indexOf(path); if (i >= 0) f.splice(i, 1); else f.push(path); saveFav(f); upd(); toast(i >= 0 ? 'Removed from Favorites' : 'Added to Favorites'); };
  upd(); return b;
}

export function slider(path, extraDef = {}) {
  const def = { ...SLIDERS[path], ...extraDef };
  return sliderRow(def, () => getPath(A.S, path), (v, final) => { setPath(A.S, path, v); changed(final); }, { extra: favStar(path) });
}
const sliders = (...paths) => paths.map((p) => slider(p));

// ---------------------------------------------------------------- tab builders
export function buildTab(id) {
  if (!A.img && id !== 'favorites') return el('div', { class: 'empty' }, hint('Open a photo to start editing.'));
  const f = { favorites: tabFavorites, auto: tabAuto, light: tabLight, color: tabColor, effects: tabEffects, curves: tabCurves, astro: tabAstro,
    masks: tabMasks, heal: tabHeal, crop: tabCrop, detail: tabDetail, lens: tabLens, science: tabScience,
    markup: () => el('div', {}, MK.secMarkupTools(), MK.secMarkupStyle(), MK.secSignature()), layers: () => LY.tabLayers(), particles: tabParticles }[id];
  return f();
}

function tabFavorites() {
  const list = favorites();
  const wrap = el('div');
  let editing = false;
  const render = () => {
    wrap.innerHTML = '';
    const f = favorites();
    if (!A.img) wrap.append(hint('Open a photo to use your favorite tools.'));
    if (!editing) {
      for (const id of f) {
        if (ACTIONS[id]) wrap.append(button(ACTIONS[id].label, () => A.img && ACTIONS[id].run(), 'wide'));
        else if (SLIDERS[id] && A.img) wrap.append(slider(id));
      }
      if (!f.length) wrap.append(hint('Tap the ☆ next to any slider to add it here.'));
      wrap.append(el('div', { class: 'row-end' }, button('Edit list', () => { editing = true; render(); })));
    } else {
      f.forEach((id, i) => {
        const label = ACTIONS[id]?.label || SLIDERS[id]?.label || id;
        wrap.append(el('div', { class: 'favrow' }, el('span', {}, label),
          el('button', { class: 'iconbtn', onclick: () => { if (i > 0) { [f[i - 1], f[i]] = [f[i], f[i - 1]]; saveFav(f); render(); } } }, icon('up', 16)),
          el('button', { class: 'iconbtn', onclick: () => { if (i < f.length - 1) { [f[i + 1], f[i]] = [f[i], f[i + 1]]; saveFav(f); render(); } } }, icon('down', 16)),
          el('button', { class: 'iconbtn', onclick: () => { f.splice(i, 1); saveFav(f); render(); } }, icon('trash', 16))));
      });
      const sel = el('select', {}, el('option', { value: '' }, 'Add a tool…'),
        ...Object.entries(ACTIONS).filter(([k]) => !f.includes(k)).map(([k, v]) => el('option', { value: k }, '⚡ ' + v.label)),
        ...Object.entries(SLIDERS).filter(([k]) => !f.includes(k)).map(([k, v]) => el('option', { value: k }, v.label)));
      sel.onchange = () => { if (sel.value) { f.push(sel.value); saveFav(f); render(); } };
      wrap.append(sel, el('div', { class: 'row-end' }, button('Reset to default', () => { saveFav(DEFAULT_FAV.slice()); render(); }), button('Done', () => { editing = false; render(); }, 'primary')));
    }
  };
  void list; render();
  return wrap;
}

// ---- Auto & filters & presets
export function toggleAuto() {
  if (!A.S.auto.on) { A.S.auto.values = runAuto(); A.S.auto.on = true; }
  else A.S.auto.on = false;
  commit(); requestRender(); emit('settings');
}
function tabAuto() { return el('div', {}, secAuto(), secFilters(), secPresets()); }
export function secAuto() {
  const s = A.S;
  const autoBtn = el('button', { class: 'bigtoggle' + (s.auto.on ? ' on' : ''), onclick: () => toggleAuto() }, icon('auto', 22), el('span', {}, s.auto.on ? 'Auto is on' : 'Auto'));
  return section('', autoBtn, s.auto.on ? slider('auto.strength') : hint('One tap gives a balanced starting point. You can still adjust everything.'),
    s.auto.on ? el('div', { class: 'row-end' }, button('Recalculate', () => { s.auto.values = runAuto(); commit(); requestRender(); emit('settings'); })) : null);
}
export function secFilters() {
  const s = A.S;
  const grid = el('div', { class: 'filters' });
  FILTERS.forEach((name, i) => {
    const cv = el('canvas', { width: 84, height: 84 });
    const tile = el('button', { class: 'ftile' + (s.filter.type === i ? ' on' : ''), onclick: () => { s.filter.type = i; commit(); requestRender(); emit('settings'); } }, cv, el('span', {}, name));
    grid.append(tile);
    setTimeout(() => drawThumb(cv, i), 30 + i * 15);
  });
  return section('Filters', grid, s.filter.type ? slider('filter.strength') : null);
}
export function secPresets() {
  const plist = el('div', { class: 'chips' });
  for (const p of [...BUILTIN_PRESETS, ...userPresets()]) plist.append(button(p.name, () => applyPreset(p), 'chip'));
  return section('Presets', plist, el('div', { class: 'row-end' }, button('Save current as preset…', savePresetDialog), button('Manage…', () => emit('dialog', 'presets'))));
}
function drawThumb(cv, type) {
  if (!A.img) return;
  try {
    const s = clone(A.S); s.filter = { type, strength: 100 };
    const { data, w, h } = stageImage({ size: 84, settings: s });
    const g = cv.getContext('2d');
    const id = g.createImageData(w, h); id.data.set(data);
    const t = document.createElement('canvas'); t.width = w; t.height = h; t.getContext('2d').putImageData(id, 0, 0);
    const k = Math.max(84 / w, 84 / h);
    g.drawImage(t, (84 - w * k) / 2, (84 - h * k) / 2, w * k, h * k);
  } catch (e) { console.warn(e); }
}
export function userPresets() { try { return JSON.parse(localStorage.getItem('ps.presets')) || []; } catch { return []; } }
export function saveUserPresets(l) { localStorage.setItem('ps.presets', JSON.stringify(l)); }
export function applyPreset(p) {
  const s = A.S, d = defaultSettings();
  if (p.reset) for (const g of ['light', 'color', 'effects', 'detail', 'hsl', 'grade', 'filter']) s[g] = clone(d[g]);
  for (const [g, vals] of Object.entries(p.groups || {})) {
    if (g === 'masks') { s.masks = []; for (const m of vals) { const slot = freeSlot(); if (slot < 0) break; const nm = clone(m); nm.id = uid(); nm.slot = slot; s.masks.push(nm); uploadMaskBits(nm); } continue; }
    if (typeof vals !== 'object' || Array.isArray(vals)) { s[g] = clone(vals); continue; }
    s[g] = deepAssign(clone(d[g]), vals, p.additive ? null : null);
  }
  commit(); requestRender(); emit('settings');
  toast('Applied preset: ' + p.name);
  if (s.masks.some((m) => m.comps.some((c) => c.type === 'subject'))) redetectSubjects();
}
function deepAssign(base, vals) { for (const [k, v] of Object.entries(vals)) { if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object') deepAssign(base[k], v); else base[k] = clone(v); } return base; }
async function savePresetDialog() {
  const r = await ask('Save preset', [{ label: 'Name', value: 'My preset' }, { label: 'Include', options: ['Light, color, effects, detail, mixer, grading, curves, filter', 'Everything except crop and masks', 'Everything including masks'] }], 'Save');
  if (!r) return;
  const groups = r[1].startsWith('Light') ? ['light', 'color', 'effects', 'detail', 'hsl', 'grade', 'curves', 'filter'] : ['light', 'color', 'effects', 'detail', 'hsl', 'grade', 'curves', 'levels', 'filter', 'astro', 'lens', 'auto'];
  if (r[1].includes('masks')) groups.push('masks');
  const p = { name: r[0] || 'Preset', groups: {} };
  for (const g of groups) p.groups[g] = clone(A.S[g]);
  if (p.groups.masks) p.groups.masks = p.groups.masks.filter((m) => !m.comps.some((c) => c.type === 'subject') || true);
  const l = userPresets(); l.push(p); saveUserPresets(l);
  toast('Preset saved'); emit('settings');
}

// ---- Light / Color / Effects / Detail / Lens
function tabLight() { return el('div', {}, ...sliders('light.exposure', 'light.brilliance', 'light.highlights', 'light.shadows', 'light.contrast', 'light.brightness', 'light.whites', 'light.blacks', 'light.blackPoint')); }
function tabEffects() { return el('div', {}, ...sliders('effects.clarity', 'effects.definition', 'effects.texture', 'effects.dehaze', 'effects.vignette', 'effects.vigMid', 'effects.grain', 'effects.grainSize')); }
function tabDetail() { return el('div', {}, ...sliders('detail.sharpness', 'detail.noise', 'detail.colorNoise'), hint('Tip: double-tap the photo to view at 100% when judging sharpness and noise.')); }
function tabLens() { return el('div', {}, ...sliders('lens.caR', 'lens.caB', 'lens.defringe', 'lens.distortion', 'lens.vigCorr'), hint('Chromatic aberration shows as colored fringes near the frame edges. Move the sliders while zoomed in on a corner.')); }

function tabColor() { return el('div', {}, section('', ...sliders('color.temp', 'color.tint', 'color.vibrance', 'color.saturation')), secMixer(), secGrading()); }
export function secMixer() {
  const s = A.S;
  A.mixBand ??= 5;
  const body = el('div');
  const chips = el('div', { class: 'bands' });
  HSL_BANDS.forEach(([name, col], i) => chips.append(el('button', { class: 'band' + (i === A.mixBand ? ' on' : ''), style: { background: col }, title: name, onclick: () => { A.mixBand = i; emit('refresh'); } })));
  const b = A.mixBand;
  const mk = (key, label, track) => sliderRow({ label: `${label}`, min: -100, max: 100, step: 1, def: 0 }, () => s.hsl[key][b], (v, f) => { s.hsl[key][b] = v; changed(f); }, { track });
  body.append(el('div', { class: 'bandname' }, HSL_BANDS[b][0]), mk('h', 'Hue'), mk('s', 'Saturation'), mk('l', 'Luminance'));
  return section('Color Mixer', chips, body, el('div', { class: 'row-end' }, button('Reset mixer', () => { s.hsl = defaultSettings().hsl; commit(); requestRender(); emit('refresh'); })));
}
export function secGrading() {
  const s = A.S;
  A.gradeZone ??= 'mid';
  const z = A.gradeZone;
  const g = s.grade[z];
  const hueTrack = 'linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)';
  return (section('Color Grading',
    segmented([['sh', 'Shadows'], ['mid', 'Midtones'], ['hi', 'Highlights']], () => A.gradeZone, (v) => { A.gradeZone = v; emit('refresh'); }),
    sliderRow({ label: 'Hue', min: 0, max: 360, step: 1, def: { sh: 220, mid: 35, hi: 45 }[z], fmt: (v) => Math.round(v) + '°' }, () => g.h, (v, f) => { g.h = v; changed(f); }, { cls: 'hue', track: hueTrack }),
    sliderRow({ label: 'Saturation', min: 0, max: 100, step: 1, def: 0 }, () => g.s, (v, f) => { g.s = v; changed(f); }),
    sliderRow({ label: 'Luminance', min: -100, max: 100, step: 1, def: 0 }, () => g.l, (v, f) => { g.l = v; changed(f); }),
    slider('grade.blending'), slider('grade.balance')));
}

// ---- Curves & Levels
function tabCurves() {
  return el('div', {}, section('Curves', curvesEditor()), section('Levels', levelsEditor()));
}

export function curvesEditor() {
  A.curveCh ??= 'master';
  const wrap = el('div', { class: 'curves' });
  const seg = segmented([['master', 'RGB'], ['r', 'Red'], ['g', 'Green'], ['b', 'Blue']], () => A.curveCh, (v) => { A.curveCh = v; draw(); });
  const cv = el('canvas', { class: 'curvecv' });
  wrap.append(seg, cv, el('div', { class: 'row-end' }, el('span', { class: 'small muted' }, 'Tap to add a point · drag off to remove'), button('Reset', () => { A.S.curves[A.curveCh] = [[0, 0], [1, 1]]; changed(true); draw(); })));
  let hist = null;
  const loadHist = () => { try { const { data } = stageImage({ stage: 3, size: 200, float: false }); hist = histogram(data, false); } catch { hist = null; } draw(); };
  setTimeout(loadHist, 50);
  const colors = { master: '#ddd', r: '#ff5a5a', g: '#5ad65a', b: '#5a8cff' };
  function size() { const w = cv.clientWidth || 300; cv.width = w * devicePixelRatio; cv.height = w * devicePixelRatio; cv.style.height = w + 'px'; return w; }
  function draw() {
    const W = size(), k = devicePixelRatio, g = cv.getContext('2d');
    g.setTransform(k, 0, 0, k, 0, 0);
    g.fillStyle = '#16171a'; g.fillRect(0, 0, W, W);
    if (hist) {
      const H = A.curveCh === 'master' ? hist.L : hist[A.curveCh.toUpperCase()];
      let mx = 0; for (let i = 1; i < 255; i++) mx = Math.max(mx, H[i]);
      g.fillStyle = 'rgba(255,255,255,0.10)'; g.beginPath(); g.moveTo(0, W);
      for (let i = 0; i < 256; i++) g.lineTo(i / 255 * W, W - Math.min(1, H[i] / (mx || 1)) * W * 0.9);
      g.lineTo(W, W); g.fill();
    }
    g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 1;
    for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(i * W / 4, 0); g.lineTo(i * W / 4, W); g.moveTo(0, i * W / 4); g.lineTo(W, i * W / 4); g.stroke(); }
    g.strokeStyle = 'rgba(255,255,255,0.15)'; g.beginPath(); g.moveTo(0, W); g.lineTo(W, 0); g.stroke();
    const pts = A.S.curves[A.curveCh];
    const fn = monotoneCurve(pts);
    g.strokeStyle = colors[A.curveCh]; g.lineWidth = 2; g.beginPath();
    for (let i = 0; i <= 200; i++) { const x = i / 200; const y = fn(x); i ? g.lineTo(x * W, W - y * W) : g.moveTo(x * W, W - y * W); }
    g.stroke();
    for (const [x, y] of pts) { g.fillStyle = '#fff'; g.beginPath(); g.arc(x * W, W - y * W, 6, 0, 7); g.fill(); g.strokeStyle = '#000'; g.lineWidth = 1; g.stroke(); }
  }
  let drag = -1, lastTap = 0;
  const pos = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height]; };
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    const [x, y] = pos(e); const pts = A.S.curves[A.curveCh];
    const W = cv.clientWidth;
    let best = -1, bd = 22 / W;
    pts.forEach(([px, py], i) => { const d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = i; } });
    const now = Date.now();
    if (best >= 0 && now - lastTap < 350 && best > 0 && best < pts.length - 1) { pts.splice(best, 1); changed(true); draw(); drag = -1; return; }
    lastTap = now;
    if (best < 0) { const fn = monotoneCurve(pts); pts.push([x, fn(x)]); pts.sort((a, b) => a[0] - b[0]); best = pts.findIndex((p) => p[0] === x); }
    drag = best; draw();
  });
  cv.addEventListener('pointermove', (e) => {
    if (drag < 0) return;
    const pts = A.S.curves[A.curveCh];
    let [x, y] = pos(e);
    const out = y < -0.15 || y > 1.15 || x < -0.15 || x > 1.15;
    y = Math.min(1, Math.max(0, y));
    const lo = drag > 0 ? pts[drag - 1][0] + 0.01 : 0, hi = drag < pts.length - 1 ? pts[drag + 1][0] - 0.01 : 1;
    if (drag === 0) x = Math.min(x, hi); else if (drag === pts.length - 1) x = Math.max(x, lo);
    pts[drag] = [Math.min(hi, Math.max(lo, x)), y];
    pts[drag].remove = out && drag > 0 && drag < pts.length - 1;
    changed(false); draw();
  });
  const up = () => {
    if (drag < 0) return;
    const pts = A.S.curves[A.curveCh];
    if (pts[drag]?.remove) pts.splice(drag, 1);
    A.S.curves[A.curveCh] = pts.map((p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]);
    drag = -1; changed(true); draw();
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  new ResizeObserver(() => draw()).observe(cv);
  return wrap;
}

export function levelsEditor() {
  A.lvCh ??= 'm';
  A.lvLog ??= false;
  const wrap = el('div', { class: 'levels' });
  const cv = el('canvas', { class: 'lvcv' });
  const ocv = el('canvas', { class: 'lvout' });
  let hist = null;
  const L = () => A.S.levels[A.lvCh];
  const loadHist = () => {
    try {
      const { data } = stageImage({ stage: 2, size: 256, float: true });
      hist = histogram(data, true);
    } catch { hist = null; }
    draw();
  };
  const inputs = {};
  const num = (key, label, step) => {
    const i = el('input', { type: 'number', step, class: 'num' });
    i.onchange = () => { L()[key] = +i.value; changed(true); draw(); };
    inputs[key] = i;
    return el('label', { class: 'numf' }, el('span', {}, label), i);
  };
  const seg = segmented([['m', 'RGB'], ['r', 'Red'], ['g', 'Green'], ['b', 'Blue']], () => A.lvCh, (v) => { A.lvCh = v; draw(); });
  wrap.append(seg, cv, ocv,
    el('div', { class: 'numrow' }, num('lo', 'Black', 0.001), num('gamma', 'Midtone γ', 0.01), num('hi', 'White', 0.001)),
    el('div', { class: 'numrow' }, num('olo', 'Out black', 0.001), num('ohi', 'Out white', 0.001)),
    el('div', { class: 'row-end' },
      toggle('Log', () => A.lvLog, (v) => { A.lvLog = v; draw(); }),
      button('Auto', () => autoLevelsChannel()),
      button('Reset', () => { Object.assign(L(), { lo: 0, hi: 1, gamma: 1, olo: 0, ohi: 1 }); changed(true); draw(); })));
  function autoLevelsChannel() {
    if (!hist) return;
    const H = A.lvCh === 'm' ? hist.L : hist[A.lvCh.toUpperCase()];
    let tot = 0; for (const v of H) tot += v;
    let acc = 0, lo = 0, hi = 255, med = 128;
    for (let i = 0; i < 256; i++) { acc += H[i]; if (acc < tot * 0.001) lo = i; if (acc < tot * 0.5) med = i; if (acc < tot * 0.999) hi = i; }
    const l = L(); l.lo = lo / 255; l.hi = Math.max(l.lo + 0.02, (hi + 1) / 255);
    const mn = Math.max(0.001, (med / 255 - l.lo) / (l.hi - l.lo));
    l.gamma = Math.round(Math.min(10, Math.max(0.1, Math.log(mn) / Math.log(0.4))) * 100) / 100;
    changed(true); draw();
  }
  function size(c, h) { const w = c.clientWidth || 300; c.width = w * devicePixelRatio; c.height = h * devicePixelRatio; c.style.height = h + 'px'; return w; }
  const colors = { m: '#ddd', r: '#ff6b6b', g: '#6bdc6b', b: '#6b9bff' };
  function draw() {
    const l = L();
    for (const [k, i] of Object.entries(inputs)) if (document.activeElement !== i) i.value = (+l[k]).toFixed(k === 'gamma' ? 2 : 3);
    const W = size(cv, 120), k = devicePixelRatio, g = cv.getContext('2d');
    g.setTransform(k, 0, 0, k, 0, 0);
    g.fillStyle = '#16171a'; g.fillRect(0, 0, W, 120);
    if (hist) {
      const H = A.lvCh === 'm' ? hist.L : hist[A.lvCh.toUpperCase()];
      const f = (v) => A.lvLog ? Math.log1p(v) : v;
      let mx = 0; for (let i = 0; i < 256; i++) mx = Math.max(mx, f(H[i]));
      g.fillStyle = colors[A.lvCh]; g.globalAlpha = 0.55; g.beginPath(); g.moveTo(0, 100);
      for (let i = 0; i < 256; i++) g.lineTo(i / 255 * W, 100 - f(H[i]) / (mx || 1) * 96);
      g.lineTo(W, 100); g.fill(); g.globalAlpha = 1;
    }
    const xLo = l.lo * W, xHi = l.hi * W, xMid = (l.lo + (l.hi - l.lo) * Math.pow(0.5, l.gamma)) * W;
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, xLo, 100); g.fillRect(xHi, 0, W - xHi, 100);
    tri(g, xLo, 104, '#000'); tri(g, xMid, 104, '#888'); tri(g, xHi, 104, '#fff');
    const W2 = size(ocv, 26), g2 = ocv.getContext('2d');
    g2.setTransform(k, 0, 0, k, 0, 0);
    const grad = g2.createLinearGradient(0, 0, W2, 0); grad.addColorStop(0, '#000'); grad.addColorStop(1, '#fff');
    g2.fillStyle = grad; g2.fillRect(0, 0, W2, 8);
    g2.clearRect(0, 9, W2, 20); tri(g2, l.olo * W2, 10, '#000'); tri(g2, l.ohi * W2, 10, '#fff');
  }
  function tri(g, x, y, col) { g.fillStyle = col; g.strokeStyle = '#aaa'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x - 7, y + 14); g.lineTo(x + 7, y + 14); g.closePath(); g.fill(); g.stroke(); }
  let drag = null;
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    const r = cv.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width; const l = L();
    const mid = l.lo + (l.hi - l.lo) * Math.pow(0.5, l.gamma);
    const c = [['lo', l.lo], ['mid', mid], ['hi', l.hi]].sort((a, b) => Math.abs(a[1] - x) - Math.abs(b[1] - x));
    drag = c[0][0];
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const r = cv.getBoundingClientRect(); let x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); const l = L();
    if (drag === 'lo') l.lo = Math.min(x, l.hi - 0.002);
    else if (drag === 'hi') l.hi = Math.max(x, l.lo + 0.002);
    else { const t = Math.min(0.995, Math.max(0.005, (x - l.lo) / (l.hi - l.lo))); l.gamma = Math.min(10, Math.max(0.1, Math.log(t) / Math.log(0.5))); }
    l.lo = round(l.lo, 4); l.hi = round(l.hi, 4); l.gamma = round(l.gamma, 3);
    changed(false); draw();
  });
  const up = () => { if (drag) { drag = null; changed(true); } };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  let odrag = null;
  ocv.addEventListener('pointerdown', (e) => { ocv.setPointerCapture(e.pointerId); const r = ocv.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width; odrag = Math.abs(x - L().olo) < Math.abs(x - L().ohi) ? 'olo' : 'ohi'; });
  ocv.addEventListener('pointermove', (e) => { if (!odrag) return; const r = ocv.getBoundingClientRect(); L()[odrag] = round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), 3); changed(false); draw(); });
  ocv.addEventListener('pointerup', () => { if (odrag) { odrag = null; changed(true); } });
  new ResizeObserver(() => draw()).observe(cv);
  setTimeout(loadHist, 60);
  wrap.reloadHist = loadHist;
  A._lvReload = () => { if (document.body.contains(wrap)) loadHist(); };
  return wrap;
}
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

// ---- Astro
export function doGradient() {
  busy('Modelling the background…');
  setTimeout(() => {
    try {
      const s = A.S;
      const saved = s.astro.grad.on; s.astro.grad.on = false;
      const { data, w, h } = stageImage({ stage: 4, source: true, size: 256, float: true, noMasks: true });
      s.astro.grad.on = saved;
      const r = fitGradient(data, w, h, s.astro.grad.degree);
      Object.assign(s.astro.grad, { on: true, coef: r.coef.map((v) => +v.toPrecision(6)), ped: r.ped.map((v) => +v.toPrecision(6)) });
      commit(); requestRender(); emit('settings');
      toast(`Gradient removed (background measured in ${r.used} of ${r.total} areas).`);
    } catch (e) { toast('Gradient removal failed: ' + e.message); }
    busy(false);
  }, 30);
}
export function doNeutral() {
  const s = A.S;
  const saved = s.astro.neutral.on; s.astro.neutral.on = false;
  const { data, w, h } = stageImage({ stage: 5, source: true, size: 256, float: true, noMasks: true });
  s.astro.neutral.on = saved;
  s.astro.neutral.off = neutralizeBackground(data, w, h).map((v) => +v.toPrecision(6));
  s.astro.neutral.on = true;
  commit(); requestRender(); emit('settings');
  toast('Background neutralized.');
}
export function doAutoStretch() {
  const s = A.S;
  if (s.astro.stretch.mode === 'none') s.astro.stretch.mode = 'arcsinh';
  const { data } = stageImage({ stage: 1, size: 384, float: true, noMasks: true });
  autoStretch(data, s, { target: (A.stretchTarget ?? 20) / 100, linked: A.stretchLinked ?? true });
  commit(); requestRender(); emit('settings');
  toast('Auto-stretch applied. Fine-tune with the sliders and Levels.');
}
function tabAstro() {
  return el('div', {}, secAstroSource(), section('1 · Clean up', slider('astro.hot')), secAstroGradient(), secAstroNeutral(), secAstroStretch(),
    section('5 · Levels (per channel, like GIMP)', levelsEditor()),
    section('6 · Color & stars', slider('astro.scnr'), slider('astro.star'), hint('For star-only or background-only edits, use Masks › Stars only / Background only.')));
}
export function secAstroSource() {
  const s = A.S;
  const enc = segmented([['linear', 'Linear (stacked data)'], ['srgb', 'sRGB (normal photo)']], () => encoding(), (v) => { s.encoding = v; commit(); requestRender(); });
  return section('Source data', enc, hint('Stacked astro images are usually Linear (very dark until stretched).'));
}
export function secAstroGradient() {
  const s = A.S;
  const modelBtn = el('button', { class: 'btn' }, 'Show model (hold)');
  const show = (v) => { A.stageView = v ? 6 : 0; const p = s.astro.grad.ped; A.gradView = 0.35 / Math.max(1e-5, (p[0] + p[1] + p[2]) / 3 || 0.02); requestRender(); };
  modelBtn.addEventListener('pointerdown', () => show(true));
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) modelBtn.addEventListener(ev, () => show(false));
  return section('2 · Gradient removal',
      segmented([[1, 'Linear'], [2, 'Quadratic'], [3, 'Cubic']], () => s.astro.grad.degree, (v) => { s.astro.grad.degree = v; if (s.astro.grad.on) doGradient(); }),
      el('div', { class: 'row' }, button('Remove gradient', doGradient, 'primary'), modelBtn),
      s.astro.grad.coef ? toggle('Gradient removal on', () => s.astro.grad.on, (v) => { s.astro.grad.on = v; changed(true); }) : null,
      s.astro.grad.coef ? slider('astro.grad.strength') : null);
}
export function secAstroNeutral() {
  const s = A.S;
  return section('3 · Background neutralization',
      el('div', { class: 'row' }, button('Neutralize', doNeutral, 'primary')),
      s.astro.neutral.on || s.astro.neutral.off.some((v) => v) ? toggle('Neutralization on', () => s.astro.neutral.on, (v) => { s.astro.neutral.on = v; changed(true); }) : null,
      s.astro.neutral.on ? slider('astro.neutral.strength') : null);
}
export function secAstroStretch() {
  const s = A.S, st = s.astro.stretch;
  A.stretchTarget ??= 20; A.stretchLinked ??= true;
  const stretchParams = el('div');
  if (st.mode === 'arcsinh') stretchParams.append(slider('astro.stretch.beta'), slider('astro.stretch.black'));
  if (st.mode === 'ghs') stretchParams.append(slider('astro.stretch.D'), slider('astro.stretch.b'), slider('astro.stretch.SP'), slider('astro.stretch.gBlack'));
  if (st.mode === 'arcsinh' || st.mode === 'ghs') stretchParams.append(toggle('Preserve star colors', () => st.preserve, (v) => { st.preserve = v; changed(true); }));
  return section('4 · Stretch',
      segmented([['none', 'None'], ['levels', 'Levels'], ['arcsinh', 'Arcsinh'], ['ghs', 'Hyperbolic']], () => st.mode, (v) => { st.mode = v; commit(); requestRender(); emit('refresh'); }),
      el('div', { class: 'row' }, button('Auto-stretch', doAutoStretch, 'primary'), toggle('Linked', () => A.stretchLinked, (v) => { A.stretchLinked = v; })),
      sliderRow({ label: 'Auto-stretch background', min: 5, max: 40, step: 1, def: 20, fmt: (v) => v + '%' }, () => A.stretchTarget, (v, f) => { A.stretchTarget = v; if (f && st.mode !== 'none') doAutoStretch(); }),
      stretchParams);
}

// ---- Masks
export const uid = () => Math.random().toString(36).slice(2, 9);
const MASK_TYPES = [
  ['subject', 'Subject (AI)', 'Finds the main subject'], ['brush', 'Brush', 'Paint the area'], ['linear', 'Linear gradient', 'Skies, foregrounds'],
  ['radial', 'Radial gradient', 'Faces, spotlights'], ['color', 'Color range', 'Select a color'], ['luminance', 'Luminance range', 'Select by brightness'],
  ['stars', 'Stars only', 'Astro: stars'], ['background', 'Background only', 'Astro: everything but stars'], ['all', 'Whole image', 'Start from everything'],
];
const MASK_COLORS = ['#ff4d6d', '#4dabff', '#ffd23f', '#5ce1a0', '#c77dff', '#ff9f43', '#00d2d3', '#f368e0'];

export function newComp(type) {
  const W = A.engine.W, H = A.engine.H;
  if (type === 'linear') return { type, mode: 'add', x0: 0.5, y0: 0.08, x1: 0.5, y1: 0.55, fresh: true };
  if (type === 'radial') return { type, mode: 'add', cx: 0.5, cy: 0.45, rx: W * 0.22, ry: H * 0.28, angle: 0, feather: 50, invert: false, fresh: true };
  if (type === 'luminance') return { type, mode: 'add', lo: 60, hi: 100, feather: 12 };
  if (type === 'color') return { type, mode: 'add', r: 0.3, g: 0.5, b: 0.85, tol: 30 };
  if (type === 'subject') return { type, mode: 'add' };
  return { type: 'all', mode: 'add' };
}
export async function createMask(type) {
  if (!A.img) return;
  const slot = freeSlot();
  if (slot < 0) { toast('Up to 8 masks are supported.'); return; }
  const n = A.S.masks.length + 1;
  const label = MASK_TYPES.find((t) => t[0] === type)?.[1] || 'Mask';
  const m = { id: uid(), name: `Mask ${n} · ${label}`, on: true, invert: false, star: 0, showOverlay: false, slot, comps: [], adj: defaultMaskAdj(), color: MASK_COLORS[slot] };
  if (type === 'stars') { m.comps = [newComp('all')]; m.star = 1; }
  else if (type === 'background') { m.comps = [newComp('all')]; m.star = 2; }
  else if (type !== 'brush') m.comps = [newComp(type)];
  A.S.masks.push(m);
  uploadMaskBits(m);
  A.selMask = m.id; A.selComp = 0;
  A.tool = type === 'brush' ? 'brush' : type === 'color' ? 'pickColor' : type === 'linear' ? 'linear' : type === 'radial' ? 'radial' : null;
  if (A.tab !== 'masks') emit('tab', 'masks');
  commit(); requestRender(); emit('refresh'); emit('mask-created', m);
  if (type === 'subject') await runSubject(m);
  if (type === 'color') toast('Tap the color you want to select.');
  if (type === 'brush') toast('Paint with one finger. Use two fingers to move and zoom.');
  if (type === 'linear') toast('Drag across the photo to place the gradient.');
  if (type === 'radial') toast('Drag on the photo to draw the ellipse, or move its handles.');
}
export async function runSubject(m) {
  try {
    busy('Finding the subject (on-device AI)…');
    await new Promise((r) => setTimeout(r, 30));
    const e = A.engine;
    const res = await detectSubject(A.img.proxy, encoding() === 'linear', e.MRw, e.MRh);
    const b = maskBits(m.id);
    A.pendingBits.push({ id: m.id, layer: 'subject', rect: { x: 0, y: 0, w: e.MRw, h: e.MRh }, before: b.subject.slice(), after: res.slice() });
    b.subject = res;
    uploadMaskBits(m);
    commit(); requestRender();
    busy(false);
    toast('Subject selected. Use the brush to refine.');
  } catch (err) { busy(false); console.error(err); toast('Subject detection failed: ' + err.message, 6000); }
}
async function redetectSubjects() { for (const m of A.S.masks) if (m.comps.some((c) => c.type === 'subject')) await runSubject(m); }

export function newMaskDialog() {
  const grid = el('div', { class: 'typegrid' });
  const d = modal('New mask', grid);
  for (const [t, name, desc] of MASK_TYPES) grid.append(el('button', { class: 'typebtn', onclick: () => { d.close(); createMask(t); } }, el('b', {}, name), el('span', {}, desc)));
}
function addCompMenu(mode) {
  const m = getMask(A.selMask); if (!m) return;
  if (m.comps.length >= 6) { toast('Up to 6 parts per mask.'); return; }
  const grid = el('div', { class: 'typegrid' });
  const d = modal(mode === 'add' ? 'Add to mask' : mode === 'subtract' ? 'Subtract from mask' : 'Intersect mask with', grid);
  for (const [t, name] of MASK_TYPES.filter(([t]) => !['brush', 'stars', 'background'].includes(t))) {
    grid.append(el('button', { class: 'typebtn', onclick: async () => {
      d.close();
      const c = newComp(t); c.mode = m.comps.length ? mode : 'add';
      m.comps.push(c); A.selComp = m.comps.length - 1;
      A.tool = t === 'linear' ? 'linear' : t === 'radial' ? 'radial' : t === 'color' ? 'pickColor' : null;
      commit(); requestRender(); emit('refresh');
      if (t === 'subject') await runSubject(m);
      if (t === 'color') toast('Tap the color you want to select.');
    } }, el('b', {}, name)));
  }
}
const MASK_PRESETS = {
  'Soften skin': { texture: -45, clarity: -20, sharpness: -10 },
  'Brighten subject': { exposure: 0.35, shadows: 20, clarity: 5 },
  'Darken sky': { exposure: -0.5, highlights: -25, saturation: 10, dehaze: 10 },
  'Pop': { contrast: 15, clarity: 20, saturation: 12, texture: 10 },
  'Warm': { temp: 25 }, 'Cool': { temp: -25 },
  'Reveal nebula (astro)': { exposure: 0.4, contrast: 15, saturation: 25, clarity: 15 },
  'Calm stars (astro)': { exposure: -0.3, saturation: -20, sharpness: -30 },
};
function tabMasks() {
  const wrap = el('div');
  wrap.append(secMaskList());
  const m = getMask(A.selMask);
  if (!m) { wrap.append(hint(A.S.masks.length ? 'Select a mask to edit it.' : 'Masks apply adjustments to part of the photo: the sky, a face, the subject, or only the stars.')); return wrap; }
  wrap.append(secMaskParts(m), secMaskBrush(m), secMaskOptions(m), secMaskAdjust(m));
  return wrap;
}
export function secMaskList() {
  const s = A.S;
  const wrap = el('div');
  const list = el('div', { class: 'masklist' });
  for (const m of s.masks) {
    const row = el('div', { class: 'maskrow' + (m.id === A.selMask ? ' on' : ''), onclick: () => { A.selMask = m.id; A.selComp = 0; A.tool = null; emit('refresh'); requestRender(); } },
      el('span', { class: 'dot', style: { background: m.color || '#f45' } }), el('span', { class: 'mname' }, m.name),
      el('button', { class: 'iconbtn', title: 'Show/hide', onclick: (e) => { e.stopPropagation(); m.on = !m.on; commit(); requestRender(); emit('refresh'); } }, icon(m.on ? 'eye' : 'eyeoff', 18)),
      el('button', { class: 'iconbtn', title: 'Delete', onclick: (e) => { e.stopPropagation(); deleteMask(m.id); } }, icon('trash', 18)));
    list.append(row);
  }
  wrap.append(section('Masks', list, el('div', { class: 'row' }, button('+ New mask', newMaskDialog, 'primary wide'))));
  return wrap;
}
export function secMaskParts(m) {
  const comps = el('div', { class: 'complist' });
  m.comps.forEach((c, i) => {
    const name = MASK_TYPES.find((t) => t[0] === c.type)?.[1] || c.type;
    comps.append(el('div', { class: 'comprow' + (i === A.selComp ? ' on' : ''), onclick: () => { A.selComp = i; A.tool = c.type === 'linear' ? 'linear' : c.type === 'radial' ? 'radial' : null; emit('refresh'); requestRender(); } },
      el('span', { class: 'cname' }, name),
      i > 0 ? el('button', { class: 'chip small', onclick: (e) => { e.stopPropagation(); c.mode = { add: 'subtract', subtract: 'intersect', intersect: 'add' }[c.mode]; changed(true); emit('refresh'); } }, { add: '+ Add', subtract: '− Subtract', intersect: '∩ Intersect' }[c.mode]) : el('span', { class: 'chip small ghost' }, 'Base'),
      el('button', { class: 'chip small' + (c.invert ? ' on' : ''), onclick: (e) => { e.stopPropagation(); c.invert = !c.invert; changed(true); emit('refresh'); } }, 'Invert'),
      el('button', { class: 'iconbtn', onclick: (e) => { e.stopPropagation(); m.comps.splice(i, 1); A.selComp = 0; changed(true); emit('refresh'); } }, icon('trash', 16))));
  });
  const c = m.comps[A.selComp];
  const params = el('div');
  if (c?.type === 'radial') params.append(
    sliderRow({ label: 'Feather', min: 0, max: 100, def: 50 }, () => c.feather, (v, f) => { c.feather = v; changed(f); }),
    sliderRow({ label: 'Angle', min: -90, max: 90, def: 0, fmt: (v) => Math.round(v) + '°' }, () => (c.angle || 0) * 180 / Math.PI, (v, f) => { c.angle = v * Math.PI / 180; changed(f); }));
  if (c?.type === 'luminance') params.append(
    sliderRow({ label: 'From (dark)', min: 0, max: 100, def: 60 }, () => c.lo, (v, f) => { c.lo = Math.min(v, c.hi); changed(f); }, { track: 'linear-gradient(90deg,#000,#fff)' }),
    sliderRow({ label: 'To (bright)', min: 0, max: 100, def: 100 }, () => c.hi, (v, f) => { c.hi = Math.max(v, c.lo); changed(f); }, { track: 'linear-gradient(90deg,#000,#fff)' }),
    sliderRow({ label: 'Smoothness', min: 0, max: 50, def: 12 }, () => c.feather, (v, f) => { c.feather = v; changed(f); }));
  if (c?.type === 'color') params.append(
    el('div', { class: 'row' }, el('span', { class: 'swatch', style: { background: `rgb(${c.r * 255},${c.g * 255},${c.b * 255})` } }), button('Pick color', () => { A.tool = 'pickColor'; toast('Tap the color you want to select.'); }, '')),
    sliderRow({ label: 'Range', min: 1, max: 100, def: 30 }, () => c.tol, (v, f) => { c.tol = v; changed(f); }));
  if (c?.type === 'subject') params.append(button('Detect subject again', () => runSubject(m)));
  if (c?.type === 'linear' || c?.type === 'radial') params.append(hint(c.type === 'linear' ? 'Drag across the photo to redraw. Drag the handles to adjust.' : 'Drag on an empty area to redraw. Move the center or edge handles.'));
  return section('Mask parts', comps, el('div', { class: 'row' }, button('+ Add', () => addCompMenu('add')), button('− Subtract', () => addCompMenu('subtract')), button('∩ Intersect', () => addCompMenu('intersect'))), params);
}
export function secMaskBrush(m) {
  const b = A.brush;
  return (section('Brush (refine)',
    segmented([['off', 'Off'], ['paint', 'Paint'], ['erase', 'Erase']], () => A.tool === 'brush' ? b.mode : 'off', (v) => { if (v === 'off') A.tool = null; else { A.tool = 'brush'; b.mode = v; } emit('refresh'); requestRender(); }),
    A.tool === 'brush' ? el('div', {},
      sliderRow({ label: 'Size', min: 4, max: 400, def: 60 }, () => b.size, (v) => { b.size = v; emit('overlay'); }),
      sliderRow({ label: 'Feather', min: 0, max: 100, def: 60 }, () => b.feather, (v) => { b.feather = v; }),
      sliderRow({ label: 'Flow', min: 5, max: 100, def: 60 }, () => b.flow, (v) => { b.flow = v; })) : null,
    el('div', { class: 'row' }, button('Clear brush', () => clearBrush(m)))));
}
export function secMaskOptions(m) {
  return (section('Options',
    toggle('Show overlay', () => m.showOverlay, (v) => { m.showOverlay = v; requestRender(); }),
    toggle('Invert mask', () => m.invert, (v) => { m.invert = v; changed(true); }),
    el('div', { class: 'sub' }, 'Stars'),
    segmented([[0, 'All'], [1, 'Stars only'], [2, 'No stars']], () => m.star || 0, (v) => { m.star = v; changed(true); }),
    el('div', { class: 'row' }, button('Rename', async () => { const r = await ask('Rename mask', [{ label: 'Name', value: m.name }]); if (r) { m.name = r[0]; commit(); emit('refresh'); } }),
      button('Duplicate', () => duplicateMask(m)), button('Delete', () => deleteMask(m.id)))));
}
export function secMaskAdjust(m, withSliders = true) {
  const adj = el('div');
  if (withSliders) for (const [k, label, min = -100, max = 100, step = 1] of MASK_ADJ)
    adj.append(sliderRow({ label, min, max, step, def: 0, fmt: k === 'exposure' ? (v) => (v > 0 ? '+' : '') + v.toFixed(2) + ' EV' : undefined }, () => m.adj[k] || 0, (v, f) => { m.adj[k] = v; changed(f); }));
  const pre = el('select', {}, el('option', { value: '' }, 'Mask preset…'), ...Object.keys(MASK_PRESETS).map((k) => el('option', { value: k }, k)));
  pre.onchange = () => { if (!pre.value) return; m.adj = { ...defaultMaskAdj(), ...MASK_PRESETS[pre.value] }; changed(true); emit('refresh'); };
  return section('Adjustments', pre, adj, el('div', { class: 'row-end' }, button('Reset adjustments', () => { m.adj = defaultMaskAdj(); changed(true); emit('refresh'); })));
}
export function deleteMask(id) {
  A.S.masks = A.S.masks.filter((m) => m.id !== id);
  if (A.selMask === id) { A.selMask = null; A.tool = null; }
  commit(); requestRender(); emit('refresh');
}
function duplicateMask(m) {
  const slot = freeSlot(); if (slot < 0) { toast('Up to 8 masks are supported.'); return; }
  const n = clone(m); n.id = uid(); n.slot = slot; n.name = m.name + ' copy'; n.color = MASK_COLORS[slot];
  if (A.bits[m.id]) A.bits[n.id] = { add: A.bits[m.id].add.slice(), sub: A.bits[m.id].sub.slice(), subject: A.bits[m.id].subject.slice() };
  A.S.masks.push(n); uploadMaskBits(n); A.selMask = n.id; commit(); requestRender(); emit('refresh');
}
function clearBrush(m) {
  const b = A.bits[m.id]; if (!b) return;
  const e = A.engine;
  for (const k of ['add', 'sub']) { A.pendingBits.push({ id: m.id, layer: k, rect: { x: 0, y: 0, w: e.MRw, h: e.MRh }, before: b[k].slice(), after: new Uint8Array(b[k].length) }); b[k].fill(0); }
  uploadMaskBits(m); commit(); requestRender();
}

// ---- Heal
export function tabHeal() {
  const h = A.heal, s = A.S;
  const sel = s.heal[A.selSpot];
  return el('div', {},
    section('', segmented([['heal', 'Heal'], ['clone', 'Clone']], () => h.mode, (v) => { h.mode = v; if (sel) { sel.mode = v; syncHeal([sel]); } }),
      sliderRow({ label: 'Size', min: 4, max: 300, def: 40 }, () => sel ? sel.r : h.size, (v, f) => {
        if (sel) { const old = { ...sel }; sel.r = Math.max(1, v); if (f) syncHeal([old, sel]); else emit('overlay'); } else h.size = v;
      }),
      sliderRow({ label: 'Feather', min: 0, max: 100, def: 50 }, () => sel ? sel.feather : h.feather, (v, f) => { if (sel) { const old = { ...sel }; sel.feather = v; if (f) syncHeal([old, sel]); } else h.feather = v; }),
      hint('Tap a dust spot, blemish or satellite to remove it. Drag the solid circle to move it, the dashed circle to pick another source.')),
    section(`Spots: ${s.heal.length}`, el('div', { class: 'row' },
      button('Delete selected', () => { if (sel) { const old = s.heal.splice(A.selSpot, 1); A.selSpot = null; syncHeal(old); emit('refresh'); } }),
      button('Clear all', () => { const old = s.heal.slice(); s.heal = []; A.selSpot = null; syncHeal(old); emit('refresh'); }))));
}
export function syncHeal(changedSpots) {
  A.healer.sync(A.S.heal, changedSpots.map((s) => ({ ...s })));
  A.maskKeys = {};
  commit(); requestRender();
}

// ---- Crop
const ASPECTS = [['free', 'Free'], ['orig', 'Original'], ['1:1', 'Square'], ['4:5', '4:5'], ['5:4', '5:4'], ['3:2', '3:2'], ['2:3', '2:3'], ['16:9', '16:9'], ['9:16', '9:16'], ['4:3', '4:3'], ['3:4', '3:4']];
export function aspectValue(a) {
  if (a === 'free') return null;
  const G = geometry();
  if (a === 'orig') return G.frameW / G.frameH;
  const [x, y] = a.split(':').map(Number); return x / y;
}
export function applyAspect(a) {
  const g = A.S.geometry; g.aspect = a;
  let r = aspectValue(a);
  if (r === null) { commit(); requestRender(); return; }
  const G = geometry();
  const cr = g.crop;
  const cx = cr.x + cr.w / 2, cy = cr.y + cr.h / 2;
  // crop.w*frameW / (crop.h*frameH) = r
  let w = 1, h = (G.frameW / G.frameH) / r;
  if (h > 1) { w = 1 / h; h = 1; }
  const sc = Math.min(1, Math.max(cr.w / w, cr.h / h));
  w *= sc; h *= sc;
  g.crop = { x: Math.min(1 - w, Math.max(0, cx - w / 2)), y: Math.min(1 - h, Math.max(0, cy - h / 2)), w, h };
  commit(); requestRender();
}
function tabCrop() {
  return el('div', {}, secAspect(), secRotate(), section('Straighten & perspective', slider('geometry.angle'), slider('geometry.vPersp'), slider('geometry.hPersp')),
    el('div', { class: 'row-end' }, button('Reset crop', resetCrop), button('Done', () => emit('tab', 'light'), 'primary')),
    hint('Drag the corners or edges; drag inside the box to move it.'));
}
export function resetCrop() { A.S.geometry = { ...defaultSettings().geometry }; commit(); requestRender(); emit('refresh'); }
export function secAspect() {
  const g = A.S.geometry;
  const chips = el('div', { class: 'chips' });
  for (const [k, l] of ASPECTS) chips.append(el('button', { class: 'chip' + (g.aspect === k ? ' on' : ''), onclick: () => { applyAspect(k); emit('refresh'); } }, l));
  return section('Aspect ratio', chips, el('div', { class: 'row-end' }, button('Reset crop', resetCrop)));
}
export function secRotate() {
  const g = A.S.geometry;
  const rot = (d) => { g.rot90 = (g.rot90 + d + 4) % 4; g.crop = { x: 0, y: 0, w: 1, h: 1 }; if (g.aspect !== 'free') applyAspect(g.aspect); commit(); requestRender(); };
  return section('Rotate & flip', el('div', { class: 'row' },
      el('button', { class: 'btn', onclick: () => rot(-1) }, icon('rotl', 18), ' 90°'), el('button', { class: 'btn', onclick: () => rot(1) }, icon('rotr', 18), ' 90°'),
      el('button', { class: 'btn', onclick: () => { g.flipH = !g.flipH; commit(); requestRender(); } }, icon('fliph', 18), ' Flip'),
      el('button', { class: 'btn', onclick: () => { g.flipV = !g.flipV; commit(); requestRender(); } }, icon('flipv', 18), ' Flip')));
}

// ---- Science
export function tabScience() {
  const s = A.S, sc = s.science;
  const read = el('div', { class: 'readout', id: 'inspect-out' }, A.inspectText || 'Tap the photo to read pixel values.');
  const cm = el('select', {}, ...['none', 'viridis', 'inferno', 'magma', 'plasma', 'turbo', 'cividis', 'hot', 'grayscale'].map((k) => el('option', { value: k }, k === 'none' ? 'Off (true color)' : k)));
  cm.value = sc.cmap || 'none';
  cm.onchange = () => { sc.cmap = cm.value; commit(); requestRender(); };
  const scale = sc.scale;
  return el('div', {},
    section('Pixel inspector', segmented([['off', 'Off'], ['inspect', 'On']], () => A.tool === 'inspect' ? 'inspect' : 'off', (v) => { A.tool = v === 'inspect' ? 'inspect' : null; emit('refresh'); }), A.tool === 'inspect' ? read : null),
    section('Channel view (display only)', segmented([[0, 'RGB'], [1, 'R'], [2, 'G'], [3, 'B'], [4, 'Lum']], () => A.channel, (v) => { A.channel = +v; requestRender(); })),
    section('False color (exported)', cm, hint('Maps brightness to a perceptual color scale. Useful for intensity maps and faint structure.')),
    section('Scale bar & measure',
      el('div', { class: 'row' }, button('Calibrate…', () => { A.tool = 'calibrate'; toast('Drag along an object of known length.'); emit('refresh'); }), button(A.tool === 'measure' ? 'Stop measuring' : 'Measure', () => { A.tool = A.tool === 'measure' ? null : 'measure'; A.measure = null; emit('refresh'); requestRender(); })),
      scale ? el('div', { class: 'small' }, `Calibrated: ${(scale.pxPerUnit).toFixed(3)} px per ${scale.unit}`) : hint('Calibrate once with something of known size (a ruler, a scale bar in the image).'),
      scale ? toggle('Show scale bar', () => scale.show, (v) => { scale.show = v; commit(); requestRender(); }) : null,
      scale ? toggle('Burn scale bar into export', () => scale.burn, (v) => { scale.burn = v; commit(); }) : null,
      scale ? segmented([['bl', '↙'], ['br', '↘'], ['tl', '↖'], ['tr', '↗']], () => scale.pos || 'br', (v) => { scale.pos = v; commit(); requestRender(); }) : null,
      A.measureText ? el('div', { class: 'readout' }, A.measureText) : null),
    section('Grid (display only)', segmented([['none', 'None'], ['thirds', 'Thirds'], ['grid', 'Grid']], () => A.grid, (v) => { A.grid = v; emit('overlay'); })),
    section('Integrity summary', integrityList()),
    el('div', { class: 'row' }, button('Save edit report', () => emit('dialog', 'report'))));
}
export function integrityList() {
  const s = A.S, out = [];
  if (s.heal.length) out.push(`Heal/Clone: ${s.heal.length} spot(s) replace pixels`);
  const ms = s.masks.filter((m) => m.on);
  if (ms.length) out.push(`Local adjustments: ${ms.length} mask(s)` + (ms.some((m) => m.comps.some((c) => c.type === 'subject')) ? ' (incl. AI subject)' : ''));
  if (s.astro.star) out.push('Star reduction (morphological)');
  if (s.astro.grad.on) out.push('Gradient (background) subtraction');
  if (s.astro.neutral.on) out.push('Background neutralization');
  if (s.astro.hot) out.push('Hot pixel replacement');
  if (s.detail.noise || s.detail.colorNoise) out.push('Noise reduction');
  if (s.detail.sharpness) out.push('Sharpening');
  if (s.effects.clarity || s.effects.definition || s.effects.texture || s.effects.dehaze) out.push('Local contrast (clarity/definition/texture/dehaze)');
  if (s.effects.grain) out.push('Added grain');
  const g = s.geometry;
  if (g.angle || g.vPersp || g.hPersp || s.lens.distortion) out.push('Geometric resampling (straighten/perspective/distortion)');
  if (!out.length) return el('div', { class: 'ok small' }, '✓ Only global tone/color adjustments (or none).');
  return el('ul', { class: 'small integ' }, ...out.map((t) => el('li', {}, t)));
}
void buildUniforms; void viewMetrics; void replaceSettings;

// ---------------------------------------------------------------- per-group reset
const RESET_TEXT = {
  favorites: 'your Favorites sliders', auto: 'Auto, filter and preset look', light: 'all Light sliders', color: 'Color sliders, Color mixer and Color grading',
  effects: 'all Effects sliders', curves: 'Curves and Levels', astro: 'all Astro tools (gradient, neutralize, stretch, hot pixels, SCNR, star reduction)',
  masks: 'ALL masks', heal: 'ALL heal/clone spots', crop: 'crop, rotation and perspective', detail: 'sharpening and noise reduction', lens: 'all lens corrections',
  markup: 'ALL markup (text, shapes, signatures)', layers: 'ALL image overlays', science: 'false color and scale calibration', particles: 'the particle analysis of this image',
};
export function resetLabel(tab) { return RESET_TEXT[tab] ? 'Reset ' + (TABS.find((t) => t[0] === tab)?.[2] || tab) : null; }
export async function resetGroup(tab) {
  if (!A.img || !RESET_TEXT[tab]) return;
  const destructive = ['masks', 'heal', 'markup', 'layers', 'particles'].includes(tab);
  if (destructive && !await confirmBox('Reset ' + (TABS.find((t) => t[0] === tab)?.[2] || tab), `Remove ${RESET_TEXT[tab]}? You can undo.`, 'Reset')) return;
  const d = defaultSettings(), ns = clone(A.S);
  switch (tab) {
    case 'favorites': for (const id of favorites()) if (SLIDERS[id]) setPath(ns, id, SLIDERS[id].def); break;
    case 'auto': ns.auto = d.auto; ns.filter = d.filter; break;
    case 'color': ns.color = d.color; ns.hsl = d.hsl; ns.grade = d.grade; break;
    case 'curves': ns.curves = d.curves; ns.levels = d.levels; break;
    case 'crop': ns.geometry = d.geometry; break;
    case 'science': ns.science = d.science; A.channel = 0; break;
    case 'particles': ns.particles = null; break;
    default: ns[tab] = d[tab];
  }
  if (tab === 'masks') { A.selMask = null; A.tool = null; }
  if (tab === 'heal') A.selSpot = null;
  if (tab === 'markup') A.selMark = null;
  if (tab === 'layers') A.selLayer = null;
  replaceSettings(ns, true);
  if (tab === 'particles') emit('particles-reset');
  emit('refresh');
  toast((TABS.find((t) => t[0] === tab)?.[2] || tab) + ' reset' + (destructive ? '' : ' — Undo brings it back'));
}
