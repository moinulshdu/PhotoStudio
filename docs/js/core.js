// Application state, rendering, history and persistence.
import { Engine, MAX_MASKS } from './engine.js';
import { buildUniforms, maskUniforms } from './params.js';
import { computeGeometry, outToSrc, srcToOut, frameToSrc, srcToFrame } from './geometry.js';
import { defaultSettings, clone, APP_VERSION } from './settings.js';
import { openFile } from './loader.js';
import { Healer } from './heal.js';
import { histogram, computeAuto } from './astro.js';
import { toast, busy } from './ui.js';

export const A = {
  S: defaultSettings(),
  img: null,           // {w,h,data,proxy,info,meta,kind,encoding,name,...}
  engine: null,
  healer: null,
  view: { scale: null, cx: 0, cy: 0 },
  tab: 'light',
  tool: null,
  compare: false,
  showHist: localStorage.getItem('ps.hist') !== '0',
  clip: false,
  channel: 0,
  grid: 'none',
  night: false,
  interacting: false,
  bits: {},            // maskId -> {add, sub, subject} Uint8Array (mask resolution)
  bitsVer: {},         // maskId -> version counter
  maskKeys: {},        // maskId -> last rendered key
  selMask: null, selComp: 0, selSpot: null,
  hist: [], hi: -1,
  pendingBits: [],
  snapshots: [],
  listeners: {},
  brush: { mode: 'paint', size: 60, feather: 60, flow: 60 },
  heal: { mode: 'heal', size: 40, feather: 50 },
  isDesktopApp: false,
};

let _registerLayer = null;
export function setLayerRegistrar(fn) { _registerLayer = fn; }
function registerLayer(id, c) { _registerLayer?.(id, c); }
export function on(ev, fn) { (A.listeners[ev] ||= []).push(fn); }
export function emit(ev, ...a) { for (const fn of A.listeners[ev] || []) fn(...a); }

export function initEngine(canvas) {
  A.engine = new Engine(canvas);
  A.healer = new Healer(A.engine);
  A.engine.onLost = () => toast('Graphics memory was reset by the system. Please reopen the photo.', 6000);
}

export function ctx() { return { W: A.engine.W, H: A.engine.H, kind: A.img?.kind, encoding: A.img?.encoding }; }
export function encoding() { return A.S.encoding || A.img?.encoding || 'srgb'; }
export function geometry(s = A.S) { return computeGeometry(s.geometry, s.lens, A.engine.W, A.engine.H); }

// ---------------------------------------------------------------- opening files
const isPhone = () => /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));

export async function openImage(file) {
  try {
    busy('Opening ' + file.name + '…');
    const opts = { maxDim: Math.min(A.engine.maxTex, 16384), maxPixels: isPhone() ? 62e6 : 200e6 };
    const img = await openFile(file, opts, (m) => busy(m));
    busy('Preparing…');
    await new Promise((r) => setTimeout(r, 0));
    setImage(img);
    await restoreEdit();
    busy(false);
    if (img.info?.downscaled) toast(`Large image reduced ${img.info.downscaled}× to fit this device's graphics memory.`, 5000);
  } catch (e) {
    busy(false);
    console.error(e);
    toast('Could not open: ' + (e.message || e), 7000);
  }
}

export function setImage(img) {
  A.img = img;
  A.engine.setSource(img);
  A.healer.reset();
  A.S = defaultSettings();
  A.bits = {}; A.bitsVer = {}; A.maskKeys = {};
  A.selMask = null; A.selComp = 0; A.selSpot = null;
  A.hist = []; A.hi = -1; A.pendingBits = []; A.snapshots = [];
  A.view = { scale: null, cx: 0, cy: 0 };
  A._lutKey = null;
  A.layerImg = {}; A.selLayer = null; A.selMark = null;
  commit(true);
  emit('image');
  requestRender();
}

// ---------------------------------------------------------------- rendering
let raf = 0, idleTimer = 0, histTimer = 0;
// Zoomed in past 100 %: show each pixel as a crisp square (like ImageJ) for grayscale/scientific images
// or in the Particles and Science tabs; color photos stay smooth. View › Sharp pixels changes it.
export function sharpPixels() {
  const pref = localStorage.getItem('ps.sharpPixels');
  if (pref === 'on') return true;
  if (pref === 'off') return false;
  return A.tab === 'particles' || A.tab === 'science' || A.img?.info?.channels === 1;
}
export function requestRender(interactive = false) {
  if (interactive) {
    A.interacting = true;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { A.interacting = false; requestRender(); }, 180);
  }
  if (!raf) raf = requestAnimationFrame(renderNow);
}

export function displaySettings() {
  let s = A.S;
  if (A.compare) {
    const d = defaultSettings();
    d.geometry = s.geometry; d.encoding = s.encoding; d.lens = { ...d.lens, distortion: s.lens.distortion };
    s = d;
  }
  if (A.tab === 'crop') s = { ...s, geometry: { ...s.geometry, crop: { x: 0, y: 0, w: 1, h: 1 } } };
  // particle analysis works on the full, un-rotated image
  if (A.tab === 'particles') { const d = defaultSettings(); s = { ...s, geometry: d.geometry, lens: { ...s.lens, distortion: 0 } }; }
  return s;
}

export function viewMetrics() {
  const vp = document.getElementById('viewport');
  const vw = vp.clientWidth, vh = vp.clientHeight;
  const s = displaySettings();
  const G = geometry(s);
  const fit = Math.min(vw / G.outW, vh / G.outH) * (vw < 600 ? 0.98 : 0.94);
  let scale = A.view.scale || fit;
  if (!A.view.scale) { A.view.cx = G.outW / 2; A.view.cy = G.outH / 2; }
  const offX = vw / 2 - A.view.cx * scale, offY = vh / 2 - A.view.cy * scale;
  return { vw, vh, G, scale, fit, offX, offY, s };
}

function renderNow() {
  raf = 0;
  const e = A.engine;
  if (!A.img || !e.src) { drawOverlaySafe(); return; }
  const m = viewMetrics();
  const { u } = buildUniforms(m.s, ctx(), { noMasks: A.compare });
  const lutKey = JSON.stringify(m.s.curves);
  if (lutKey !== A._lutKey) { e.setLut(m.s.curves); A._lutKey = lutKey; }
  e.setCmap(m.s.science.cmap || 'none');
  if (!A.compare) syncMasks(u);
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const r = A.interacting && (m.vw * m.vh * dpr * dpr > 1.2e6) ? Math.max(0.5, 1 / dpr) : 1;
  const k = dpr * r;
  const cw = Math.max(1, Math.round(m.vw * k)), ch = Math.max(1, Math.round(m.vh * k));
  const c = e.canvas;
  if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
  const overlay = A.tab === 'masks' && A.selMask && getMask(A.selMask)?.showOverlay ? getMask(A.selMask).slot : -1;
  e.draw(u, {
    w: cw, h: ch, offX: Math.round(m.offX * k), offY: Math.round(m.offY * k), scale: m.scale * k, outW: m.G.outW, outH: m.G.outH, invS: m.G.rotS[2],
    overlay, clip: A.clip, channel: A.channel, stage: A.stageView || 0, gradView: A.gradView || 1, pixelated: sharpPixels(),
    bg: A.night ? [0.03, 0.01, 0.01] : [0.075, 0.078, 0.086],
  });
  if (A._pickPixel) { const p = A._pickPixel; A._pickPixel = null; p.resolve(e.readScreenPixel(Math.round(p.x * k), Math.round(p.y * k))); }
  drawOverlaySafe();
  clearTimeout(histTimer);
  histTimer = setTimeout(updateHistogram, A.interacting ? 400 : 120);
}
function drawOverlaySafe() { try { emit('overlay'); } catch (err) { console.error(err); } }

// Render the current settings (optionally modified) to a small array.
// stage: 0 final, 1 pre-stretch, 2 pre-levels, 3 pre-curves, 4 linear raw, 5 linear after gradient
export function stageImage({ stage = 0, source = false, size = 256, float = false, settings = null, noMasks = false } = {}) {
  const e = A.engine;
  const s = settings || A.S;
  const { u, G } = buildUniforms(s, ctx(), { noMasks });
  if (!noMasks) syncMasks(u);
  const ow = source ? e.W : G.outW, oh = source ? e.H : G.outH;
  const k = Math.min(1, size / Math.max(ow, oh));
  const w = Math.max(1, Math.round(ow * k)), h = Math.max(1, Math.round(oh * k));
  const data = e.renderToArray(u, { w, h, offX: 0, offY: 0, scale: w / ow, outW: ow, outH: oh, invS: source ? 1 : G.rotS[2], sourceMode: source, stage }, float);
  return { data, w, h };
}

function updateHistogram() {
  if (!A.img) return;
  const need = A.showHist || A.listeners.histogram?.length;
  if (!need) return;
  try {
    const { data } = stageImage({ size: 200, settings: displaySettings(), noMasks: A.compare });
    A.histData = histogram(data, false);
    emit('histogram', A.histData);
  } catch (err) { console.error(err); }
}

// ---------------------------------------------------------------- masks
export function getMask(id) { return A.S.masks.find((m) => m.id === id); }
export function freeSlot() {
  const used = new Set(A.S.masks.map((m) => m.slot));
  for (let i = 0; i < MAX_MASKS; i++) if (!used.has(i)) return i;
  return -1;
}
function rangeKey(u) {
  const keep = ['uP0', 'uP1', 'uSrcSRGB', 'uStMode', 'uSt', 'uLv', 'uLvHi', 'uLvOn', 'uGradOn', 'uGrad', 'uNeutral', 'uGradStr', 'uVigCorr'];
  return JSON.stringify(u.filter((x) => keep.includes(x[0])).map((x) => [x[0], Array.from(x[2]?.length !== undefined ? x[2] : [x[2]])]));
}
export function syncMasks(u) {
  const e = A.engine;
  let rk = null;
  for (const m of A.S.masks) {
    if (m.slot == null) continue;
    const needsRange = m.comps.some((c) => c.type === 'luminance' || c.type === 'color');
    if (needsRange && rk === null) rk = rangeKey(u);
    const key = JSON.stringify([m.comps, m.invert, A.bitsVer[m.id] || 0, needsRange ? rk : 0, m.slot]);
    if (A.maskKeys[m.id] === key) continue;
    A.maskKeys[m.id] = key;
    const hasBits = !!A.bits[m.id];
    if (hasBits) e.ensureBits();
    e.renderMask(m.slot, maskUniforms(m), u, hasBits);
  }
}
export function maskBits(id, create = true) {
  if (!A.bits[id] && create) {
    const n = A.engine.MRw * A.engine.MRh;
    A.bits[id] = { add: new Uint8Array(n), sub: new Uint8Array(n), subject: new Uint8Array(n) };
  }
  return A.bits[id];
}
export function uploadMaskBits(m) {
  const b = A.bits[m.id];
  const e = A.engine;
  const n = e.MRw * e.MRh;
  const zero = new Uint8Array(n);
  e.ensureBits();
  e.uploadBits(m.slot, 0, b ? b.add : zero);
  e.uploadBits(m.slot, 1, b ? b.sub : zero);
  e.uploadBits(m.slot, 2, b ? b.subject : zero);
  A.bitsVer[m.id] = (A.bitsVer[m.id] || 0) + 1;
}

// ---------------------------------------------------------------- history
export function commit(initial = false) {
  const js = JSON.stringify(A.S);
  if (!initial && A.hist[A.hi]?.s === js && !A.pendingBits.length) return;
  A.hist = A.hist.slice(0, A.hi + 1);
  A.hist.push({ s: js, bits: A.pendingBits });
  A.pendingBits = [];
  if (A.hist.length > 80) A.hist.shift();
  A.hi = A.hist.length - 1;
  emit('history');
  if (!initial) saveSoon();
}
export function undo() {
  if (A.hi <= 0) return;
  const cur = A.hist[A.hi];
  for (const b of [...cur.bits].reverse()) applyBitsPatch(b, 'before');
  A.hi--;
  replaceSettings(JSON.parse(A.hist[A.hi].s));
}
export function redo() {
  if (A.hi >= A.hist.length - 1) return;
  A.hi++;
  for (const b of A.hist[A.hi].bits) applyBitsPatch(b, 'after');
  replaceSettings(JSON.parse(A.hist[A.hi].s));
}
function applyBitsPatch(p, which) {
  const b = maskBits(p.id);
  const arr = b[p.layer], W = A.engine.MRw, src = p[which];
  for (let y = 0; y < p.rect.h; y++) arr.set(src.subarray(y * p.rect.w, (y + 1) * p.rect.w), (p.rect.y + y) * W + p.rect.x);
  const m = A.S.masks.find((q) => q.id === p.id);
  A._bitsTouched = true;
  void m;
}
export function replaceSettings(ns, record = false) {
  const old = A.S;
  A.S = ns;
  // heal: refresh changed spots
  const key = (s) => JSON.stringify(s);
  const oldSet = new Set(old.heal.map(key)), newSet = new Set(ns.heal.map(key));
  const changed = [...old.heal.filter((s) => !newSet.has(key(s))), ...ns.heal.filter((s) => !oldSet.has(key(s)))];
  if (changed.length) A.healer.sync(ns.heal, changed);
  // masks: re-upload bitmaps when needed
  for (const m of ns.masks) {
    const before = old.masks.find((q) => q.id === m.id);
    if (!before || before.slot !== m.slot || A._bitsTouched) uploadMaskBits(m);
  }
  A._bitsTouched = false;
  A.maskKeys = {};
  if (A.selMask && !getMask(A.selMask)) A.selMask = null;
  if (record) commit(); else { emit('history'); saveSoon(); }
  emit('settings');
  requestRender();
}
export function canUndo() { return A.hi > 0; }
export function canRedo() { return A.hi < A.hist.length - 1; }

// generic change from a control
export function changed(final) {
  requestRender(!final);
  if (final) commit();
}

// ---------------------------------------------------------------- view helpers
export function screenToOut(clientX, clientY) {
  const vp = document.getElementById('viewport').getBoundingClientRect();
  const m = viewMetrics();
  return [(clientX - vp.left - m.offX) / m.scale, (clientY - vp.top - m.offY) / m.scale, m];
}
export function screenToSrc(clientX, clientY) {
  const [x, y, m] = screenToOut(clientX, clientY);
  return outToSrc(m.G, x / m.G.outW, y / m.G.outH);
}
export function srcToScreen(su, sv, m = viewMetrics()) {
  const [u, v] = srcToOut(m.G, su, sv);
  return [m.offX + u * m.G.outW * m.scale, m.offY + v * m.G.outH * m.scale];
}
export { frameToSrc, srcToFrame };

export function zoomAt(clientX, clientY, factor) {
  const m = viewMetrics();
  const vp = document.getElementById('viewport').getBoundingClientRect();
  const px = clientX - vp.left, py = clientY - vp.top;
  const ox = (px - m.offX) / m.scale, oy = (py - m.offY) / m.scale;
  let ns = Math.min(16, Math.max(m.fit * 0.5, m.scale * factor));
  if (Math.abs(ns - m.fit) / m.fit < 0.03) ns = m.fit;
  A.view.scale = ns;
  A.view.cx = ox - (px - m.vw / 2) / ns;
  A.view.cy = oy - (py - m.vh / 2) / ns;
  clampView();
  requestRender(true);
}
export function clampView() {
  const m = viewMetrics();
  A.view.cx = Math.max(0, Math.min(m.G.outW, A.view.cx));
  A.view.cy = Math.max(0, Math.min(m.G.outH, A.view.cy));
}
export function setZoom(mode) {
  const m = viewMetrics();
  if (mode === 'fit') A.view.scale = null;
  else if (mode === '100') { A.view.scale = 1 / (window.devicePixelRatio || 1) / m.G.rotS[2]; }
  else A.view.scale = Math.min(16, Math.max(m.fit * 0.5, m.scale * mode));
  requestRender();
}

// ---------------------------------------------------------------- Auto
export function runAuto() {
  const n = clone(A.S);
  n.light = defaultSettings().light; n.color = defaultSettings().color; n.auto = { on: false, strength: 100, values: null };
  n.filter = { type: 0, strength: 100 };
  const { data } = stageImage({ size: 256, settings: n, noMasks: true });
  return computeAuto(data);
}

// ---------------------------------------------------------------- persistence (IndexedDB)
let dbP = null;
function db() {
  if (!dbP) dbP = new Promise((res, rej) => {
    const r = indexedDB.open('photostudio', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('edits');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbP;
}
async function idb(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => { const t = d.transaction('edits', mode); const st = t.objectStore('edits'); const q = fn(st); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); });
}
export function editKey() { return A.img ? `${A.img.name}|${A.img.fileSize}|${A.img.lastModified}` : null; }
let saveTimer = 0;
export function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveEdit().catch((e) => console.warn('save failed', e)), 1200);
}
export async function bitsToBlobs() {
  const out = {};
  for (const m of A.S.masks) {
    const b = A.bits[m.id]; if (!b) continue;
    out[m.id] = {};
    for (const k of ['add', 'sub', 'subject']) if (b[k].some((v) => v)) out[m.id][k] = await grayToPng(b[k], A.engine.MRw, A.engine.MRh);
  }
  return out;
}
async function saveEdit() {
  const key = editKey(); if (!key) return;
  const layerBlobs = {};
  for (const L of A.S.layers) { const li = A.layerImg?.[L.id]; if (!li) continue; li.blob ??= await new Promise((r) => li.full.toBlob(r, 'image/png')); layerBlobs[L.id] = li.blob; }
  const rec = { settings: A.S, snapshots: A.snapshots, bits: await bitsToBlobs(), layerBlobs, time: Date.now(), version: APP_VERSION, mr: [A.engine.MRw, A.engine.MRh] };
  await idb('readwrite', (st) => st.put(rec, key));
}
export async function restoreEdit(rec = null) {
  const key = editKey(); if (!key) return;
  try {
    if (!rec) rec = await idb('readonly', (st) => st.get(key));
    if (!rec || !rec.settings) return;
    const ns = mergeDefaults(defaultSettings(), rec.settings);
    A.snapshots = rec.snapshots || [];
    if (rec.bits && rec.mr && rec.mr[0] === A.engine.MRw && rec.mr[1] === A.engine.MRh) {
      for (const [id, layers] of Object.entries(rec.bits)) {
        const b = maskBits(id);
        for (const [k, blob] of Object.entries(layers)) b[k] = await pngToGray(blob, A.engine.MRw, A.engine.MRh);
      }
    }
    for (const [id, blob] of Object.entries(rec.layerBlobs || {})) {
      try { const bmp = await createImageBitmap(blob); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0); registerLayer(id, c); A.layerImg[id].blob = blob; } catch (e) { console.warn('layer restore', e); }
    }
    A.S = ns;
    if (ns.heal.length) A.healer.sync(ns.heal, ns.heal);
    for (const m of ns.masks) uploadMaskBits(m);
    A.hist = []; A.hi = -1; commit(true);
    emit('settings');
    requestRender();
    if (!rec.silent) toast('Your previous edits were restored. (Edit › Reset all edits to start over.)', 4000);
  } catch (e) { console.warn('restore failed', e); }
}
export function mergeDefaults(d, s) {
  if (Array.isArray(d) || d === null || typeof d !== 'object') return s === undefined ? d : s;
  const out = { ...d };
  for (const k of Object.keys(s || {})) out[k] = (k in d) ? mergeDefaults(d[k], s[k]) : s[k];
  return out;
}
export async function grayToPng(arr, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); const id = g.createImageData(w, h);
  for (let i = 0; i < arr.length; i++) { const v = arr[i]; id.data[i * 4] = v; id.data[i * 4 + 1] = v; id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; }
  g.putImageData(id, 0, 0);
  return new Promise((r) => c.toBlob(r, 'image/png'));
}
export async function pngToGray(blob, w, h) {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(bmp, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h); for (let i = 0; i < out.length; i++) out[i] = d[i * 4];
  return out;
}
export async function clearSavedEdits() { await idb('readwrite', (st) => st.clear()); }
