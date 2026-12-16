// Phone layout: an iPhone-Photos-style bottom bar.
// Level 1: tool groups. Tap one -> it pins to the left and its tools fill the bar (round dials show values).
// Tap a slider tool -> it pins too and an iPhone-style ruler appears on the right.
// Bigger tools (curves, levels, masks parts...) open in a compact sheet that floats over the photo,
// so the photo keeps its size; the sheet can be collapsed to see the whole image.
import { A, on, emit, requestRender, changed, commit, getMask, encoding } from './core.js';
import { el, icon, hint, toast } from './ui.js';
import { SLIDERS, MASK_ADJ, getPath, setPath } from './settings.js';
import * as P from './panels.js';
import * as MK from './markup.js';
import * as LY from './layers.js';
import * as PT from './particles.js';
import { rsection, resetScope, scopeDef } from './scopes.js';

export const DOCK_TABS = [
  ['favorites', 'star', 'Favorites'], ['auto', 'auto', 'Auto'], ['light', 'light', 'Light'], ['color', 'color', 'Color'],
  ['effects', 'effects', 'Effects'], ['curves', 'curves', 'Curves'], ['astro', 'astro', 'Astro'], ['masks', 'masks', 'Masks'],
  ['heal', 'heal', 'Heal'], ['crop', 'crop', 'Crop'], ['detail', 'detail', 'Detail'], ['lens', 'lens', 'Lens'],
  ['markup', 'markup', 'Markup'], ['layers', 'layers', 'Layers'], ['science', 'science', 'Science'], ['particles', 'particles', 'Particles'],
];
const dk = { tab: null, sub: null, item: null, collapsed: false };
let bar, sheet, bubble, bubbleT = 0;
const scrollMemo = {};

export function initDock() {
  bar = document.getElementById('dockbar');
  sheet = document.getElementById('sheet');
  bubble = document.getElementById('valbubble');
  on('layer-select', (L) => { if (dk.tab === 'layers') { dk.sub = L.id; dk.item = null; render(); } });
  on('layer-added', (L) => { if (isPhone()) { dk.tab = 'layers'; dk.sub = L.id; dk.item = null; syncTab(); render(); } });
  on('mask-created', (m) => { if (isPhone()) { dk.tab = 'masks'; dk.sub = m.id; dk.item = null; syncTab(); render(); } });
  on('layer-deselect', () => { if (dk.tab === 'layers') { dk.sub = null; dk.item = null; render(); } });
}
export function isPhone() { return document.body.classList.contains('phone'); }
export function dockState() { return dk; }
export function openDockTab(tab, sub = null) {
  if (!DOCK_TABS.some((t) => t[0] === tab)) return;
  dk.tab = tab; dk.sub = sub; dk.item = null; syncTab(); render();
}
export function resetDock() { dk.tab = null; dk.sub = null; dk.item = null; syncTab(); render(); }

const short = (l) => l.replace(/\s*\(.*\)/, '').replace('Green noise removal', 'SCNR').replace('Hot pixel removal', 'Hot pixels').replace('Noise Reduction', 'Noise').replace('Color Noise Reduction', 'Color noise');

// ---------------------------------------------------------------- item model
function sliderItem(path, extra = {}) {
  const d = { ...SLIDERS[path], ...extra };
  return { id: path, kind: 'slider', label: short(d.label), def: d, get: () => getPath(A.S, path), set: (v, f) => { setPath(A.S, path, v); changed(f); } };
}
function custom(id, label, min, max, step, def, get, set, fmt) {
  return { id, kind: 'slider', label, def: { label, min, max, step, def, fmt }, get, set };
}
const sheetItem = (id, label, ic, build) => ({ id, kind: 'sheet', label, ic, build });
const action = (id, label, ic, run, onFn) => ({ id, kind: 'action', label, ic, run, on: onFn });

function itemsFor(tab) {
  const s = A.S;
  switch (tab) {
    case 'favorites': return P.favorites().map((id) => P.ACTIONS[id] ? action(id, P.ACTIONS[id].label.replace(/ \(.*\)/, ''), 'star', P.ACTIONS[id].run) : SLIDERS[id] ? sliderItem(id) : null).filter(Boolean);
    case 'auto': return [action('auto', s.auto.on ? 'Auto on' : 'Auto', 'auto', () => { P.toggleAuto(); render(); }, () => s.auto.on),
      ...(s.auto.on ? [sliderItem('auto.strength', { label: 'Strength' })] : []),
      sheetItem('filters', 'Filters', 'filter', () => P.secFilters()), sheetItem('presets', 'Presets', 'preset', () => P.secPresets())];
    case 'light': return ['exposure', 'brilliance', 'highlights', 'shadows', 'contrast', 'brightness', 'whites', 'blacks', 'blackPoint'].map((k) => sliderItem('light.' + k));
    case 'color': return [...['temp', 'tint', 'vibrance', 'saturation'].map((k) => sliderItem('color.' + k)),
      sheetItem('mixer', 'Mixer', 'mixer', () => P.secMixer()), sheetItem('grading', 'Grading', 'grade', () => P.secGrading())];
    case 'effects': return ['clarity', 'definition', 'texture', 'dehaze', 'vignette', 'vigMid', 'grain', 'grainSize'].map((k) => sliderItem('effects.' + k));
    case 'curves': return [sheetItem('curves', 'Curves', 'curves', () => rsection('Curves', 'curves.curves', undefined, P.curvesEditor())), sheetItem('levels', 'Levels', 'levels', () => rsection('Levels', 'levels', undefined, P.levelsEditor()))];
    case 'astro': return [sheetItem('source', 'Data', 'source', () => P.secAstroSource()), sliderItem('astro.hot'),
      sheetItem('gradient', 'Gradient', 'gradient', () => P.secAstroGradient()), sheetItem('neutral', 'Neutralize', 'neutral', () => P.secAstroNeutral()),
      sheetItem('stretch', 'Stretch', 'astro', () => P.secAstroStretch()), sheetItem('alevels', 'Levels', 'levels', () => rsection('Levels', 'levels', undefined, P.levelsEditor())),
      sliderItem('astro.scnr'), sliderItem('astro.star')];
    case 'masks': {
      if (!dk.sub) return [...s.masks.map((m) => ({ id: 'm:' + m.id, kind: 'sub', sub: m.id, label: m.name.replace(/^Mask \d+ · /, ''), color: m.color, off: !m.on })),
        action('newmask', 'New mask', 'plus', () => P.newMaskDialog())];
      const m = getMask(dk.sub); if (!m) return [];
      return [sheetItem('parts', 'Parts', 'masks', () => P.secMaskParts(m)), sheetItem('brush', 'Brush', 'brush', () => P.secMaskBrush(m)),
        sheetItem('moptions', 'Options', 'options', () => P.secMaskOptions(m)), sheetItem('mpreset', 'Presets', 'preset', () => P.secMaskAdjust(m, false)),
        ...MASK_ADJ.map(([k, label, min = -100, max = 100, step = 1]) => custom('ma:' + k, label.replace('Noise reduction', 'Noise'), min, max, step, 0, () => m.adj[k] || 0, (v, f) => { m.adj[k] = v; changed(f); },
          k === 'exposure' ? (v) => (v > 0 ? '+' : '') + v.toFixed(2) + ' EV' : undefined))];
    }
    case 'heal': {
      const sel = s.heal[A.selSpot], h = A.heal;
      return [action('hmode', h.mode === 'heal' ? 'Heal' : 'Clone', h.mode === 'heal' ? 'heal' : 'clone', () => { h.mode = h.mode === 'heal' ? 'clone' : 'heal'; if (sel) { sel.mode = h.mode; P.syncHeal([sel]); } render(); toast(h.mode === 'heal' ? 'Heal: blends color and brightness' : 'Clone: copies exactly'); }),
        custom('hsize', 'Size', 4, 300, 1, 40, () => sel ? sel.r : h.size, (v, f) => { if (sel) { const old = { ...sel }; sel.r = Math.max(1, v); if (f) P.syncHeal([old, sel]); else emit('overlay'); } else h.size = v; }),
        custom('hfeather', 'Feather', 0, 100, 1, 50, () => sel ? sel.feather : h.feather, (v, f) => { if (sel) { const old = { ...sel }; sel.feather = v; if (f) P.syncHeal([old, sel]); } else h.feather = v; }),
        action('hdel', 'Delete spot', 'trash', () => { if (sel) { const old = s.heal.splice(A.selSpot, 1); A.selSpot = null; P.syncHeal(old); render(); } else toast('Tap a spot first to select it.'); })];
    }
    case 'crop': return [sheetItem('aspect', 'Aspect', 'crop', () => P.secAspect()), sheetItem('rotate', 'Rotate', 'rotr', () => P.secRotate()),
      sliderItem('geometry.angle'), sliderItem('geometry.vPersp', { label: 'Vertical' }), sliderItem('geometry.hPersp', { label: 'Horizontal' })];
    case 'detail': return ['sharpness', 'noise', 'colorNoise'].map((k) => sliderItem('detail.' + k));
    case 'lens': return ['caR', 'caB', 'defringe', 'distortion', 'vigCorr'].map((k) => sliderItem('lens.' + k, { label: { caR: 'Red fringe', caB: 'Blue fringe', defringe: 'Defringe', distortion: 'Distortion', vigCorr: 'Vignette fix' }[k] }));
    case 'markup': {
      const t = MK.mk();
      return [...MK.TOOLS.map(([id, label, ic]) => ({ id: 'tool:' + id, kind: 'mode', label: label.replace('Speech bubble', 'Bubble').replace('Rectangle', 'Box').replace('Highlighter', 'Marker'), ic, on: () => t.tool === id, run: () => { t.tool = id; if (id !== 'select') A.selMark = null; render(); requestRender(); } })),
        sheetItem('mstyle', 'Style', 'style', () => MK.secMarkupStyle()), sheetItem('sign', 'Signature', 'sign', () => MK.secSignature()),
        action('mdel', 'Delete', 'trash', () => { if (A.selMark) MK.deleteSelected(); else toast('Select an item first (Select tool).'); })];
    }
    case 'layers': {
      if (!dk.sub) return [...[...s.layers].reverse().map((L) => ({ id: 'l:' + L.id, kind: 'sub', sub: L.id, label: L.name, thumb: A.layerImg[L.id]?.preview })),
        action('addlayer', 'Add image', 'plus', () => LY.addLayerDialog())];
      const L = s.layers.find((x) => x.id === dk.sub); if (!L) return [];
      return [sheetItem('lshape', 'Shape', 'shape', () => LY.secLayerShape(L)), sheetItem('larrange', 'Arrange', 'arrange', () => LY.secLayerArrange(L)),
        custom('lop', 'Opacity', 0, 100, 1, 100, () => L.opacity, (v, f) => { L.opacity = v; requestRender(); if (f) commit(); }, (v) => Math.round(v) + '%'),
        custom('lrot', 'Rotate', -180, 180, 0.5, 0, () => (L.rot || 0) * 180 / Math.PI, (v, f) => { L.rot = v * Math.PI / 180; requestRender(); if (f) commit(); }, (v) => v.toFixed(1) + '°'),
        ...LY.LAYER_ADJ.map(([k, label, min = -100, max = 100, step = 1]) => custom('la:' + k, label, min, max, step, 0, () => L.adj[k] || 0, (v, f) => { L.adj[k] = v; requestRender(); if (f) commit(); },
          k === 'exposure' ? (v) => (v > 0 ? '+' : '') + v.toFixed(2) + ' EV' : undefined))];
    }
    case 'science': return [sheetItem('sci', 'Tools', 'science', () => P.tabScience())];
    case 'particles': PT.activate(); return [
      sheetItem('ppre', 'Presets', 'preset', () => PT.secPresets()), sheetItem('pscale', 'Scale', 'ruler', () => PT.secScale()), sheetItem('pprep', 'Prepare', 'prep', () => PT.secPrepare()),
      sheetItem('pthr', 'Threshold', 'threshold', () => PT.secThreshold()), sheetItem('pclean', 'Clean up', 'cleanup', () => PT.secClean()),
      sheetItem('pshape', 'Shape', 'shape', () => PT.secShape()), sheetItem('pfix', 'Correct', 'cut', () => PT.secCorrect()),
      action('pres', 'Results', 'table', () => PT.resultsDialog()), action('pdata', 'Dataset', 'dataset', () => PT.datasetDialog()),
      sheetItem('pfft', 'FFT', 'fft', () => PT.secFFT()), sheetItem('pprof', 'Profile', 'profile', () => PT.secProfile()),
      sheetItem('pview', 'View', 'eye', () => PT.secView())];
  }
  return [];
}

// every group gets a Reset button at the end (not inside a single mask or layer)
function withReset(items) {
  if (dk.sub && dk.tab === 'masks') return [...items, action('subreset', 'Reset', 'reset', () => resetScope('mask', dk.sub))];
  if (dk.sub && dk.tab === 'layers') return [...items, action('subreset', 'Reset', 'reset', () => resetScope('layer', dk.sub))];
  if (dk.sub || !scopeDef(dk.tab)) return items;
  return [...items, action('greset', 'Reset', 'reset', () => resetScope(dk.tab))];
}

// ---------------------------------------------------------------- render
function syncTab() {
  const prev = A.tab;
  A.tab = dk.tab || 'none';
  if (dk.tab === 'masks') { A.selMask = dk.sub || null; const m = getMask(dk.sub); const c = m?.comps[A.selComp];
    if (A.tool !== 'brush' && A.tool !== 'pickColor') A.tool = c?.type === 'linear' ? 'linear' : c?.type === 'radial' ? 'radial' : null; }
  else if (dk.tab === 'layers') A.selLayer = dk.sub || null;
  else if (dk.tab !== 'science' || !['inspect', 'measure', 'calibrate'].includes(A.tool)) A.tool = null;
  if (prev !== A.tab && [prev, A.tab].some((t) => t === 'crop' || t === 'particles')) A.view.scale = null;
  requestRender();
}
export function render() {
  if (!bar) return;
  const sc = bar.querySelector('.dscroll');
  if (sc) scrollMemo[dk.tab + '|' + dk.sub] = sc.scrollLeft;
  bar.innerHTML = '';
  if (!A.img) { bar.append(el('div', { class: 'dempty' }, 'Open a photo to start editing')); hideSheet(); return; }
  if (dk.sub && dk.tab === 'masks' && !getMask(dk.sub)) { dk.sub = null; dk.item = null; }
  if (dk.sub && dk.tab === 'layers' && !A.S.layers.some((L) => L.id === dk.sub)) { dk.sub = null; dk.item = null; }
  const items = dk.tab ? withReset(itemsFor(dk.tab)) : null;
  const item = dk.item && items ? items.find((i) => i.id === dk.item) : null;
  if (dk.item && !item) dk.item = null;
  const pins = el('div', { class: 'dpins' });
  if (dk.tab) {
    const t = DOCK_TABS.find((x) => x[0] === dk.tab);
    pins.append(el('button', { class: 'dpin', onclick: () => { dk.tab = null; dk.sub = null; dk.item = null; syncTab(); render(); } }, icon(t[1], 22), el('span', {}, t[2])));
  }
  if (dk.sub) {
    const it = (dk.tab === 'masks' ? A.S.masks.map((m) => ({ sub: m.id, label: m.name.replace(/^Mask \d+ · /, ''), color: m.color })) : A.S.layers.map((L) => ({ sub: L.id, label: L.name, thumb: A.layerImg[L.id]?.preview }))).find((x) => x.sub === dk.sub);
    if (it) pins.append(el('button', { class: 'dpin', onclick: () => { dk.sub = null; dk.item = null; if (dk.tab === 'masks') A.tool = null; syncTab(); render(); } }, subFace(it), el('span', {}, it.label)));
  }
  if (item) pins.append(el('button', { class: 'dpin on', onclick: () => { dk.item = null; dk.collapsed = false; render(); } }, face(item), el('span', {}, item.label)));
  if (pins.children.length) bar.append(pins, el('div', { class: 'dsep' }));
  if (item && item.kind === 'slider') {
    bar.append(ruler(item));
  } else {
    const scroll = el('div', { class: 'dscroll' });
    const list = dk.tab ? items : DOCK_TABS.map(([id, ic, label]) => ({ id, kind: 'tab', ic, label }));
    for (const it of list) scroll.append(button(it));
    if (dk.tab && !list.length) scroll.append(el('div', { class: 'dempty' }, 'Nothing here yet'));
    bar.append(scroll);
    requestAnimationFrame(() => { scroll.scrollLeft = scrollMemo[dk.tab + '|' + dk.sub] || 0; });
  }
  if (item && item.kind === 'sheet') showSheet(item); else hideSheet();
}
function subFace(it) {
  if (it.thumb) return el('img', { class: 'dthumb', src: it.thumb.toDataURL('image/jpeg', 0.5), alt: '' });
  return el('span', { class: 'ddot', style: { background: it.color || '#888' } });
}
function face(it) {
  if (it.kind === 'slider') return dial(it);
  if (it.kind === 'sub') return subFace(it);
  return el('span', { class: 'dic' }, icon(it.ic || 'options', 22));
}
function button(it) {
  const b = el('button', { class: 'ditem' + (it.on && it.on() ? ' on' : '') + (it.off ? ' off' : '') }, face(it), el('span', {}, it.label));
  b.onclick = () => {
    if (it.kind === 'tab') { dk.tab = it.id; dk.sub = null; dk.item = null; syncTab(); render(); return; }
    if (it.kind === 'sub') { dk.sub = it.sub; dk.item = null; if (dk.tab === 'masks') A.selComp = 0; syncTab(); render(); return; }
    if (it.kind === 'action' || it.kind === 'mode') { it.run(); render(); return; }
    dk.item = it.id; dk.collapsed = false; render();
  };
  return b;
}
function fmtShort(it, v) {
  const d = it.def;
  if (d.step < 1 && Math.abs(d.max - d.min) <= 12) return (v > 0 && d.min < 0 ? '+' : '') + (+v).toFixed(Math.abs(v) < 10 ? 1 : 0);
  if (d.step < 1) return (+v).toFixed(v < 1 ? 2 : 1);
  return String(Math.round(v));
}
function dial(it) {
  const v = +it.get(), d = it.def;
  const R = 15, C = 2 * Math.PI * R;
  let frac = 0, dir = 1;
  if (v > d.def) frac = (v - d.def) / Math.max(1e-9, d.max - d.def);
  else if (v < d.def) { frac = (d.def - v) / Math.max(1e-9, d.def - d.min); dir = -1; }
  const changedV = Math.abs(v - d.def) > 1e-9;
  const svg = `<svg viewBox="0 0 36 36" width="34" height="34"><circle cx="18" cy="18" r="${R}" fill="none" stroke="${changedV ? '#5c5f66' : '#4a4d54'}" stroke-width="2.2"/>`
    + (frac > 0 ? `<circle cx="18" cy="18" r="${R}" fill="none" stroke="#f5c542" stroke-width="2.6" stroke-dasharray="${frac * C} ${C}" transform="rotate(-90 18 18)${dir < 0 ? ' scale(-1 1) translate(-36 0)' : ''}"/>` : '')
    + `<text x="18" y="21.5" text-anchor="middle" font-size="${fmtShort(it, v).length > 4 ? 8.5 : 10}" fill="${changedV ? '#fff' : '#9aa0a8'}" font-family="system-ui,sans-serif">${fmtShort(it, v)}</text></svg>`;
  const s = el('span', { class: 'ddial', html: svg });
  s.refresh = () => { s.innerHTML = dial(it).innerHTML; };
  return s;
}

// ---------------------------------------------------------------- ruler
function ruler(it) {
  const d = it.def;
  const wrap = el('div', { class: 'druler' });
  const cv = el('canvas');
  const reset = el('button', { class: 'dreset', 'aria-label': 'Reset', title: 'Reset' }, icon('reset', 16));
  wrap.append(cv, reset);
  const range = d.max - d.min;
  const ppu = Math.max(0.25, 900 / range);
  const steps = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500];
  const tick = steps.find((u) => u * ppu >= 7) || 500;
  const draw = () => {
    const w = wrap.clientWidth, h = 52, k = devicePixelRatio || 1;
    if (cv.width !== Math.round(w * k)) { cv.width = Math.round(w * k); cv.height = h * k; cv.style.width = w + 'px'; cv.style.height = h + 'px'; }
    const g = cv.getContext('2d'); g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h);
    const v = +it.get(), cx = w / 2;
    const t0 = Math.ceil((v - cx / ppu) / tick) * tick, t1 = v + cx / ppu;
    for (let t = Math.max(d.min, t0); t <= Math.min(d.max, t1) + 1e-9; t += tick) {
      const x = cx + (t - v) * ppu;
      const idx = Math.round(t / tick), major = idx % 5 === 0;
      const isDef = Math.abs(t - d.def) < tick / 2;
      g.fillStyle = isDef ? '#ffffff' : major ? '#b9bcc3' : '#6a6e77';
      const th = isDef ? 22 : major ? 16 : 9;
      g.fillRect(Math.round(x) - 0.5, 26 - th / 2, isDef ? 2 : 1, th);
      if (isDef) { g.beginPath(); g.arc(x, 44, 2.5, 0, 7); g.fill(); }
    }
    // fade the edges
    const fade = g.createLinearGradient(0, 0, w, 0);
    fade.addColorStop(0, 'rgba(21,22,25,1)'); fade.addColorStop(0.12, 'rgba(21,22,25,0)'); fade.addColorStop(0.88, 'rgba(21,22,25,0)'); fade.addColorStop(1, 'rgba(21,22,25,1)');
    g.fillStyle = fade; g.fillRect(0, 0, w, h);
    g.fillStyle = '#f5c542'; g.fillRect(cx - 1, 6, 2, 40);
    g.beginPath(); g.moveTo(cx - 5, 2); g.lineTo(cx + 5, 2); g.lineTo(cx, 8); g.fill();
  };
  const update = (v, final) => {
    v = Math.min(d.max, Math.max(d.min, Math.round(v / d.step) * d.step));
    v = +v.toFixed(6);
    it.set(v, final);
    draw();
    const pin = bar.querySelector('.dpin.on .ddial'); pin?.refresh?.();
    showBubble(it, v);
  };
  let x0 = 0, v0 = 0, active = false, lastTap = 0, lastX = 0, lastT = 0, vel = 0, raf = 0;
  cv.addEventListener('pointerdown', (e) => {
    cancelAnimationFrame(raf);
    cv.setPointerCapture(e.pointerId); active = true; x0 = e.clientX; v0 = +it.get(); lastX = e.clientX; lastT = performance.now(); vel = 0;
    const now = Date.now(); if (now - lastTap < 300) { update(d.def, true); active = false; } lastTap = now;
  });
  cv.addEventListener('pointermove', (e) => {
    if (!active) return;
    let v = v0 - (e.clientX - x0) / ppu;
    if (Math.abs(v - d.def) * ppu < 4 && Math.abs(v0 - d.def) * ppu >= 4) v = d.def; // gentle snap to the default
    const t = performance.now(); vel = (e.clientX - lastX) / Math.max(1, t - lastT); lastX = e.clientX; lastT = t;
    update(v, false);
  });
  const end = () => {
    if (!active) return; active = false;
    if (Math.abs(vel) > 0.6) {               // a little momentum, like the iPhone
      let vx = vel;
      const step = () => { vx *= 0.9; const v = +it.get() - vx * 16 / ppu; update(v, false); if (Math.abs(vx) > 0.05 && v > d.min && v < d.max) raf = requestAnimationFrame(step); else update(+it.get(), true); };
      raf = requestAnimationFrame(step);
    } else update(+it.get(), true);
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  reset.onclick = () => update(d.def, true);
  new ResizeObserver(draw).observe(wrap);
  requestAnimationFrame(draw);
  return wrap;
}
function showBubble(it, v) {
  const f = it.def.fmt || ((x) => (it.def.min < 0 && x > 0 ? '+' : '') + (it.def.step < 1 ? (+x).toFixed(2) : Math.round(x)));
  bubble.textContent = `${it.label}  ${f(+v)}`;
  bubble.classList.add('show');
  clearTimeout(bubbleT); bubbleT = setTimeout(() => bubble.classList.remove('show'), 900);
}

// ---------------------------------------------------------------- sheet
function showSheet(it) {
  const st = sheet.querySelector('.sbody')?.scrollTop || 0;
  const sameItem = sheet.dataset.item === it.id;
  sheet.innerHTML = '';
  sheet.dataset.item = it.id;
  const head = el('div', { class: 'shead2' },
    el('span', { class: 'stitle' }, it.label),
    el('button', { class: 'iconbtn', 'aria-label': dk.collapsed ? 'Expand' : 'Collapse', onclick: () => { dk.collapsed = !dk.collapsed; render(); } }, icon(dk.collapsed ? 'up' : 'down', 18)),
    el('button', { class: 'iconbtn', 'aria-label': 'Close', onclick: () => { dk.item = null; render(); } }, icon('close', 18)));
  const body = el('div', { class: 'sbody' });
  try { body.append(it.build()); } catch (e) { console.error(e); body.append(hint('Error: ' + e.message)); }
  // the panel's own Reset goes into the sheet's title bar (saves a row, so Curves/Levels still fit)
  const first = body.firstElementChild?.matches?.('.sect') ? body.firstElementChild : body.firstElementChild?.firstElementChild;
  const tr = first?.matches?.('.sect') ? first.querySelector(':scope > .sect-tr') : null;
  if (tr) { const rb = tr.querySelector('.sreset'); if (rb) head.insertBefore(rb, head.children[1]); tr.remove(); }
  sheet.append(head, body);
  sheet.classList.add('show');
  sheet.classList.toggle('collapsed', dk.collapsed);
  if (sameItem) body.scrollTop = st;
}
function hideSheet() { sheet?.classList.remove('show'); if (sheet) { sheet.innerHTML = ''; sheet.dataset.item = ''; } }
void encoding; void toast;
