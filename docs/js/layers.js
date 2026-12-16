// Image overlays ("Layers"): put another photo on top, move/resize/rotate it, set opacity,
// crop it to a shape (rectangle, rounded, oval, circle, heart, star or hand-drawn) and edit it separately.
import { A, emit, commit, requestRender, screenToOut, viewMetrics, setLayerRegistrar } from './core.js';
import { el, section, button, sliderRow, segmented, toggle, hint, toast, busy } from './ui.js';
import { uid } from './panels.js';
import { openFile } from './loader.js';
import { halfTable } from './half.js';
import { rsection } from './scopes.js';
import { boost } from './params.js';

export const LAYER_ADJ = [['exposure', 'Exposure', -3, 3, 0.01], ['contrast', 'Contrast'], ['highlights', 'Highlights'], ['shadows', 'Shadows'],
  ['saturation', 'Saturation'], ['temp', 'Warmth'], ['tint', 'Tint']];
export const SHAPES = [['none', 'Full'], ['rect', 'Rectangle'], ['round', 'Rounded'], ['ellipse', 'Oval'], ['circle', 'Circle'], ['heart', 'Heart'], ['star', 'Star'], ['free', 'Hand-drawn']];
const MAX_EDGE = 4096, PREVIEW_EDGE = 1600;

// A.layerImg[id] = { full: canvas, preview: canvas, proc: {key, canvas} }
A.layerImg ??= {};
setLayerRegistrar((id, c) => registerLayerImage(id, c));
export function selLayer() { return A.S.layers.find((l) => l.id === A.selLayer); }

// ---------------------------------------------------------------- adding
export function addLayerDialog() {
  if (!A.img) { toast('Open a photo first.'); return; }
  const fi = el('input', { type: 'file', accept: 'image/*,.arw,.dng,.nef,.cr2,.cr3,.raf,.orf,.rw2,.tif,.tiff,.heic,.heif,.fits,.fit' });
  fi.onchange = () => { const f = fi.files[0]; if (f) addLayerFromFile(f); };
  fi.click();
}
export async function addLayerFromFile(file) {
  try {
    busy('Adding ' + file.name + '…');
    const canvas = await fileToCanvas(file);
    const id = uid();
    registerLayerImage(id, canvas);
    const m = viewMetrics();
    const ar = canvas.height / canvas.width;
    let w = 0.45; if (w * m.G.outW * ar > 0.8 * m.G.outH) w = 0.8 * m.G.outH / (m.G.outW * ar);
    const L = { id, name: file.name.replace(/\.[^.]+$/, ''), cx: 0.5, cy: 0.5, w, ar, rot: 0, opacity: 100, flipH: false,
      shape: 'none', inset: { l: 0, r: 0, t: 0, b: 0 }, path: null, border: 0, borderColor: '#ffffff', adj: Object.fromEntries(LAYER_ADJ.map(([k]) => [k, 0])) };
    A.S.layers.push(L);
    A.selLayer = id;
    A._layersDirty = true;
    commit(); requestRender(); emit('layer-added', L); emit('refresh');
    busy(false);
    toast('Image added. Drag to move, the corner dot to resize, the top dot to rotate.');
  } catch (e) { busy(false); console.error(e); toast('Could not add image: ' + e.message, 6000); }
}
async function fileToCanvas(file) {
  let src = null;
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { src = null; }
  if (src) {
    const k = Math.min(1, MAX_EDGE / Math.max(src.width, src.height), Math.sqrt(16e6 / (src.width * src.height)));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k));
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    src.close?.();
    return c;
  }
  // RAW, TIFF, FITS, HEIC in browsers without native support: use Photo Studio's decoders
  const img = await openFile(file, { maxDim: MAX_EDGE, maxPixels: 16e6 });
  const T = halfTable(), d = img.data, n = img.w * img.h;
  let scale = 1;
  if (img.encoding === 'linear') {
    const vals = []; for (let i = 0; i < n * 3; i += 3 * 97) vals.push(Math.max(T[d[i]], T[d[i + 1]], T[d[i + 2]]));
    vals.sort((a, b) => a - b); scale = img.kind === 'raw' ? 1.41 : 1 / Math.max(1e-4, vals[Math.floor(vals.length * 0.995)] || 1);
  }
  const lut = (v) => { v = Math.min(1, Math.max(0, v * scale)); return img.encoding === 'linear' ? (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) : v; };
  const c = document.createElement('canvas'); c.width = img.w; c.height = img.h;
  const g = c.getContext('2d'); const id = g.createImageData(img.w, img.h);
  for (let i = 0; i < n; i++) { id.data[i * 4] = lut(T[d[i * 3]]) * 255; id.data[i * 4 + 1] = lut(T[d[i * 3 + 1]]) * 255; id.data[i * 4 + 2] = lut(T[d[i * 3 + 2]]) * 255; id.data[i * 4 + 3] = 255; }
  g.putImageData(id, 0, 0);
  return c;
}
export function registerLayerImage(id, canvas) {
  const k = Math.min(1, PREVIEW_EDGE / Math.max(canvas.width, canvas.height));
  const p = document.createElement('canvas'); p.width = Math.max(1, Math.round(canvas.width * k)); p.height = Math.max(1, Math.round(canvas.height * k));
  p.getContext('2d').drawImage(canvas, 0, 0, p.width, p.height);
  A.layerImg[id] = { full: canvas, preview: p, proc: {} };
}
export async function layerBlob(id) {
  const li = A.layerImg[id]; if (!li) return null;
  li.blob ??= await new Promise((r) => li.full.toBlob(r, 'image/png'));
  return li.blob;
}
export async function layerFromBlob(id, blob) {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  registerLayerImage(id, c);
}

// ---------------------------------------------------------------- adjustments (CPU, cached)
function adjKey(a) { return JSON.stringify(a); }
function isNeutral(a) { return !a || Object.values(a).every((v) => !v); }
export function processed(L, full) {
  const li = A.layerImg[L.id]; if (!li) return null;
  const src = full ? li.full : li.preview;
  if (isNeutral(L.adj)) return src;
  const key = (full ? 'f' : 'p') + adjKey(L.adj);
  if (li.proc[full ? 'f' : 'p']?.key === key) return li.proc[full ? 'f' : 'p'].canvas;
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const g = c.getContext('2d'); g.drawImage(src, 0, 0);
  const id = g.getImageData(0, 0, c.width, c.height), d = id.data;
  const a = L.adj, ev = Math.pow(2, a.exposure || 0), ct = Math.pow(2, boost(a.contrast) * 1.1);
  const sh = boost(a.shadows), hi = boost(a.highlights), sat = Math.max(0, 1 + boost(a.saturation));
  const wr = Math.pow(2, boost(a.temp) * 0.5), wb = Math.pow(2, -boost(a.temp) * 0.5), tg = Math.pow(2, -boost(a.tint) * 0.35);
  const lin = (v) => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  const enc = (v) => { v = Math.max(0, v); return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; };
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    let y = enc(lin(i / 255) * ev);
    y = Math.min(1.2, y);
    if (sh) y += sh * 0.35 * (1 - Math.min(1, y / 0.6)) ** 2 * (sh > 0 ? 1 : y * 2);
    if (hi) y += hi * 0.3 * Math.max(0, (y - 0.4) / 0.6) ** 2;
    const x = Math.min(1, Math.max(0, y));
    y = x < 0.5 ? 0.5 * Math.pow(2 * x, ct) : 1 - 0.5 * Math.pow(2 - 2 * x, ct);
    lut[i] = Math.min(1, Math.max(0, y));
  }
  for (let i = 0; i < d.length; i += 4) {
    let r = lut[d[i]] * wr, gg = lut[d[i + 1]] * tg, b = lut[d[i + 2]] * wb;
    const l = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
    r = l + (r - l) * sat; gg = l + (gg - l) * sat; b = l + (b - l) * sat;
    d[i] = r * 255; d[i + 1] = gg * 255; d[i + 2] = b * 255;
  }
  g.putImageData(id, 0, 0);
  li.proc[full ? 'f' : 'p'] = { key, canvas: c };
  return c;
}

// ---------------------------------------------------------------- drawing
function shapePath(g, L, lw, lh) {
  const ins = L.inset || { l: 0, r: 0, t: 0, b: 0 };
  const x0 = -lw / 2 + ins.l * lw, x1 = lw / 2 - ins.r * lw, y0 = -lh / 2 + ins.t * lh, y1 = lh / 2 - ins.b * lh;
  const w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  g.beginPath();
  switch (L.shape) {
    case 'rect': g.rect(x0, y0, w, h); break;
    case 'round': { const r = Math.min(w, h) * 0.12; g.moveTo(x0 + r, y0); g.arcTo(x1, y0, x1, y1, r); g.arcTo(x1, y1, x0, y1, r); g.arcTo(x0, y1, x0, y0, r); g.arcTo(x0, y0, x1, y0, r); g.closePath(); break; }
    case 'ellipse': g.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2); break;
    case 'circle': g.arc(cx, cy, Math.min(w, h) / 2, 0, Math.PI * 2); break;
    case 'heart': {
      const s = Math.min(w, h);
      g.moveTo(cx, cy + s * 0.42);
      g.bezierCurveTo(cx - s * 0.62, cy + s * 0.02, cx - s * 0.48, cy - s * 0.5, cx, cy - s * 0.2);
      g.bezierCurveTo(cx + s * 0.48, cy - s * 0.5, cx + s * 0.62, cy + s * 0.02, cx, cy + s * 0.42);
      g.closePath(); break;
    }
    case 'star': {
      const R = Math.min(w, h) / 2, r = R * 0.45;
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r : R; const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr; i ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.closePath(); break;
    }
    case 'free':
      if (L.path && L.path.length > 2) { L.path.forEach(([u, v], i) => { const px = -lw / 2 + u * lw, py = -lh / 2 + v * lh; i ? g.lineTo(px, py) : g.moveTo(px, py); }); g.closePath(); }
      else g.rect(-lw / 2, -lh / 2, lw, lh);
      break;
    default: g.rect(-lw / 2, -lh / 2, lw, lh);
  }
}
// Draw layers into a context whose (0,0) is the photo's top-left, size W×H px.
export function drawLayers(g, layers, W, H, full = false) {
  for (const L of layers) {
    if (L.hidden) continue;
    const img = processed(L, full); if (!img) continue;
    const lw = L.w * W, lh = lw * L.ar;
    g.save();
    g.translate(L.cx * W, L.cy * H); g.rotate(L.rot || 0); if (L.flipH) g.scale(-1, 1);
    g.globalAlpha = (L.opacity ?? 100) / 100;
    shapePath(g, L, lw, lh);
    g.save(); g.clip();
    g.drawImage(img, -lw / 2, -lh / 2, lw, lh);
    g.restore();
    if (L.border) { shapePath(g, L, lw, lh); g.lineWidth = L.border / 1000 * Math.min(W, H); g.strokeStyle = L.borderColor || '#fff'; g.stroke(); }
    g.restore();
  }
}
function layerCorners(L, m) {
  const W = m.G.outW * m.scale, H = m.G.outH * m.scale;
  const lw = L.w * W, lh = lw * L.ar, c = Math.cos(L.rot || 0), s = Math.sin(L.rot || 0);
  const cx = m.offX + L.cx * W, cy = m.offY + L.cy * H;
  const P = (x, y) => [cx + c * x - s * y, cy + s * x + c * y];
  return { cx, cy, lw, lh, P, br: P(lw / 2, lh / 2), top: P(0, -lh / 2 - 34), corners: [P(-lw / 2, -lh / 2), P(lw / 2, -lh / 2), P(lw / 2, lh / 2), P(-lw / 2, lh / 2)] };
}
export function drawLayersOverlay(g, m) {
  const W = m.G.outW * m.scale, H = m.G.outH * m.scale;
  g.save(); g.translate(m.offX, m.offY);
  drawLayers(g, A.S.layers, W, H, false);
  g.restore();
  const L = A.tab === 'layers' ? selLayer() : null;
  if (!L) return;
  const q = layerCorners(L, m);
  g.save();
  g.setLineDash([5, 4]); g.strokeStyle = '#4da3ff'; g.lineWidth = 1.5;
  g.beginPath(); q.corners.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); g.stroke();
  g.setLineDash([]);
  const mid = q.P(0, -q.lh / 2);
  g.beginPath(); g.moveTo(mid[0], mid[1]); g.lineTo(q.top[0], q.top[1]); g.stroke();
  for (const [p, col] of [[q.br, '#4da3ff'], [q.top, '#ffcc00']]) { g.beginPath(); g.arc(p[0], p[1], 9, 0, 7); g.fillStyle = col; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
  if (A.layerDraft && A.layerDraft.length > 1) {
    g.strokeStyle = '#ffcc00'; g.lineWidth = 2; g.beginPath();
    A.layerDraft.forEach(([u, v], i) => { const p = q.P(-q.lw / 2 + u * q.lw, -q.lh / 2 + v * q.lh); i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); });
    g.stroke();
  }
  g.restore();
}

// ---------------------------------------------------------------- interaction
function toLocal(L, m, clientX, clientY) {
  const vp = document.getElementById('viewport').getBoundingClientRect();
  const q = layerCorners(L, m);
  const dx = clientX - vp.left - q.cx, dy = clientY - vp.top - q.cy;
  const c = Math.cos(-(L.rot || 0)), s = Math.sin(-(L.rot || 0));
  let x = c * dx - s * dy, y = s * dx + c * dy;
  if (L.flipH) x = -x;
  return [x / q.lw + 0.5, y / q.lh + 0.5, q];
}
export function layersDown(e) {
  const m = viewMetrics();
  const vp = document.getElementById('viewport').getBoundingClientRect();
  const px = e.clientX - vp.left, py = e.clientY - vp.top;
  const L0 = selLayer();
  if (L0 && A.layerDrawing) {
    A.layerDraft = [toLocal(L0, m, e.clientX, e.clientY).slice(0, 2)];
    return {
      move: (ev) => { const [u, v] = toLocal(L0, m, ev.clientX, ev.clientY); const p = A.layerDraft[A.layerDraft.length - 1]; if (Math.hypot(u - p[0], v - p[1]) > 0.004) A.layerDraft.push([Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, v))]); emit('overlay'); },
      up: () => {
        if (A.layerDraft.length > 6) { L0.shape = 'free'; L0.path = simplify(A.layerDraft); commit(); toast('Shape applied.'); }
        A.layerDraft = null; A.layerDrawing = false; requestRender(); emit('refresh');
      },
    };
  }
  if (L0) {
    const q = layerCorners(L0, m);
    if (Math.hypot(px - q.br[0], py - q.br[1]) < 26) {
      const d0 = Math.hypot(q.br[0] - q.cx, q.br[1] - q.cy), w0 = L0.w;
      return { move: (ev) => { const d = Math.hypot(ev.clientX - vp.left - q.cx, ev.clientY - vp.top - q.cy); L0.w = Math.max(0.02, w0 * d / d0); requestRender(); }, up: () => { commit(); emit('refresh'); } };
    }
    if (Math.hypot(px - q.top[0], py - q.top[1]) < 26) {
      return { move: (ev) => { let a = Math.atan2(ev.clientY - vp.top - q.cy, ev.clientX - vp.left - q.cx) + Math.PI / 2; const deg = a * 180 / Math.PI; const snap = Math.round(deg / 90) * 90; if (Math.abs(deg - snap) < 4) a = snap * Math.PI / 180; L0.rot = a; requestRender(); }, up: () => { commit(); emit('refresh'); } };
    }
  }
  // pick the topmost layer under the finger
  const hit = [...A.S.layers].reverse().find((L) => { if (L.hidden) return false; const [u, v] = toLocal(L, m, e.clientX, e.clientY); return u >= 0 && u <= 1 && v >= 0 && v <= 1; });
  if (!hit) { if (A.selLayer && A.tab === 'layers') return { up: (ev, tap) => { if (tap) { A.selLayer = null; emit('refresh'); emit('layer-deselect'); requestRender(); } } }; return null; }
  if (A.selLayer !== hit.id) { A.selLayer = hit.id; emit('refresh'); emit('layer-select', hit); }
  const [ox, oy] = screenToOut(e.clientX, e.clientY);
  const c0 = [hit.cx, hit.cy];
  let moved = false;
  return {
    move: (ev) => { const [x, y] = screenToOut(ev.clientX, ev.clientY); hit.cx = c0[0] + (x - ox) / m.G.outW; hit.cy = c0[1] + (y - oy) / m.G.outH; moved = true; requestRender(); },
    up: () => { if (moved) commit(); requestRender(); },
  };
}
function simplify(pts) {
  const out = [pts[0]];
  for (const p of pts) { const q = out[out.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.008) out.push(p); }
  return out.map(([u, v]) => [Math.round(u * 1e4) / 1e4, Math.round(v * 1e4) / 1e4]);
}

// ---------------------------------------------------------------- panels
export function secLayerList() {
  const list = el('div', { class: 'masklist' });
  for (const L of [...A.S.layers].reverse()) {
    const li = A.layerImg[L.id];
    list.append(el('div', { class: 'maskrow' + (L.id === A.selLayer ? ' on' : ''), onclick: () => { A.selLayer = L.id; emit('refresh'); emit('layer-select', L); requestRender(); } },
      li ? el('img', { class: 'lthumb', src: li.preview.toDataURL('image/jpeg', 0.6), alt: '' }) : el('span', { class: 'dot' }),
      el('span', { class: 'mname' }, L.name),
      el('button', { class: 'chip small' + (L.hidden ? '' : ' on'), onclick: (e) => { e.stopPropagation(); L.hidden = !L.hidden; commit(); requestRender(); emit('refresh'); } }, L.hidden ? 'Hidden' : 'Shown')));
  }
  return section('Image layers', A.S.layers.length ? list : hint('Put another image on top of your photo: a portrait inset, a logo, a moon, a second exposure. Each layer has its own shape, opacity and adjustments.'),
    el('div', { class: 'row' }, button('+ Add image', addLayerDialog, 'primary wide')));
}
export function secLayerShape(L) {
  const ins = L.inset;
  const chips = el('div', { class: 'chips' });
  for (const [k, label] of SHAPES) chips.append(el('button', { class: 'chip' + (L.shape === k ? ' on' : ''), onclick: () => {
    if (k === 'free') { A.layerDrawing = true; toast('Draw around the part you want to keep, in one stroke.'); emit('refresh'); return; }
    L.shape = k; commit(); requestRender(); emit('refresh');
  } }, label));
  const sl = (k, label) => sliderRow({ label, min: 0, max: 45, step: 1, def: 0, fmt: (v) => Math.round(v) + '%' }, () => (ins[k] || 0) * 100, (v, f) => { ins[k] = v / 100; requestRender(); if (f) commit(); });
  return rsection('Shape & crop', 'layer.shape', L.id, chips,
    A.layerDrawing ? hint('Now draw the outline on the photo with one finger (or the mouse).') : null,
    L.shape !== 'free' ? el('div', {}, sl('l', 'Crop left'), sl('r', 'Crop right'), sl('t', 'Crop top'), sl('b', 'Crop bottom')) : el('div', { class: 'row' }, button('Redraw outline', () => { A.layerDrawing = true; emit('refresh'); })),
    sliderRow({ label: 'Border', min: 0, max: 30, step: 1, def: 0 }, () => L.border || 0, (v, f) => { L.border = v; requestRender(); if (f) commit(); }),
    L.border ? segmented([['#ffffff', 'White'], ['#000000', 'Black'], ['#ffcc00', 'Gold']], () => L.borderColor, (v) => { L.borderColor = v; commit(); requestRender(); }) : null);
}
export function secLayerArrange(L) {
  const i = A.S.layers.indexOf(L);
  return rsection('Arrange', 'layer.arrange', L.id,
    sliderRow({ label: 'Opacity', min: 0, max: 100, step: 1, def: 100, fmt: (v) => Math.round(v) + '%' }, () => L.opacity, (v, f) => { L.opacity = v; requestRender(); if (f) commit(); }),
    sliderRow({ label: 'Rotation', min: -180, max: 180, step: 0.5, def: 0, fmt: (v) => v.toFixed(1) + '°' }, () => (L.rot || 0) * 180 / Math.PI, (v, f) => { L.rot = v * Math.PI / 180; requestRender(); if (f) commit(); }),
    el('div', { class: 'row' },
      button('Flip', () => { L.flipH = !L.flipH; commit(); requestRender(); }),
      button('Center', () => { L.cx = 0.5; L.cy = 0.5; commit(); requestRender(); }),
      button('Forward', () => { if (i < A.S.layers.length - 1) { A.S.layers.splice(i, 1); A.S.layers.splice(i + 1, 0, L); commit(); requestRender(); emit('refresh'); } }),
      button('Backward', () => { if (i > 0) { A.S.layers.splice(i, 1); A.S.layers.splice(i - 1, 0, L); commit(); requestRender(); emit('refresh'); } })),
    el('div', { class: 'row' },
      button('Duplicate', () => { const n = JSON.parse(JSON.stringify(L)); n.id = uid(); n.cx += 0.03; n.cy += 0.03; A.layerImg[n.id] = A.layerImg[L.id]; A.S.layers.push(n); A.selLayer = n.id; A._layersDirty = true; commit(); requestRender(); emit('refresh'); }),
      button('Delete layer', () => { A.S.layers = A.S.layers.filter((x) => x !== L); A.selLayer = null; commit(); requestRender(); emit('refresh'); emit('layer-deselect'); })));
}
export function secLayerAdjust(L) {
  const wrap = el('div');
  for (const [k, label, min = -100, max = 100, step = 1] of LAYER_ADJ)
    wrap.append(sliderRow({ label, min, max, step, def: 0, fmt: k === 'exposure' ? (v) => (v > 0 ? '+' : '') + v.toFixed(2) + ' EV' : undefined }, () => L.adj[k] || 0, (v, f) => { L.adj[k] = v; requestRender(); if (f) commit(); }));
  return rsection('Adjust this layer', 'layer.adjust', L.id, wrap);
}
export function tabLayers() {
  const wrap = el('div', {}, secLayerList());
  const L = selLayer();
  if (L) wrap.append(rsection('Selected: ' + L.name, 'layer', L.id, hint('Reset here clears this layer’s shape, opacity, rotation, flip and adjustments (its position and size stay).')), secLayerArrange(L), secLayerShape(L), secLayerAdjust(L));
  return wrap;
}
void toggle;
