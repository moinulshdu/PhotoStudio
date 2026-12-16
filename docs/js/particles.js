// Particles: ImageJ-style particle analysis for TEM / STEM / SEM images.
// Scale → prepare → threshold → clean up & separate → shape & size filter → correct by hand → results.
// The heavy work runs in particles-worker.js; this file holds settings, the panel, the overlay,
// the hand-correction tools, results, the multi-image dataset, FFT (d-spacing) and line profiles.
import { A, on, emit, commit, requestRender, viewMetrics, sharpPixels } from './core.js';
import { el, icon, section, button, hint, toggle, segmented, sliderRow, toast, modal, ask, confirmBox } from './ui.js';
import { halfTable } from './half.js';
import { saveBlob } from './dialogs.js';
import { APP_VERSION } from './settings.js';
import { rsection } from './scopes.js';

// ---------------------------------------------------------------- settings
export function defaultParticles() {
  return {
    scale: null, unit: 'nm', polarity: 'auto',
    steps: [], roi: null, areaLim: { min: null, max: null },
    thr: { method: 'Default', level: 128, local: { on: false, method: 'Phansalkar', radius: 15 } },
    ops: { fillHoles: true, close: 0, open: 0, erode: 0, dilate: 0, watershed: false, wsTol: 0.5 },
    minPx: 10, excludeEdges: true,
    shape: 'sphere', lim: {}, sizeMeasure: 'ecd', size: { min: null, max: null },
    edits: { adds: [], cuts: [], toggles: [] },
    show: { outlines: true, numbers: false, excluded: true, mask: false, processed: false },
    profWidth: 1,
  };
}
export function pset() {
  if (!A.S.particles) A.S.particles = defaultParticles();
  const p = A.S.particles, d = defaultParticles();
  if (p.steps === undefined) p.steps = legacySteps(p);
  for (const k of Object.keys(d)) if (p[k] === undefined) p[k] = d[k];
  return p;
}

// settings saved by version 1.2 (before the step list) become steps
function legacySteps(p) {
  const st = [];
  if (p.bg?.on) st.push({ type: 'bg', radius: p.bg.radius });
  if (p.smooth?.type === 'gauss') st.push({ type: 'gauss', sigma: p.smooth.r });
  if (p.smooth?.type === 'median') st.push({ type: 'median', r: p.smooth.r });
  if (p.clahe?.on) st.push({ type: 'clahe', block: p.clahe.block, slope: p.clahe.slope });
  delete p.bg; delete p.smooth; delete p.clahe;
  return st;
}
// ---- preparation steps (applied in order, like an ImageJ macro)
export const STEP_TYPES = {
  gauss: { label: 'Gaussian blur', make: () => ({ type: 'gauss', sigma: 1.5 }), ij: 'Process › Filters › Gaussian Blur' },
  median: { label: 'Median filter', make: () => ({ type: 'median', r: 1 }), ij: 'Process › Filters › Median' },
  downsample: { label: 'Downsample', make: () => ({ type: 'downsample', factor: 0.5 }), ij: 'Image › Scale (bilinear, average when downsizing)' },
  contrast: { label: 'Auto contrast', make: () => ({ type: 'contrast', clicks: 3 }), ij: 'Image › Adjust › Brightness & Contrast › Auto, then Apply' },
  bandpass: { label: 'FFT bandpass', make: () => ({ type: 'bandpass', large: 100, small: 3, autoscale: true, saturate: true }), ij: 'Process › FFT › Bandpass Filter' },
  bg: { label: 'Subtract background', make: () => ({ type: 'bg', radius: 50 }), ij: 'Process › Subtract Background (rolling ball)' },
  clahe: { label: 'CLAHE contrast', make: () => ({ type: 'clahe', block: 127, slope: 3 }), ij: 'Process › Enhance Local Contrast (CLAHE)' },
  invert: { label: 'Invert', make: () => ({ type: 'invert' }), ij: 'Edit › Invert' },
};
export function stepText(st) {
  switch (st.type) {
    case 'gauss': return `Gaussian blur σ ${st.sigma} px`;
    case 'median': return `Median ${2 * st.r + 1}×${2 * st.r + 1}`;
    case 'downsample': return `Downsample ×${st.factor}`;
    case 'contrast': return `Auto contrast × ${st.clicks} click${st.clicks > 1 ? 's' : ''}`;
    case 'bandpass': return `FFT bandpass: large ${st.large} px, small ${st.small} px${st.autoscale !== false ? ', autoscale' : ''}${st.saturate !== false ? ', saturate' : ''}`;
    case 'bg': return `Subtract background, radius ${st.radius} px`;
    case 'clahe': return `CLAHE block ${st.block}, slope ${st.slope}`;
    case 'invert': return 'Invert';
  }
  return st.type;
}
export const SHAPES = {
  sphere: { label: 'Sphere', size: 'ecd', sizeName: 'Diameter', lim: { circ: [0.80, 1], ar: [1, 1.25], sol: [0.90, 1] },
    desc: 'Round outline. Size = diameter = equivalent circle diameter 2√(Area/π).' },
  cube: { label: 'Cube', size: 'sqrt', sizeName: 'Edge', lim: { circ: [0.65, 0.88], ar: [1, 1.25], sol: [0.90, 1] },
    desc: 'Square outline (cube lying on a face). Size = edge length = √Area.' },
  tetra: { label: 'Tetrahedron', size: 'tri', sizeName: 'Edge', lim: { circ: [0.45, 0.70], ar: [1, 1.35], sol: [0.85, 1] },
    desc: 'Triangular outline. Size = edge length = √(4·Area/√3) (equilateral triangle).' },
  octa: { label: 'Octahedron', size: 'octa', sizeName: 'Edge', lim: { circ: [0.65, 0.95], ar: [1, 1.25], sol: [0.90, 1] },
    desc: 'Square outline (4-fold axis, edge = √Area) or hexagon (3-fold axis, circularity > 0.85, edge = √(2·Area/√3)).' },
  rod: { label: 'Rod / wire', size: 'feret', sizeName: 'Length', lim: { ar: [2, 1000], sol: [0.80, 1] },
    desc: 'Elongated. Length = Feret (largest caliper); width = MinFeret is also reported.' },
  plate: { label: 'Hex plate', size: 'hex', sizeName: 'Width', lim: { circ: [0.80, 0.97], ar: [1, 1.2], sol: [0.92, 1] },
    desc: 'Hexagonal plate lying flat. Size = corner-to-corner width = 2·√(2·Area/(3√3)); edge = width/2.' },
  all: { label: 'Any shape', size: 'ecd', sizeName: 'ECD', lim: {}, desc: 'No shape filter. Size = equivalent circle diameter.' },
  custom: { label: 'Custom', size: null, sizeName: 'Size', lim: { circ: [0, 1], ar: [1, 1000], sol: [0, 1] }, desc: 'Your own limits and size measure.' },
};
const MEASURES = { ecd: 'Equivalent circle diameter', feret: 'Feret (max caliper)', minFeret: 'MinFeret (min caliper)', major: 'Ellipse major axis', minor: 'Ellipse minor axis', sqrt: '√Area (square edge)', tri: 'Triangle edge', hex: 'Hexagon width' };
const METHODS = ['Default', 'Otsu', 'Huang', 'Intermodes', 'IsoData', 'Li', 'MaxEntropy', 'Mean', 'Minimum', 'Triangle', 'Yen', 'Manual'];
const LOCAL = ['Phansalkar', 'Sauvola', 'Niblack', 'Bernsen', 'Mean'];
const UNITS = { nm: 1, 'µm': 1000, 'Å': 0.1, pm: 0.001 };
// row layout from the worker
const R_ = { area: 0, perim: 1, feret: 2, minFeret: 3, feretAngle: 4, major: 5, minor: 6, angle: 7, cx: 8, cy: 9, bx: 10, by: 11, bw: 12, bh: 13, hull: 14, mean: 15, min: 16, max: 17, sd: 18, edge: 19 };

function sizePx(m, q, circ) {
  const a = q[0];
  switch (m) {
    case 'ecd': return 2 * Math.sqrt(a / Math.PI);
    case 'feret': return q[2];
    case 'minFeret': return q[3];
    case 'major': return q[5];
    case 'minor': return q[6];
    case 'sqrt': return Math.sqrt(a);
    case 'tri': return Math.sqrt(4 * a / Math.sqrt(3));
    case 'hex': return 2 * Math.sqrt(2 * a / (3 * Math.sqrt(3)));
    case 'octa': return circ > 0.85 ? Math.sqrt(2 * a / Math.sqrt(3)) : Math.sqrt(a);
  }
  return 2 * Math.sqrt(a / Math.PI);
}
export function lenK() { const p = pset(); return p.scale ? p.scale.nmPerPx / UNITS[p.unit || 'nm'] : 1; }
export function uLabel() { const p = pset(); return p.scale ? (p.unit || 'nm') : 'px'; }
function limits(p) { const sh = SHAPES[p.shape] || SHAPES.sphere, o = { ...sh.lim, ...(p.lim[p.shape] || {}) }; for (const k of Object.keys(o)) o[k] = [...o[k]]; return o; }
function measureOf(p) { return p.shape === 'custom' ? (p.sizeMeasure || 'ecd') : (SHAPES[p.shape] || SHAPES.sphere).size; }

// ---------------------------------------------------------------- scale from file metadata
function unitNm(u) {
  if (!u) return 0;
  u = String(u).trim().toLowerCase().replace('\\u00b5', 'µ').replace('μ', 'µ');
  if (u === 'nm' || u === 'nanometer' || u === 'nanometers') return 1;
  if (u === 'µm' || u === 'um' || u === 'micron' || u === 'microns' || u === 'micrometer') return 1000;
  if (u === 'pm') return 0.001;
  if (u === 'å' || u === 'a' || u === 'angstrom' || u === 'angstroms') return 0.1;
  if (u === 'mm') return 1e6;
  if (u === 'cm') return 1e7;
  if (u === 'm') return 1e9;
  return 0;
}
export function parseScaleText(t, res) {
  const num = '([-+]?\\d*\\.?\\d+(?:[eE][-+]?\\d+)?)';
  let m, nm = null, note = '';
  if ((m = t.match(new RegExp('PixelWidth\\s*=\\s*' + num)))) { nm = +m[1] * 1e9; note = 'PixelWidth (FEI/Thermo metadata)'; }
  else if ((m = t.match(new RegExp('Image Pixel Size\\s*=\\s*' + num + '\\s*(pm|nm|µm|μm|um|mm)', 'i')))) { nm = +m[1] * unitNm(m[2]); note = 'Image Pixel Size (Zeiss metadata)'; }
  else if (/ImageJ=/.test(t) && res && res.x) {
    const um = t.match(/unit=([^\n\r]+)/); const k = unitNm(um ? um[1] : '');
    if (k) { nm = k / res.x; note = 'ImageJ calibration (' + um[1].trim() + ')'; }
  }
  if (nm == null && (m = t.match(new RegExp('pixel\\s*_?\\s*size\\s*[=:]\\s*' + num + '\\s*(pm|nm|µm|μm|um|Å|A|angstrom|mm|m)?(?![a-z])', 'i')))) {
    nm = +m[1] * (unitNm(m[2]) || 1); note = 'Pixel size in metadata' + (m[2] ? '' : ' (unit assumed nm — please check)');
  }
  if (nm == null && res && res.x && (res.unit === 3 || res.unit === 2)) {
    const perCm = res.unit === 3 ? res.x : res.x / 2.54, nmpp = 1e7 / perCm;
    if (nmpp < 500) { nm = nmpp; note = 'TIFF resolution tag'; }
  }
  return nm > 0 && isFinite(nm) ? { nmPerPx: nm, note } : null;
}
function scaleFromFile() {
  const i = A.img?.info || {};
  const s = parseScaleText(i.text || '', i.res);
  if (!s) return null;
  return { nmPerPx: s.nmPerPx * (i.downscaled || 1), src: 'file', note: s.note + (i.downscaled ? ` · image reduced ${i.downscaled}×` : '') };
}

// ---------------------------------------------------------------- worker
const PS = { worker: null, cbs: new Map(), seq: 0, key: null, res: null, parts: null, running: false, again: false, timer: 0, msg: '',
  maskCv: null, procCv: null, paths: null, sel: -1, drag: null, fft: null, fftSel: null, profile: null, profLine: null, profCur: [], flashT: 0, live: new Set(), imgKey: null };
function worker() {
  if (!PS.worker) {
    PS.worker = new Worker(new URL('./particles-worker.js', import.meta.url));
    PS.worker.onmessage = (e) => {
      const m = e.data;
      if (m.progress) { PS.msg = m.progress; liveUpdate(); return; }
      const cb = PS.cbs.get(m.id); if (!cb) return;
      PS.cbs.delete(m.id);
      if (m.ok) cb.res(m.r); else cb.rej(new Error(m.error));
    };
    PS.worker.onerror = (e) => { console.error(e); for (const cb of PS.cbs.values()) cb.rej(new Error('Analysis worker failed')); PS.cbs.clear(); PS.worker = null; PS.key = null; };
  }
  return PS.worker;
}
function call(msg, transfer) {
  return new Promise((res, rej) => { const id = ++PS.seq; PS.cbs.set(id, { res, rej }); worker().postMessage({ ...msg, id }, transfer || []); });
}
async function ensureImage() {
  const key = A.img ? `${A.img.name}|${A.img.fileSize}|${A.img.lastModified}|${A.engine.W}x${A.engine.H}|${JSON.stringify(A.S.heal)}` : null;
  if (key === PS.key) return;
  const W = A.engine.W, H = A.engine.H, cpu = A.engine.cpu, T = halfTable();
  const gray = new Float32Array(W * H);
  for (let i = 0, j = 0; i < gray.length; i++, j += 3) gray[i] = (T[cpu[j]] + T[cpu[j + 1]] + T[cpu[j + 2]]) / 3;
  await call({ cmd: 'load', W, H, gray }, [gray.buffer]);
  PS.key = key;
}
on('image', () => { PS.key = null; PS.res = null; PS.parts = null; PS.fft = null; PS.profile = null; PS.sel = -1; PS.maskCv = PS.procCv = null; });
on('settings', () => { if (A.tab === 'particles') { PS.res && classify(); schedule(60); } });
on('particles-reset', () => { PS.res = null; PS.parts = null; PS.fft = null; PS.profile = null; PS.sel = -1; setTimeout(() => { if (A.tab === 'particles') { activate(); } }, 0); });

export function schedule(ms = 250) { clearTimeout(PS.timer); PS.timer = setTimeout(runNow, ms); }
async function runNow() {
  if (!A.img) return;
  if (PS.running) { PS.again = true; return; }
  PS.running = true; PS.msg = 'Analyzing…'; liveUpdate();
  try {
    await ensureImage();
    const p = pset();
    const r = await call({ cmd: 'run', p: { polarity: p.polarity, roi: p.roi, steps: p.steps, viewStep: PS.viewStep, thr: p.thr, ops: p.ops, minPx: p.minPx, edits: { adds: p.edits.adds, cuts: p.edits.cuts } } });
    PS.res = r; PS.maskCv = PS.procCv = null;
    if (p.thr.method !== 'Manual' && r.level != null) p.thr.level = r.level;
    classify();
  } catch (e) { console.error(e); toast('Particle analysis failed: ' + e.message, 6000); }
  PS.running = false; PS.msg = '';
  if (PS.again) { PS.again = false; runNow(); return; }
  liveUpdate(); emit('overlay');
}
// Called whenever the Particles tab is shown.
export function activate() {
  if (!A.img) return;
  const p = pset();
  const imgKey = `${A.img.name}|${A.img.fileSize}`;
  if (PS.imgKey !== imgKey) {
    PS.imgKey = imgKey;
    if (!p.scale) { const s = scaleFromFile(); if (s) { p.scale = s; commit(); toast(`Scale read from the file: 1 px = ${fmtNum(s.nmPerPx)} nm`, 5000); } }
  }
  if (!PS.res && !PS.running) schedule(30);
}

// ---------------------------------------------------------------- classification & statistics
function classify() {
  const R = PS.res; if (!R) return;
  const p = pset(), lim = limits(p), meas = measureOf(p), L = lenK();
  const parts = R.rows.map((q, i) => {
    const a = q[0];
    const circ = Math.min(1, 4 * Math.PI * a / (q[1] * q[1] || 1)), ar = q[5] / Math.max(1e-9, q[6]), round = 4 * a / (Math.PI * q[5] * q[5]), sol = q[14] > 0 ? Math.min(1, a / q[14]) : 1;
    const sp = sizePx(meas, q, circ), size = sp * L;
    let reason = '';
    if (p.excludeEdges && q[19]) reason = 'touches edge';
    else if (lim.circ && (circ < lim.circ[0] || circ > lim.circ[1])) reason = `circularity ${circ.toFixed(2)}`;
    else if (lim.ar && (ar < lim.ar[0] - 1e-9 || ar > lim.ar[1])) reason = `aspect ratio ${ar.toFixed(2)}`;
    else if (lim.sol && sol < lim.sol[0]) reason = `solidity ${sol.toFixed(2)}`;
    else if (p.size.min != null && p.size.min !== '' && size < +p.size.min) reason = 'smaller than limit';
    else if (p.size.max != null && p.size.max !== '' && size > +p.size.max) reason = 'larger than limit';
    else if (p.areaLim?.min != null && p.areaLim.min !== '' && a * L * L < +p.areaLim.min) reason = 'area below limit';
    else if (p.areaLim?.max != null && p.areaLim.max !== '' && a * L * L > +p.areaLim.max) reason = 'area above limit';
    return { i, q, circ, ar, round, sol, ecd: 2 * Math.sqrt(a / Math.PI), sizePx: sp, size, inc: !reason, reason, manual: '', nnd: null, gap: null, view: meas === 'octa' ? (circ > 0.85 ? '3-fold (hexagon)' : '4-fold (square)') : '' };
  });
  for (const t of p.edits.toggles) {
    const k = particleAt(t.x, t.y, R); if (k < 0) continue;
    const P = parts[k]; P.manual = t.inc ? 'included by hand' : 'excluded by hand'; P.inc = t.inc;
  }
  // nearest neighbour (centre to centre) among included particles, and edge-to-edge gap
  const inc = parts.filter((P) => P.inc);
  if (inc.length > 1) {
    const cell = Math.max(8, Math.sqrt(R.W * R.H / inc.length) * 1.5), grid = new Map();
    for (const P of inc) { const kx = Math.floor(P.q[8] / cell), ky = Math.floor(P.q[9] / cell), kk = kx + ',' + ky; (grid.get(kk) || grid.set(kk, []).get(kk)).push(P); }
    for (const P of inc) {
      let best = Infinity, bp = null;
      const kx = Math.floor(P.q[8] / cell), ky = Math.floor(P.q[9] / cell);
      for (let rr = 1; rr < 50 && (bp === null || (rr - 1) * cell < Math.sqrt(best)); rr++) {
        for (let y = ky - rr; y <= ky + rr; y++) for (let x = kx - rr; x <= kx + rr; x++) {
          if (Math.max(Math.abs(x - kx), Math.abs(y - ky)) !== rr && rr > 1) continue;
          for (const Q of grid.get(x + ',' + y) || []) { if (Q === P) continue; const d = (Q.q[8] - P.q[8]) ** 2 + (Q.q[9] - P.q[9]) ** 2; if (d < best) { best = d; bp = Q; } }
        }
        if (rr === 1 && bp === null) continue;
      }
      if (bp) { const d = Math.sqrt(best); P.nnd = d * L; P.gap = (d - (P.ecd + bp.ecd) / 2) * L; }
    }
  }
  PS.parts = parts; PS.paths = null;
}
function particleAt(x, y, R = PS.res) {
  if (!R) return -1;
  for (let k = 0; k < R.rows.length; k++) {
    const q = R.rows[k];
    if (x < q[10] || y < q[11] || x > q[10] + q[12] || y > q[11] + q[13]) continue;
    const a = R.offs[k], b = R.offs[k + 1], v = R.verts;
    let inside = false;
    for (let i = a, j = b - 2; i < b; j = i, i += 2) {
      const xi = v[i], yi = v[i + 1], xj = v[j], yj = v[j + 1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) return k;
  }
  return -1;
}
export function stats(v) {
  const n = v.length; if (!n) return null;
  const s = v.slice().sort((a, b) => a - b);
  const mean = v.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
  const med = n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2;
  const pos = v.filter((x) => x > 0), ln = pos.map(Math.log);
  const mu = ln.reduce((a, b) => a + b, 0) / Math.max(1, ln.length);
  const sg = ln.length > 1 ? Math.sqrt(ln.reduce((a, b) => a + (b - mu) ** 2, 0) / (ln.length - 1)) : 0;
  return { n, mean, sd, median: med, min: s[0], max: s[n - 1], cv: mean ? sd / mean * 100 : 0, sem: sd / Math.sqrt(n), mu, sg, gmean: Math.exp(mu), gsd: Math.exp(sg), lnMean: Math.exp(mu + sg * sg / 2), lnMode: Math.exp(mu - sg * sg) };
}
const fmtNum = (v, d = 4) => v == null || !isFinite(v) ? '–' : Math.abs(v) >= 1e7 || (Math.abs(v) < 1e-4 && v !== 0) ? v.toExponential(3) : Math.abs(v) >= 10 ** d ? String(Math.round(v)) : (+v.toPrecision(d)).toString();
const fx = (v, d = 2) => v == null || !isFinite(v) ? '–' : v.toFixed(d);
function included() { return (PS.parts || []).filter((P) => P.inc); }
function summaryText() {
  if (!A.img) return 'Open a TEM/SEM image.';
  if (PS.running && !PS.res) return PS.msg || 'Analyzing…';
  if (!PS.parts) return 'Analyzing…';
  const p = pset(), inc = included(), s = stats(inc.map((P) => P.size)), u = uLabel(), sh = SHAPES[p.shape] || SHAPES.sphere;
  const head = `${inc.length} of ${PS.parts.length} particles${PS.running ? ' · updating…' : ''}`;
  if (!s) return head;
  return `${head}\n${sh.sizeName}: ${fmtNum(s.mean)} ± ${fmtNum(s.sd)} ${u} (mean ± SD) · ${fx(s.cv, 1)} %`;
}

// ---------------------------------------------------------------- live widgets
function live(node, fn) { node._live = fn; PS.live.add(node); fn(node); return node; }
function liveUpdate() {
  for (const n of [...PS.live]) { if (!n.isConnected) { PS.live.delete(n); continue; } try { n._live(n); } catch (e) { console.error(e); } }
  const pi = document.getElementById('pinfo');
  if (pi) { const show = A.tab === 'particles' && !!A.img; pi.classList.toggle('hidden', !show); if (show) pi.textContent = summaryText().replace('\n', '  ·  '); }
}
on('overlay', () => { const pi = document.getElementById('pinfo'); if (pi && A.tab !== 'particles') pi.classList.add('hidden'); });
function change(final = true, rerun = true) {
  if (final) commit();
  if (rerun) schedule(final ? 30 : 400); else { classify(); liveUpdate(); emit('overlay'); }
}
function flashMask() { PS.flashT = Date.now() + 1800; emit('overlay'); setTimeout(() => emit('overlay'), 1900); }

// ---------------------------------------------------------------- panel sections
export function summaryBox() {
  const box = el('div', { class: 'psum' });
  return live(box, (n) => {
    n.innerHTML = '';
    n.append(el('div', { class: 'psumt' }, summaryText()));
    if (PS.parts) n.append(el('div', { class: 'row' }, button('Results…', () => resultsDialog(), 'primary'), button('Add to dataset', () => addToDataset()), button('Dataset…', () => datasetDialog())));
  });
}
function toolBtn(id, label, msg) {
  const b = button(label, () => { A.tool = A.tool === id ? null : id; if (A.tool) toast(msg, 4000); emit('refresh'); emit('overlay'); });
  if (A.tool === id) b.classList.add('primary');
  return b;
}
export function secScale() {
  const p = pset(), sc = p.scale;
  const cal = savedCals();
  const sel = el('select', {}, el('option', { value: '' }, cal.length ? 'Saved scales…' : 'No saved scales yet'), ...cal.map((c, i) => el('option', { value: i }, `${c.name} — ${fmtNum(c.nmPerPx)} nm/px`)));
  sel.onchange = () => { const c = cal[+sel.value]; if (!c) return; p.scale = { nmPerPx: c.nmPerPx, src: 'saved', note: c.name }; change(true, false); emit('refresh'); };
  const txt = el('input', { type: 'file', accept: '.txt,.hdr,.xml,.ini,text/plain', style: { display: 'none' } });
  txt.onchange = async () => {
    const f = txt.files[0]; txt.value = ''; if (!f) return;
    const s = parseScaleText(await f.text(), null);
    if (!s) { toast('No pixel size found in ' + f.name + '. Use "Draw on scale bar" or "Type pixel size".', 6000); return; }
    p.scale = { nmPerPx: s.nmPerPx * (A.img.info?.downscaled || 1), src: 'metadata file', note: f.name + ' · ' + s.note }; change(true, false); emit('refresh');
    toast(`Scale: 1 px = ${fmtNum(p.scale.nmPerPx)} nm`);
  };
  return rsection('1 · Scale', 'p.scale', undefined,
    el('div', { class: 'readout' }, sc ? `1 px = ${fmtNum(sc.nmPerPx)} nm  (${fmtNum(1 / sc.nmPerPx)} px/nm)\nFrom: ${sc.src}${sc.note ? ' — ' + sc.note : ''}` : 'Not calibrated — sizes are in pixels.'),
    el('div', { class: 'row' },
      toolBtn('p-scale', 'Draw on scale bar', 'Drag along the scale bar from end to end. It snaps to the bar, then asks for its length.'),
      button('Set scale (ImageJ)…', async () => {
        const r = await ask('Set Scale — like ImageJ Analyze › Set Scale', [
          { label: 'Distance in pixels', value: p._ijPx || '', type: 'number' }, { label: 'Known distance', value: p._ijKnown || '', type: 'number' },
          { label: 'Pixel aspect ratio', value: '1.0', type: 'number' }, { label: 'Unit of length', options: ['nm', 'µm', 'Å', 'pm'], value: p.unit === 'Å' ? 'Å' : p.unit || 'nm' }]);
        if (!r || !(+r[0] > 0) || !(+r[1] > 0)) return;
        p._ijPx = r[0]; p._ijKnown = r[1];
        p.scale = { nmPerPx: +r[1] * UNITS[r[3]] / +r[0], src: 'Set Scale', note: `${r[0]} px = ${r[1]} ${r[3]}${+r[2] !== 1 ? ' (aspect ratio ignored: square pixels assumed)' : ''}` };
        if (r[3] !== 'pm') p.unit = r[3];
        change(true, false); emit('refresh');
      }),
      button('Type pixel size', async () => {
        const r = await ask('Pixel size', [{ label: 'Size of one pixel', value: sc ? fmtNum(sc.nmPerPx / UNITS[p.unit]) : '', type: 'number' }, { label: 'Unit', options: Object.keys(UNITS), value: p.unit }]);
        if (!r || !(+r[0] > 0)) return; p.scale = { nmPerPx: +r[0] * UNITS[r[1]], src: 'typed', note: '' }; change(true, false); emit('refresh');
      })),
    el('div', { class: 'row' },
      button('Read from file', () => { const s = scaleFromFile(); if (!s) { toast('This file has no pixel size in its metadata. Try "Load metadata .txt" (Hitachi, JEOL) or the scale bar.', 6000); return; } p.scale = s; change(true, false); emit('refresh'); }),
      button('Load metadata .txt', () => txt.click()), txt),
    el('div', { class: 'row' }, sel,
      sc ? button('Save this scale', async () => { const r = await ask('Save scale', [{ label: 'Name (microscope, magnification)', value: '' }]); if (!r || !r[0]) return; const l = savedCals(); l.push({ name: r[0], nmPerPx: sc.nmPerPx }); localStorage.setItem('ps.pcal', JSON.stringify(l)); emit('refresh'); toast('Saved'); }) : null,
      sc ? button('Clear', () => { p.scale = null; change(true, false); emit('refresh'); }) : null),
    sc ? el('div', { class: 'row' }, el('span', { class: 'small muted' }, 'Show sizes in'), segmented(Object.keys(UNITS).filter((u) => u !== 'pm').map((u) => [u, u]), () => p.unit, (v) => { p.unit = v; change(true, false); emit('refresh'); })) : null);
}
function savedCals() { try { return JSON.parse(localStorage.getItem('ps.pcal')) || []; } catch { return []; } }

export function secPrepare() {
  const p = pset();
  const steps = p.steps;
  const mv = (i, d) => { const j = i + d; if (j < 0 || j >= steps.length) return; [steps[i], steps[j]] = [steps[j], steps[i]]; if (PS.viewStep === i) PS.viewStep = j; change(); emit('refresh'); };
  const del = (i) => { steps.splice(i, 1); if (PS.viewStep != null && PS.viewStep >= steps.length) PS.viewStep = null; change(); emit('refresh'); };
  const num = (st, key, o) => sliderRow({ label: o.label, min: o.min, max: o.max, step: o.step, def: o.def, fmt: o.fmt }, () => st[key], (v, f) => { st[key] = v; if (f) { change(); flashMask(); } });
  const params = (st) => {
    switch (st.type) {
      case 'gauss': return [num(st, 'sigma', { label: 'Sigma (px)', min: 0.3, max: 6, step: 0.1, def: 1.5, fmt: (v) => v.toFixed(1) })];
      case 'median': return [segmented([[1, '3×3'], [2, '5×5']], () => st.r, (v) => { st.r = +v; change(); })];
      case 'downsample': return [segmented([[0.75, '×0.75'], [0.5, '×0.5'], [0.33, '×0.33'], [0.25, '×0.25']], () => st.factor, (v) => { st.factor = +v; change(); }), hint('Sizes are corrected automatically: results stay in nm.')];
      case 'contrast': return [el('div', { class: 'stepper' }, el('span', {}, 'Clicks of “Auto”'),
        el('button', { class: 'btn', onclick: () => { st.clicks = Math.max(1, st.clicks - 1); change(); emit('refresh'); } }, '−'), el('b', {}, String(st.clicks)),
        el('button', { class: 'btn', onclick: () => { st.clicks = Math.min(10, st.clicks + 1); change(); emit('refresh'); } }, '+'))];
      case 'bandpass': return [num(st, 'large', { label: 'Filter large structures down to (px)', min: 5, max: 500, step: 1, def: 100 }),
        num(st, 'small', { label: 'Filter small structures up to (px)', min: 0, max: 20, step: 0.5, def: 3, fmt: (v) => v.toFixed(1) }),
        el('div', { class: 'row' }, toggle('Autoscale', () => st.autoscale !== false, (v) => { st.autoscale = v; change(); }), toggle('Saturate', () => st.saturate !== false, (v) => { st.saturate = v; change(); }))];
      case 'bg': return [num(st, 'radius', { label: 'Rolling ball radius (px)', min: 5, max: 300, step: 1, def: 50 })];
      case 'clahe': return [num(st, 'block', { label: 'Block size (px)', min: 32, max: 512, step: 1, def: 127 }), num(st, 'slope', { label: 'Maximum slope', min: 1, max: 10, step: 0.5, def: 3, fmt: (v) => v.toFixed(1) })];
    }
    return [];
  };
  const list = el('div', { class: 'psteps' }, ...steps.map((st, i) => {
    const T = STEP_TYPES[st.type] || { label: st.type };
    const eye = el('button', { class: 'iconbtn' + (PS.viewStep === i ? ' on' : ''), title: 'Show the image after this step', 'aria-label': 'Show the image after this step',
      onclick: () => { PS.viewStep = PS.viewStep === i ? null : i; p.show.processed = PS.viewStep != null || p.show.processed; change(true); emit('refresh'); } }, icon('eye', 17));
    return el('div', { class: 'pstep' + (st.on === false ? ' off' : '') },
      el('div', { class: 'pstep-h' }, el('span', { class: 'pstep-n' }, String(i + 1)), el('b', {}, T.label),
        el('label', { class: 'mini-tog', title: 'On / off' }, el('input', { type: 'checkbox', checked: st.on !== false, onchange: (e) => { st.on = e.target.checked; change(); emit('refresh'); } })),
        eye,
        el('button', { class: 'iconbtn', title: 'Move up', 'aria-label': 'Move up', disabled: i === 0, onclick: () => mv(i, -1) }, '↑'),
        el('button', { class: 'iconbtn', title: 'Move down', 'aria-label': 'Move down', disabled: i === steps.length - 1, onclick: () => mv(i, 1) }, '↓'),
        el('button', { class: 'iconbtn', title: 'Remove', 'aria-label': 'Remove step', onclick: () => del(i) }, '✕')),
      st.on === false ? null : el('div', { class: 'pstep-b' }, ...params(st)));
  }));
  const add = el('div', { class: 'chips' }, ...Object.entries(STEP_TYPES).map(([k, T]) => el('button', { class: 'chip', title: 'Like ImageJ: ' + T.ij, onclick: () => { steps.push(T.make()); change(); emit('refresh'); } }, '+ ' + T.label)));
  const R = p.roi;
  return rsection('2 · Prepare the image', 'p.prep', undefined,
    el('div', { class: 'sub' }, 'Analysis region'),
    el('div', { class: 'small muted' }, R ? `${Math.round(R.w)} × ${Math.round(R.h)} px from (${Math.round(R.x)}, ${Math.round(R.y)}). Everything outside is ignored.` : 'Whole image. Draw a region to leave out a scale bar, text or a frame around the image.'),
    el('div', { class: 'row' }, toolBtn('p-roi', R ? 'Redraw region' : 'Draw region', 'Drag a rectangle over the area to analyze (leave out the scale bar and labels).'),
      R ? button('Whole image', () => { p.roi = null; change(); emit('refresh'); }) : null),
    el('div', { class: 'sub' }, 'Particles are'),
    segmented([['auto', 'Auto'], ['dark', 'Dark'], ['bright', 'Bright']], () => p.polarity, (v) => { p.polarity = v; change(); flashMask(); }),
    live(el('div', { class: 'small muted' }), (n) => { n.textContent = (PS.res && p.polarity === 'auto' ? `Auto: particles look ${PS.res.dark ? 'dark' : 'bright'} in this image. ` : '') + 'Dark = bright-field TEM/STEM; Bright = dark-field, HAADF-STEM.'; }),
    el('div', { class: 'sub' }, 'Steps, applied in this order'),
    steps.length ? list : hint('No steps: the image is used as it is. Add steps below, in the order you would run them in ImageJ. Each step works on the result of the one before; nothing needs to be saved in between.'),
    add,
    toggle('Show the prepared image', () => p.show.processed, (v) => { p.show.processed = v; if (!v) PS.viewStep = null; change(true, !v && PS.viewStep == null ? false : true); }),
    PS.viewStep != null ? el('div', { class: 'small muted' }, `Showing the image after step ${PS.viewStep + 1}. Tap the eye again to show the final result.`) : null,
    hint('Measurements (size, gray values) always use the original pixels; these steps only help find the particles.'));
}
export function secThreshold() {
  const p = pset(), t = p.thr;
  const histCv = el('canvas', { class: 'pthist' });
  const drawH = () => {
    const R = PS.res; const w = histCv.clientWidth || 300, h = 56, k = devicePixelRatio || 1;
    histCv.width = w * k; histCv.height = h * k; const g = histCv.getContext('2d'); g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h);
    if (!R) return;
    const mx = Math.max(...R.hist.slice(1, 255)) || 1;
    g.fillStyle = '#8d919a';
    for (let i = 0; i < 256; i++) { const v = Math.min(1, Math.sqrt(R.hist[i] / mx)); g.fillRect(i / 256 * w, h - v * (h - 4), w / 256 + 0.5, v * (h - 4)); }
    if (!t.local.on && t.level != null) { const x = (t.level + 1) / 256 * w; g.fillStyle = 'rgba(255,60,60,0.25)'; g.fillRect(x, 0, w - x, h); g.fillStyle = '#ff4d4d'; g.fillRect(x - 1, 0, 2, h); }
  };
  const lvl = sliderRow({ label: 'Threshold level', min: 0, max: 254, step: 1, def: 128 }, () => t.level ?? 128, (v, f) => { t.level = v; t.method = 'Manual'; methodSel.value = 'Manual'; drawH(); PS.flashT = Date.now() + 1800; if (f) { change(); flashMask(); } });
  const methodSel = el('select', {}, ...METHODS.map((m) => el('option', { value: m }, m === 'Default' ? 'Default (ImageJ IsoData variant)' : m)));
  methodSel.value = t.method;
  methodSel.onchange = () => { t.method = methodSel.value; change(); flashMask(); };
  const localSel = el('select', {}, ...LOCAL.map((m) => el('option', { value: m }, m)));
  localSel.value = t.local.method;
  localSel.onchange = () => { t.local.method = localSel.value; change(); flashMask(); };
  const body = el('div', {});
  live(body, () => { drawH(); lvl.sync(); methodSel.value = t.method; });
  requestAnimationFrame(drawH);
  return rsection('3 · Threshold', 'p.thr', undefined,
    segmented([[0, 'Global'], [1, 'Local (adaptive)']], () => t.local.on ? 1 : 0, (v) => { t.local.on = !!+v; change(); flashMask(); emit('refresh'); }),
    !t.local.on ? el('label', { class: 'field' }, el('span', {}, 'Method (ImageJ names)'), methodSel) : null,
    !t.local.on ? histCv : null,
    !t.local.on ? lvl : null,
    t.local.on ? el('label', { class: 'field' }, el('span', {}, 'Local method'), localSel) : null,
    t.local.on ? sliderRow({ label: 'Window radius (px)', min: 2, max: 200, step: 1, def: 15 }, () => t.local.radius, (v, f) => { t.local.radius = v; if (f) { change(); flashMask(); } }) : null,
    t.local.on ? hint('Local thresholds handle uneven backgrounds. Make the radius larger than the biggest particle.') : null,
    toggle('Show threshold in red', () => p.show.mask, (v) => { p.show.mask = v; change(true, false); }),
    body);
}
export function secClean() {
  const p = pset(), o = p.ops;
  const step = (label, key, max = 6) => el('div', { class: 'stepper' }, el('span', {}, label),
    el('button', { class: 'btn', onclick: () => { o[key] = Math.max(0, (o[key] || 0) - 1); change(); flashMask(); emit('refresh'); } }, '−'),
    el('b', {}, String(o[key] || 0)),
    el('button', { class: 'btn', onclick: () => { o[key] = Math.min(max, (o[key] || 0) + 1); change(); flashMask(); emit('refresh'); } }, '+'));
  return rsection('4 · Clean up & separate', 'p.clean', undefined,
    toggle('Fill holes', () => o.fillHoles, (v) => { o.fillHoles = v; change(); }),
    toggle('Separate touching particles (watershed)', () => o.watershed, (v) => { o.watershed = v; change(); emit('refresh'); }),
    o.watershed ? sliderRow({ label: 'Watershed tolerance (px)', min: 0.1, max: 5, step: 0.1, def: 0.5, fmt: (v) => v.toFixed(1) }, () => o.wsTol, (v, f) => { o.wsTol = v; if (f) change(); }) : null,
    o.watershed ? hint('Higher tolerance = fewer splits. ImageJ uses 0.5.') : null,
    el('div', { class: 'steppers' }, step('Close', 'close'), step('Open', 'open'), step('Erode', 'erode'), step('Dilate', 'dilate')),
    sliderRow({ label: 'Ignore specks smaller than (px)', min: 1, max: 500, step: 1, def: 10 }, () => p.minPx, (v, f) => { p.minPx = v; if (f) change(); }),
    toggle('Exclude particles touching the edge', () => p.excludeEdges, (v) => { p.excludeEdges = v; change(true, false); }));
}
export function secShape() {
  const p = pset(), sh = SHAPES[p.shape] || SHAPES.sphere, lim = limits(p), u = uLabel();
  const setLim = (k, i, v) => { const cur = { ...limits(p) }; cur[k] = [...(cur[k] || [0, 1000])]; cur[k][i] = v; p.lim[p.shape] = { ...(p.lim[p.shape] || {}), [k]: cur[k] }; change(false, false); };
  const sizeIn = (key) => { const i = el('input', { type: 'number', step: 'any', min: 0, value: p.size[key] ?? '', placeholder: key === 'min' ? 'none' : 'none' }); i.onchange = () => { p.size[key] = i.value === '' ? null : +i.value; change(true, false); }; return i; };
  const areaIn = (key) => { const i = el('input', { type: 'number', step: 'any', min: 0, value: p.areaLim?.[key] ?? '', placeholder: key === 'min' ? '0' : 'Infinity' }); i.onchange = () => { p.areaLim = { ...(p.areaLim || {}), [key]: i.value === '' ? null : +i.value }; change(true, false); }; return i; };
  const msel = el('select', {}, ...Object.entries(MEASURES).map(([k, v]) => el('option', { value: k }, v)));
  msel.value = p.sizeMeasure || 'ecd'; msel.onchange = () => { p.sizeMeasure = msel.value; change(true, false); };
  return rsection('5 · Shape & size', 'p.shape', undefined,
    el('div', { class: 'chips' }, ...Object.entries(SHAPES).map(([k, s]) => el('button', { class: 'chip' + (p.shape === k ? ' on' : ''), onclick: () => { p.shape = k; change(true, false); emit('refresh'); } }, s.label))),
    hint(sh.desc),
    p.shape === 'custom' ? el('label', { class: 'field' }, el('span', {}, 'Size measure'), msel) : null,
    lim.circ ? rangeRow('Circularity 4π·A/P²', 0, 1, 0.01, lim.circ, (i, v) => setLim('circ', i, v)) : null,
    lim.ar ? rangeRow('Aspect ratio (major/minor)', 1, p.shape === 'rod' ? 20 : 5, 0.01, [lim.ar[0], Math.min(lim.ar[1], p.shape === 'rod' ? 20 : 5)], (i, v) => setLim('ar', i, i === 1 && v >= (p.shape === 'rod' ? 20 : 5) ? 1000 : v)) : null,
    lim.sol ? sliderRow({ label: 'Solidity at least', min: 0, max: 1, step: 0.01, def: (sh.lim.sol || [0])[0], fmt: (v) => v.toFixed(2) }, () => lim.sol[0], (v, f) => { setLim('sol', 0, v); if (f) commit(); }) : null,
    p.lim[p.shape] ? el('div', { class: 'row-end' }, button('Default limits', () => { delete p.lim[p.shape]; change(true, false); emit('refresh'); })) : null,
    el('div', { class: 'sub' }, `Size limits (${u})`),
    el('div', { class: 'numrow' }, el('label', { class: 'numf' }, 'Minimum', sizeIn('min')), el('label', { class: 'numf' }, 'Maximum', sizeIn('max'))),
    el('div', { class: 'sub' }, `Area limits (${u}²) — like ImageJ “Size”`),
    el('div', { class: 'numrow' }, el('label', { class: 'numf' }, 'Minimum', areaIn('min')), el('label', { class: 'numf' }, 'Maximum', areaIn('max'))),
    toggle('Show excluded particles (red)', () => p.show.excluded, (v) => { p.show.excluded = v; change(true, false); }));
}
function rangeRow(label, min, max, step, val, set) {
  const lo = sliderRow({ label: label + ' — min', min, max, step, def: val[0], fmt: (v) => v.toFixed(2) }, () => val[0], (v, f) => { val[0] = v; set(0, v); if (f) commit(); });
  const hi = sliderRow({ label: label + ' — max', min, max, step, def: val[1], fmt: (v) => v >= max ? 'no limit' : v.toFixed(2) }, () => val[1], (v, f) => { val[1] = v; set(1, v); if (f) commit(); });
  return el('div', {}, lo, hi);
}
export function secCorrect() {
  const p = pset(), e = p.edits;
  return rsection('6 · Correct by hand', 'p.fix', undefined,
    el('div', { class: 'row' },
      toolBtn('p-toggle', 'Include / exclude', 'Tap a particle to exclude it (or include an excluded one).'),
      toolBtn('p-cut', 'Split', 'Draw a line across touching particles to cut them apart.'),
      toolBtn('p-add', 'Add outline', 'Draw around a particle that was missed.')),
    el('div', { class: 'small muted' }, `${e.toggles.length} include/exclude · ${e.cuts.length} cut(s) · ${e.adds.length} added outline(s)`),
    el('div', { class: 'row' },
      button('Undo last', () => { const last = e._last || (e.toggles.length ? 'toggles' : e.cuts.length ? 'cuts' : 'adds'); if (!e[last]?.length) return; e[last].pop(); e._last = null; change(true, last !== 'toggles'); emit('refresh'); }),
      ),
    hint('Tip: with no tool selected, tap a particle to see its measurements.'));
}
export function secView() {
  const p = pset(), s = p.show;
  return rsection('Display', 'p.view', undefined,
    toggle('Outlines', () => s.outlines, (v) => { s.outlines = v; change(true, false); }),
    toggle('Particle numbers', () => s.numbers, (v) => { s.numbers = v; change(true, false); }),
    toggle('Excluded particles (red)', () => s.excluded, (v) => { s.excluded = v; change(true, false); }),
    toggle('Threshold in red', () => s.mask, (v) => { s.mask = v; change(true, false); }),
    toggle('Prepared image', () => s.processed, (v) => { s.processed = v; change(true, false); }));
}
export function secResults() {
  return section('7 · Results',
    el('div', { class: 'row' }, button('Results table…', () => resultsDialog(), 'primary'), button('Save CSV', () => saveCSV()), button('Save summary', () => saveSummaryCSV()), button('Save image', () => saveImage())),
    el('div', { class: 'row' }, button('Save ROIs (ImageJ .zip)', () => saveROIs(true)), button('Save report', () => saveReport())),
    el('div', { class: 'row' }, button('Add to dataset', () => addToDataset()), button('Dataset…', () => datasetDialog())),
    hint('Dataset: combine particles from several images (each with its own scale) to reach a few hundred particles.'));
}
export function secFFT() {
  const p = pset();
  const wrap = el('div', {});
  live(wrap, (n) => {
    n.innerHTML = '';
    const F = PS.fft;
    if (!F) { n.append(hint('Drag a square over a crystalline area (lattice fringes). Its FFT shows spots; tap a spot to get its d-spacing.')); return; }
    const cv = el('canvas', { class: 'fftcv' });
    const size = 260; cv.width = F.N; cv.height = F.N;
    const g = cv.getContext('2d'), id = g.createImageData(F.N, F.N);
    for (let i = 0; i < F.img.length; i++) { const v = F.img[i]; id.data[i * 4] = v; id.data[i * 4 + 1] = v; id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; }
    g.putImageData(id, 0, 0);
    const c = F.N / 2;
    const mark = (x, y, col, r) => { g.strokeStyle = col; g.lineWidth = Math.max(1, F.N / size * 1.5); g.beginPath(); g.arc(x + 0.5, y + 0.5, r * F.N / size, 0, 7); g.stroke(); };
    F.peaks.slice(0, 6).forEach((pk) => { mark(pk.x, pk.y, '#4dabff', 7); mark(2 * c - pk.x, 2 * c - pk.y, '#4dabff', 7); });
    if (PS.fftSel) { mark(PS.fftSel.x, PS.fftSel.y, '#ffd23f', 9); mark(2 * c - PS.fftSel.x, 2 * c - PS.fftSel.y, '#ffd23f', 9); }
    cv.style.width = '100%'; cv.style.maxWidth = size + 'px';
    cv.onclick = (ev) => {
      const r = cv.getBoundingClientRect(); let x = (ev.clientX - r.left) / r.width * F.N, y = (ev.clientY - r.top) / r.height * F.N;
      // snap to the brightest pixel nearby
      let bx = Math.round(x), by = Math.round(y), bv = -1; const rad = Math.max(2, Math.round(F.N / 128));
      for (let j = -rad; j <= rad; j++) for (let i = -rad; i <= rad; i++) { const xx = Math.round(x) + i, yy = Math.round(y) + j; if (xx < 0 || yy < 0 || xx >= F.N || yy >= F.N) continue; const v = F.img[yy * F.N + xx]; if (v > bv) { bv = v; bx = xx; by = yy; } }
      // sub-pixel centroid on the magnitude
      let mn = Infinity; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) mn = Math.min(mn, F.mag[Math.min(F.N - 1, Math.max(0, by + j)) * F.N + Math.min(F.N - 1, Math.max(0, bx + i))]);
      let sw = 0, sx = 0, sy = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const w = F.mag[Math.min(F.N - 1, Math.max(0, by + j)) * F.N + Math.min(F.N - 1, Math.max(0, bx + i))] - mn; sw += w; sx += w * i; sy += w * j; }
      PS.fftSel = { x: bx + (sw ? sx / sw : 0), y: by + (sw ? sy / sw : 0) }; liveUpdate();
    };
    const dsp = (x, y) => { const r = Math.hypot(x - c, y - c); if (r < 0.5) return null; const dpx = F.N / r; return { dpx, ang: ((Math.atan2(-(y - c), x - c) * 180 / Math.PI) + 360) % 180 }; };
    const fmtD = (d) => p.scale ? `${fmtNum(d.dpx * p.scale.nmPerPx, 4)} nm (${fmtNum(d.dpx * p.scale.nmPerPx * 10, 4)} Å)` : `${fmtNum(d.dpx, 4)} px`;
    n.append(el('div', { class: 'center' }, cv));
    if (PS.fftSel) { const d = dsp(PS.fftSel.x, PS.fftSel.y); if (d) n.append(el('div', { class: 'readout' }, `Selected spot: d = ${fmtD(d)}\nDirection of plane normal: ${d.ang.toFixed(1)}°`)); }
    const rows = F.peaks.slice(0, 6).map((pk, i) => { const d = dsp(pk.x, pk.y); return `${i + 1}. d = ${fmtD(d)}  ·  ${d.ang.toFixed(1)}°`; });
    n.append(el('div', { class: 'readout' }, `Strongest spots (FFT ${F.N}×${F.N} px, Hann window):\n` + (rows.join('\n') || 'none found')));
    if (!p.scale) n.append(hint('Set the scale (step 1) to get d-spacings in nm and Å.'));
  });
  return rsection('HRTEM · FFT lattice spacing', 'p.fft', undefined, el('div', { class: 'row' }, toolBtn('p-fft', 'Select area for FFT', 'Drag a square over lattice fringes.')), wrap);
}
export function secProfile() {
  const p = pset();
  const wrap = el('div', {});
  live(wrap, (n) => {
    n.innerHTML = '';
    const P = PS.profile;
    if (!P) { n.append(hint('Draw a line across lattice fringes or a particle to plot the intensity along it.')); return; }
    const L = lenK(), u = uLabel();
    const cv = el('canvas', { class: 'profcv' });
    const draw = () => {
      const w = cv.clientWidth || 300, h = 120, k = devicePixelRatio || 1;
      cv.width = w * k; cv.height = h * k; const g = cv.getContext('2d'); g.setTransform(k, 0, 0, k, 0, 0);
      g.fillStyle = '#101114'; g.fillRect(0, 0, w, h);
      const v = P.v; let mn = Infinity, mx = -Infinity; for (const a of v) { mn = Math.min(mn, a); mx = Math.max(mx, a); }
      const X = (i) => 4 + i / (v.length - 1) * (w - 8), Y = (a) => h - 6 - (a - mn) / (mx - mn || 1) * (h - 12);
      g.strokeStyle = '#4dabff'; g.lineWidth = 1.5; g.beginPath(); v.forEach((a, i) => (i ? g.lineTo(X(i), Y(a)) : g.moveTo(X(i), Y(a)))); g.stroke();
      g.fillStyle = '#ffd23f';
      for (const c of PS.profCur) { g.fillRect(X(c) - 1, 0, 2, h); }
    };
    cv.onclick = (ev) => {
      const r = cv.getBoundingClientRect(); const i = Math.round((ev.clientX - r.left - 4) / (r.width - 8) * (P.v.length - 1));
      if (PS.profCur.length >= 2) PS.profCur = []; PS.profCur.push(Math.max(0, Math.min(P.v.length - 1, i))); liveUpdate();
    };
    const step = P.length / (P.v.length - 1);
    const fr = el('input', { type: 'number', min: 1, step: 1, value: PS.profFr || '', placeholder: 'fringes' });
    const out = el('div', { class: 'readout' });
    const upd = () => {
      const lines = [`Length ${fmtNum(P.length * L)} ${u} · ${P.v.length} points`];
      if (P.period) lines.push(`Main period (auto): ${fmtNum(P.period * L)} ${u}` + (p.scale ? ` (${fmtNum(P.period * p.scale.nmPerPx * 10)} Å)` : ''));
      if (PS.profCur.length === 2) {
        const d = Math.abs(PS.profCur[1] - PS.profCur[0]) * step * L;
        lines.push(`Between cursors: ${fmtNum(d)} ${u}`);
        if (+fr.value > 0) lines.push(`÷ ${fr.value} fringes = ${fmtNum(d / +fr.value)} ${u}` + (p.scale ? ` (${fmtNum(d / +fr.value / L * p.scale.nmPerPx * 10)} Å)` : ''));
      } else lines.push('Tap the plot twice to place two cursors.');
      out.textContent = lines.join('\n');
    };
    fr.oninput = () => { PS.profFr = fr.value; upd(); };
    n.append(cv, el('div', { class: 'row' }, el('span', { class: 'small muted' }, 'Fringes between cursors'), fr), out);
    requestAnimationFrame(draw); upd();
  });
  return rsection('Line profile', 'p.profile', undefined,
    el('div', { class: 'row' }, toolBtn('p-profile', 'Draw line', 'Drag a line across the fringes or particle.')),
    sliderRow({ label: 'Line width (px, averaged)', min: 1, max: 30, step: 1, def: 1 }, () => p.profWidth, (v, f) => { p.profWidth = v; if (f && PS.profLine) doProfile(PS.profLine.a, PS.profLine.b); }),
    wrap);
}
export function tabParticles() {
  activate();
  return el('div', {}, summaryBox(), secPresets(), secScale(), secPrepare(), secThreshold(), secClean(), secShape(), secCorrect(), secResults(), secView(), secFFT(), secProfile(),
    hint('Formulas follow ImageJ (Analyze Particles): Circularity = 4π·Area/Perimeter², AR = Major/Minor, Round = 4·Area/(π·Major²), Solidity = Area/Convex area.'));
}

// ---------------------------------------------------------------- overlay
export function drawParticlesOverlay(g, m) {
  if (!A.img) return;
  const p = pset(), R = PS.res, W = A.engine.W, H = A.engine.H;
  const k = m.scale * m.G.outW / W;
  const dpr = window.devicePixelRatio || 1;
  // previews cover the analysis region (R.roi = [x, y, w, h] in image pixels)
  const rx = R ? m.offX + R.roi[0] * k : 0, ry = R ? m.offY + R.roi[1] * k : 0, rw = R ? R.roi[2] * k : 0, rh = R ? R.roi[3] * k : 0;
  if (R && p.show.processed) {
    if (!PS.procCv) PS.procCv = grayCanvas(R.procPrev, R.pw, R.ph, null);
    g.imageSmoothingEnabled = !sharpPixels(); g.drawImage(PS.procCv, rx, ry, rw, rh); g.imageSmoothingEnabled = true;
  }
  if (R && (p.show.mask || Date.now() < PS.flashT)) {
    if (!PS.maskCv) PS.maskCv = grayCanvas(R.maskPrev, R.mw, R.mh, [255, 50, 50]);
    g.imageSmoothingEnabled = false; g.drawImage(PS.maskCv, rx, ry, rw, rh); g.imageSmoothingEnabled = true;
  }
  if (p.roi && !(PS.drag && PS.drag.type === 'p-roi')) {
    const x0 = m.offX + p.roi.x * k, y0 = m.offY + p.roi.y * k, w0 = p.roi.w * k, h0 = p.roi.h * k;
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect(m.offX, m.offY, W * k, y0 - m.offY); g.fillRect(m.offX, y0 + h0, W * k, m.offY + H * k - y0 - h0);
    g.fillRect(m.offX, y0, x0 - m.offX, h0); g.fillRect(x0 + w0, y0, m.offX + W * k - x0 - w0, h0);
    g.strokeStyle = '#ffd23f'; g.lineWidth = 1.5; g.setLineDash([6, 4]); g.strokeRect(x0, y0, w0, h0); g.setLineDash([]);
  }
  if (R && PS.parts && (p.show.outlines || p.show.excluded)) {
    if (!PS.paths) {
      const inc = new Path2D(), exc = new Path2D();
      PS.parts.forEach((P, idx) => {
        const a = R.offs[idx], b = R.offs[idx + 1], v = R.verts, path = P.inc ? inc : exc;
        path.moveTo(v[a], v[a + 1]); for (let i = a + 2; i < b; i += 2) path.lineTo(v[i], v[i + 1]); path.closePath();
      });
      PS.paths = { inc, exc };
    }
    g.save();
    g.setTransform(dpr * k, 0, 0, dpr * k, dpr * m.offX, dpr * m.offY);
    if (p.show.excluded) { g.strokeStyle = 'rgba(255,80,80,0.9)'; g.lineWidth = 1.3 / k; g.setLineDash([3 / k, 3 / k]); g.stroke(PS.paths.exc); g.setLineDash([]); }
    if (p.show.outlines) { g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 3 / k; g.stroke(PS.paths.inc); g.strokeStyle = '#39e6ff'; g.lineWidth = 1.5 / k; g.stroke(PS.paths.inc); }
    if (PS.sel >= 0 && PS.parts[PS.sel]) {
      const a = R.offs[PS.sel], b = R.offs[PS.sel + 1], v = R.verts, sp = new Path2D();
      sp.moveTo(v[a], v[a + 1]); for (let i = a + 2; i < b; i += 2) sp.lineTo(v[i], v[i + 1]); sp.closePath();
      g.strokeStyle = '#ffd23f'; g.lineWidth = 2.5 / k; g.stroke(sp);
    }
    g.restore();
    if (p.show.numbers) {
      g.textAlign = 'center'; g.textBaseline = 'middle';
      PS.parts.forEach((P, idx) => {
        if (!P.inc && !p.show.excluded) return;
        const fsz = Math.min(12, Math.max(7, P.ecd * k * 0.55));
        if (P.ecd * k < 5) return;
        g.font = `600 ${fsz}px system-ui, sans-serif`;
        const x = m.offX + P.q[8] * k, y = m.offY + P.q[9] * k;
        if (x < -20 || y < -20 || x > m.vw + 20 || y > m.vh + 20) return;
        g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.75)'; g.strokeText(String(idx + 1), x, y);
        g.fillStyle = P.inc ? '#fff' : '#ffb0b0'; g.fillText(String(idx + 1), x, y);
      });
    }
  }
  // tool previews
  const d = PS.drag;
  const S = (x, y) => [m.offX + x * k, m.offY + y * k];
  if (d && d.pts.length) {
    g.lineWidth = 2; g.strokeStyle = d.type === 'p-cut' ? '#ff5a5a' : d.type === 'p-add' ? '#5ce1a0' : '#ffd23f';
    if (d.type === 'p-roi') {
      const a = d.pts[0], b = d.pts[d.pts.length - 1], [x0, y0] = S(Math.min(a[0], b[0]), Math.min(a[1], b[1])), [x1, y1] = S(Math.max(a[0], b[0]), Math.max(a[1], b[1]));
      g.strokeStyle = '#ffd23f'; g.setLineDash([6, 4]); g.strokeRect(x0, y0, x1 - x0, y1 - y0); g.setLineDash([]);
    } else if (d.type === 'p-fft') {
      const [a, b] = fftBox(d.pts[0], d.pts[d.pts.length - 1]);
      const [x0, y0] = S(a[0], a[1]), [x1, y1] = S(b[0], b[1]);
      g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    } else {
      g.beginPath(); d.pts.forEach((q, i) => { const [x, y] = S(q[0], q[1]); i ? g.lineTo(x, y) : g.moveTo(x, y); }); if (d.type === 'p-add') g.closePath(); g.stroke();
    }
  }
  if (PS.profLine && A.tab === 'particles' && !d) {
    const [x0, y0] = S(...PS.profLine.a), [x1, y1] = S(...PS.profLine.b);
    g.strokeStyle = '#ffd23f'; g.lineWidth = 1.5; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.setLineDash([]);
  }
  if (PS.fft && !d) {
    const [x0, y0] = S(PS.fft.x0, PS.fft.y0), [x1, y1] = S(PS.fft.x0 + PS.fft.N, PS.fft.y0 + PS.fft.N);
    g.strokeStyle = 'rgba(77,171,255,0.9)'; g.lineWidth = 1.5; g.setLineDash([5, 4]); g.strokeRect(x0, y0, x1 - x0, y1 - y0); g.setLineDash([]);
  }
  if (p.scale && p.scale.bar && !d) {
    const [x0, y0] = S(...p.scale.bar[0]), [x1, y1] = S(...p.scale.bar[1]);
    if (A.tool === 'p-scale') { g.strokeStyle = '#ffd23f'; g.lineWidth = 2; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
  }
}
function grayCanvas(arr, w, h, tint) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), id = g.createImageData(w, h);
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (tint) { id.data[i * 4] = tint[0]; id.data[i * 4 + 1] = tint[1]; id.data[i * 4 + 2] = tint[2]; id.data[i * 4 + 3] = v * 0.5; }
    else { id.data[i * 4] = v; id.data[i * 4 + 1] = v; id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; }
  }
  g.putImageData(id, 0, 0);
  return c;
}
function fftBox(a, b) {
  const W = A.engine.W, H = A.engine.H;
  const side = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
  let N = 64; while (N * 2 <= Math.min(side, 1024, W, H)) N *= 2;
  const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
  const x0 = Math.max(0, Math.min(W - N, Math.round(cx - N / 2))), y0 = Math.max(0, Math.min(H - N, Math.round(cy - N / 2)));
  return [[x0, y0], [x0 + N, y0 + N], N];
}

// ---------------------------------------------------------------- tools on the photo
function toImg(e) {
  const m = viewMetrics(), vp = document.getElementById('viewport').getBoundingClientRect();
  const k = m.scale * m.G.outW / A.engine.W;
  return [(e.clientX - vp.left - m.offX) / k, (e.clientY - vp.top - m.offY) / k];
}
export function particlesDown(e) {
  const t = A.tool;
  if (!t || !t.startsWith('p-')) return null;
  const p = pset();
  if (t === 'p-toggle') return { up: (ev, tap) => { if (!tap) return; const [x, y] = toImg(ev); const k = particleAt(x, y); if (k < 0) { toast('No particle there.'); return; }
    const P = PS.parts[k], R = PS.res;
    p.edits.toggles = p.edits.toggles.filter((tg) => particleAt(tg.x, tg.y, R) !== k);
    p.edits.toggles.push({ x: +x.toFixed(1), y: +y.toFixed(1), inc: !P.inc }); p.edits._last = 'toggles';
    change(true, false); toast(`#${k + 1} ${!P.inc ? 'included' : 'excluded'}`, 1500); } };
  PS.drag = { type: t, pts: [toImg(e)] };
  const free = t === 'p-cut' || t === 'p-add';
  return {
    move: (ev) => { const q = toImg(ev); if (free) { const l = PS.drag.pts[PS.drag.pts.length - 1]; if (Math.hypot(q[0] - l[0], q[1] - l[1]) * viewMetrics().scale > 3) PS.drag.pts.push(q); } else PS.drag.pts[1] = q; emit('overlay'); },
    cancel: () => { PS.drag = null; emit('overlay'); },
    up: async () => {
      const d = PS.drag; PS.drag = null; emit('overlay');
      if (!d || d.pts.length < 2) return;
      const a = d.pts[0], b = d.pts[d.pts.length - 1];
      const r1 = (v) => Math.round(v * 10) / 10;
      if (t === 'p-roi') {
        const W = A.engine.W, H = A.engine.H, cl = (v, mx) => Math.max(0, Math.min(mx, v));
        const x0 = cl(Math.min(a[0], b[0]), W), y0 = cl(Math.min(a[1], b[1]), H), x1 = cl(Math.max(a[0], b[0]), W), y1 = cl(Math.max(a[1], b[1]), H);
        if (x1 - x0 < 16 || y1 - y0 < 16) { toast('Region too small. Drag a larger rectangle.'); return; }
        p.roi = { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) };
        A.tool = null; change(); emit('refresh');
        return;
      }
      if (t === 'p-cut') { p.edits.cuts.push(d.pts.flatMap((q) => [r1(q[0]), r1(q[1])])); p.edits._last = 'cuts'; change(); emit('refresh'); }
      else if (t === 'p-add') { if (d.pts.length < 3) return; p.edits.adds.push(d.pts.flatMap((q) => [r1(q[0]), r1(q[1])])); p.edits._last = 'adds'; change(); emit('refresh'); }
      else if (t === 'p-scale') await scaleFromLine(a, b);
      else if (t === 'p-profile') { await doProfile(a, b); }
      else if (t === 'p-fft') {
        const [c0, , N] = fftBox(a, b);
        try { await ensureImage(); const r = await call({ cmd: 'fft', x0: c0[0], y0: c0[1], N }); PS.fft = { ...r, x0: c0[0], y0: c0[1] }; PS.fftSel = null; liveUpdate(); emit('overlay'); }
        catch (err) { toast('FFT failed: ' + err.message); }
      }
    },
  };
}
async function doProfile(a, b) {
  try { await ensureImage(); PS.profLine = { a, b }; PS.profile = await call({ cmd: 'profile', a, b, width: pset().profWidth || 1 }); PS.profCur = []; liveUpdate(); emit('overlay'); }
  catch (err) { toast('Profile failed: ' + err.message); }
}
async function scaleFromLine(a, b) {
  const p = pset();
  let pa = a, pb = b, snapped = false;
  try { await ensureImage(); const s = await call({ cmd: 'scalebar', a, b }); if (s) { pa = s.a; pb = s.b; snapped = true; } } catch {}
  const px = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
  if (px < 3) return;
  p.scale = { ...(p.scale || {}), bar: [pa, pb] }; emit('overlay');
  const r = await ask(`Scale bar: ${px.toFixed(1)} px${snapped ? ' (snapped to the bar)' : ''}`, [{ label: 'Length of the scale bar', value: p._lastBar || '', type: 'number' }, { label: 'Unit', options: ['nm', 'µm', 'Å', 'pm'], value: p.unit === 'Å' ? 'Å' : p.unit }]);
  if (!r || !(+r[0] > 0)) { if (p.scale && !p.scale.nmPerPx) p.scale = null; emit('overlay'); return; }
  p._lastBar = r[0];
  p.scale = { nmPerPx: +r[0] * UNITS[r[1]] / px, src: 'scale bar', note: `${r[0]} ${r[1]} = ${px.toFixed(1)} px`, bar: [pa, pb] };
  A.tool = null; change(true, false); emit('refresh');
  toast(`Scale set: 1 px = ${fmtNum(p.scale.nmPerPx)} nm`);
}
// Tap with no tool: show that particle's numbers.
export function particlesTap(e) {
  if (!PS.parts) return;
  const [x, y] = toImg(e); const k = particleAt(x, y);
  PS.sel = k; emit('overlay');
  if (k < 0) return;
  const P = PS.parts[k], u = uLabel(), L = lenK(), sh = SHAPES[pset().shape] || SHAPES.sphere;
  toast(`#${k + 1} · ${sh.sizeName} ${fmtNum(P.size)} ${u} · Circ ${fx(P.circ)} · AR ${fx(P.ar)} · Solidity ${fx(P.sol)} · Area ${fmtNum(P.q[0] * L * L)} ${u}²` + (P.inc ? '' : ` · excluded: ${P.manual || P.reason}`), 5000);
}

// ---------------------------------------------------------------- results
function grayFull(v) { const b = A.img?.info?.bits; const mx = b && b <= 16 && A.img.info.sampleFormat !== 'float' ? 2 ** b - 1 : 1; return v * mx; }
function columns() {
  const u = uLabel(), sh = SHAPES[pset().shape] || SHAPES.sphere, L = lenK();
  return [
    ['#', (o) => o.i + 1], ['Included', (o) => (o.inc ? 'yes' : 'no')], ['Reason', (o) => o.inc ? (o.manual || '') : (o.manual || o.reason)],
    [`${sh.sizeName} (${u})`, (o) => o.size], [`ECD (${u})`, (o) => o.ecd * L], [`Area (${u}²)`, (o) => o.q[0] * L * L], [`Perimeter (${u})`, (o) => o.q[1] * L],
    [`Feret (${u})`, (o) => o.q[2] * L], [`MinFeret (${u})`, (o) => o.q[3] * L], ['FeretAngle (°)', (o) => o.q[4]],
    [`Major (${u})`, (o) => o.q[5] * L], [`Minor (${u})`, (o) => o.q[6] * L], ['Angle (°)', (o) => o.q[7]],
    ['Circ.', (o) => o.circ], ['AR', (o) => o.ar], ['Round', (o) => o.round], ['Solidity', (o) => o.sol],
    [`X (${u})`, (o) => o.q[8] * L], [`Y (${u})`, (o) => o.q[9] * L], [`BX (${u})`, (o) => o.q[10] * L], [`BY (${u})`, (o) => o.q[11] * L], [`Width (${u})`, (o) => o.q[12] * L], [`Height (${u})`, (o) => o.q[13] * L],
    ['Mean gray', (o) => grayFull(o.q[15])], ['Min gray', (o) => grayFull(o.q[16])], ['Max gray', (o) => grayFull(o.q[17])], ['StdDev gray', (o) => grayFull(o.q[18])],
    [`NND (${u})`, (o) => o.nnd], [`Edge gap (${u})`, (o) => o.gap], ...(measureOf(pset()) === 'octa' ? [['View', (o) => o.view]] : []),
    ...(measureOf(pset()) === 'feret' ? [[`Width (MinFeret, ${u})`, (o) => o.q[3] * L]] : []),
  ];
}
const BASIC = [0, 1, 2, 3, 4, 5, 7, 8, 13, 14, 15, 16, 27];
function fmtCell(v) { return typeof v === 'number' ? (Number.isInteger(v) ? String(v) : fmtNum(v, 5)) : (v ?? ''); }
function csvText(parts) {
  const cols = columns();
  const esc = (s) => /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  return [cols.map((c) => esc(c[0])).join(','), ...parts.map((o) => cols.map((c) => esc(fmtCell(c[1](o)))).join(','))].join('\n');
}
function baseName() { return (A.img?.name || 'image').replace(/\.[^.]+$/, ''); }
export function saveCSV(onlyIncluded = false) { if (!PS.parts) return; saveBlob(new Blob([csvText(onlyIncluded ? included() : PS.parts)], { type: 'text/csv' }), baseName() + '-particles.csv'); }
function summaryLines() {
  const p = pset(), u = uLabel(), sh = SHAPES[p.shape] || SHAPES.sphere, inc = included();
  const s = stats(inc.map((P) => P.size)), nn = stats(inc.map((P) => P.nnd).filter((v) => v != null)), gp = stats(inc.map((P) => P.gap).filter((v) => v != null));
  const l = [`Particles: ${inc.length} included of ${PS.parts.length} found`];
  if (s) {
    l.push(`${sh.sizeName} (${u}): mean ${fmtNum(s.mean)} ± ${fmtNum(s.sd)} (SD) · SEM ${fmtNum(s.sem)} · median ${fmtNum(s.median)} · min ${fmtNum(s.min)} · max ${fmtNum(s.max)}`);
    l.push(`Dispersity (SD/mean): ${fx(s.cv, 1)} %`);
    l.push(`Gaussian fit: μ = ${fmtNum(s.mean)}, σ = ${fmtNum(s.sd)} ${u}`);
    l.push(`Log-normal fit: geometric mean ${fmtNum(s.gmean)} ${u}, geometric SD ×${fmtNum(s.gsd)} (σ_ln = ${fmtNum(s.sg)}), mean ${fmtNum(s.lnMean)}, mode ${fmtNum(s.lnMode)}`);
    const c = stats(inc.map((P) => P.circ)), ar = stats(inc.map((P) => P.ar));
    l.push(`Circularity ${fx(c.mean, 3)} ± ${fx(c.sd, 3)} · Aspect ratio ${fx(ar.mean, 3)} ± ${fx(ar.sd, 3)}`);
  }
  if (nn) l.push(`Nearest-neighbour distance (centre to centre): ${fmtNum(nn.mean)} ± ${fmtNum(nn.sd)} ${u}` + (gp ? ` · edge-to-edge gap ${fmtNum(gp.mean)} ± ${fmtNum(gp.sd)} ${u}` : ''));
  return l;
}
export function reportText() {
  const p = pset(), R = PS.res, sh = SHAPES[p.shape] || SHAPES.sphere, lim = limits(p);
  const L = [`Photo Studio ${APP_VERSION} — particle analysis report`, `Date: ${new Date().toISOString()}`,
    `Image: ${A.img.name} (${A.engine.W}×${A.engine.H} px, ${A.img.info?.bits || '?'}-bit${A.img.info?.downscaled ? `, reduced ${A.img.info.downscaled}× on this device` : ''})`,
    `Scale: ${p.scale ? `1 px = ${fmtNum(p.scale.nmPerPx, 6)} nm (from ${p.scale.src}${p.scale.note ? ': ' + p.scale.note : ''})` : 'none (pixels)'}`, '',
    'Settings' + (p.preset ? ` (preset: ${p.preset})` : ''),
    `  Particles: ${p.polarity === 'auto' ? `auto (${R?.dark ? 'dark' : 'bright'})` : p.polarity}`,
    `  Analysis region: ${p.roi ? `${p.roi.w} × ${p.roi.h} px from (${p.roi.x}, ${p.roi.y})` : 'whole image'}`,
    `  Preparation steps: ${p.steps.filter((st) => st.on !== false).map((st, i) => `${i + 1}) ${stepText(st)}`).join('; ') || 'none'}`,
    `  Threshold: ${p.thr.local.on ? `local ${p.thr.local.method}, radius ${p.thr.local.radius} px` : `${R?.method || p.thr.method}, level ${p.thr.level} of 255 (histogram of the prepared image)`}`,
    `  Binary: fill holes ${p.ops.fillHoles ? 'on' : 'off'}, close ${p.ops.close}, open ${p.ops.open}, erode ${p.ops.erode}, dilate ${p.ops.dilate}, watershed ${p.ops.watershed ? `on (tolerance ${p.ops.wsTol} px)` : 'off'}`,
    `  Ignore specks < ${p.minPx} px · exclude edge particles: ${p.excludeEdges ? 'yes' : 'no'}`,
    `  Shape: ${sh.label} — ${sh.desc}`,
    `  Shape limits: ${Object.entries(lim).map(([k, v]) => `${{ circ: 'circularity', ar: 'aspect ratio', sol: 'solidity' }[k]} ${v[0]}–${v[1] >= 1000 ? '∞' : v[1]}`).join(', ') || 'none'}`,
    `  Size limits (${uLabel()}): ${p.size.min ?? '–'} to ${p.size.max ?? '–'} · area limits (${uLabel()}²): ${p.areaLim?.min ?? 0} to ${p.areaLim?.max ?? 'Infinity'}`,
    `  Hand corrections: ${p.edits.toggles.length} include/exclude, ${p.edits.cuts.length} cuts, ${p.edits.adds.length} added outlines`, '',
    'Summary', ...summaryLines().map((s) => '  ' + s), '',
    'Definitions (as in ImageJ): ECD = 2√(Area/π); Circularity = 4π·Area/Perimeter² (traced perimeter with corner correction);',
    '  Feret/MinFeret = largest/smallest caliper of the convex hull; Major/Minor = axes of the ellipse with the same second moments and area;',
    '  AR = Major/Minor; Round = 4·Area/(π·Major²); Solidity = Area/Convex area; NND = nearest included particle (centre to centre).'];
  return L.join('\n');
}
export function saveReport() { if (!PS.parts) return; saveBlob(new Blob([reportText()], { type: 'text/plain' }), baseName() + '-particle-report.txt'); }
export async function saveImage() {
  if (!PS.parts) return;
  const W = A.engine.W, H = A.engine.H, f = Math.max(1, Math.ceil(Math.sqrt(W * H / 16e6)));
  const w = Math.round(W / f), h = Math.round(H / f);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), id = g.createImageData(w, h), T = halfTable(), cpu = A.engine.cpu;
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < W * H; i += 7) { const v = T[cpu[i * 3]]; if (v < mn) mn = v; if (v > mx) mx = v; }
  const k = 255 / (mx - mn || 1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const j = ((y * f) * W + x * f) * 3, o = (y * w + x) * 4; for (let ch = 0; ch < 3; ch++) id.data[o + ch] = (T[cpu[j + ch]] - mn) * k; id.data[o + 3] = 255; }
  g.putImageData(id, 0, 0);
  const R = PS.res, lw = Math.max(1.5, Math.max(w, h) / 1500);
  g.save(); g.scale(1 / f, 1 / f);
  PS.parts.forEach((P, idx) => {
    if (!P.inc && !pset().show.excluded) return;
    const a = R.offs[idx], b = R.offs[idx + 1], v = R.verts;
    g.beginPath(); g.moveTo(v[a], v[a + 1]); for (let i = a + 2; i < b; i += 2) g.lineTo(v[i], v[i + 1]); g.closePath();
    g.lineWidth = lw * f; g.strokeStyle = P.inc ? '#00e5ff' : 'rgba(255,70,70,0.9)'; g.stroke();
  });
  g.restore();
  const fs = Math.max(10, Math.round(Math.max(w, h) / 120));
  g.font = `600 ${fs}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  PS.parts.forEach((P, idx) => { if (!P.inc) return; const x = P.q[8] / f, y = P.q[9] / f; g.lineWidth = fs / 4; g.strokeStyle = 'rgba(0,0,0,0.8)'; g.strokeText(idx + 1, x, y); g.fillStyle = '#fff'; g.fillText(idx + 1, x, y); });
  const p = pset();
  if (p.scale) {
    const u = uLabel(), L = lenK(), target = w * 0.2 / f * L, pw = Math.pow(10, Math.floor(Math.log10(target))), nice = [1, 2, 5, 10].map((q) => q * pw).filter((q) => q <= target).pop() || pw;
    const bl = nice / L / f, x0 = w - bl - w * 0.04, y0 = h - h * 0.05;
    g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x0 - fs * 0.6, y0 - fs * 2.2, bl + fs * 1.2, fs * 3);
    g.fillStyle = '#fff'; g.fillRect(x0, y0, bl, Math.max(3, fs / 3)); g.fillText(`${fmtNum(nice)} ${u}`, x0 + bl / 2, y0 - fs * 0.9);
  }
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
  offerSave(blob, baseName() + '-particles.jpg');
}
function offerSave(blob, name) {
  const mobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  if (!mobile) { saveBlob(blob, name); return; }
  const m = modal('Ready', el('div', { class: 'form' }, el('p', {}, `${name} · ${(blob.size / 1e6).toFixed(1)} MB`),
    el('div', { class: 'row-end' }, button('Save / Share', async () => { await saveBlob(blob, name); m.close(); }, 'primary wide'))));
}

// Histogram with optional Gaussian / log-normal curves.
export function drawSizeHist(cv, values, { bins = 0, gauss = true, logn = true, unit = '', label = '' } = {}) {
  const w = cv.clientWidth || 520, h = cv.clientHeight || 220, k = devicePixelRatio || 1;
  cv.width = w * k; cv.height = h * k;
  const g = cv.getContext('2d'); g.setTransform(k, 0, 0, k, 0, 0);
  g.fillStyle = '#101114'; g.fillRect(0, 0, w, h);
  if (!values.length) { g.fillStyle = '#8d919a'; g.fillText('No particles', 10, 20); return; }
  const s = stats(values);
  const nb = bins || Math.max(5, Math.min(60, Math.ceil(2 * Math.cbrt(values.length) * 1.3)));
  let lo = s.min, hi = s.max; if (hi === lo) { lo -= 0.5; hi += 0.5; }
  const pad = (hi - lo) * 0.05; lo = Math.max(0, lo - pad); hi += pad;
  const bw = (hi - lo) / nb, cnt = new Array(nb).fill(0);
  for (const v of values) cnt[Math.min(nb - 1, Math.max(0, Math.floor((v - lo) / bw)))]++;
  const mL = 38, mB = 30, mT = 10, mR = 10, pw = w - mL - mR, ph = h - mT - mB;
  const pdfG = (x) => Math.exp(-((x - s.mean) ** 2) / (2 * s.sd * s.sd)) / (s.sd * Math.sqrt(2 * Math.PI));
  const pdfL = (x) => x > 0 ? Math.exp(-((Math.log(x) - s.mu) ** 2) / (2 * s.sg * s.sg)) / (x * s.sg * Math.sqrt(2 * Math.PI)) : 0;
  let ymax = Math.max(...cnt);
  const scaleY = values.length * bw;
  for (let i = 0; i <= 200; i++) { const x = lo + (hi - lo) * i / 200; if (gauss && s.sd > 0) ymax = Math.max(ymax, pdfG(x) * scaleY); if (logn && s.sg > 0) ymax = Math.max(ymax, pdfL(x) * scaleY); }
  ymax *= 1.08;
  const X = (x) => mL + (x - lo) / (hi - lo) * pw, Y = (y) => mT + ph - y / ymax * ph;
  g.fillStyle = '#3f7fd6';
  cnt.forEach((c, i) => { const x0 = X(lo + i * bw), x1 = X(lo + (i + 1) * bw); g.fillRect(x0 + 0.5, Y(c), Math.max(1, x1 - x0 - 1), Y(0) - Y(c)); });
  const curve = (f, col) => { g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); for (let i = 0; i <= 200; i++) { const x = lo + (hi - lo) * i / 200, y = Y(f(x) * scaleY); i ? g.lineTo(X(x), y) : g.moveTo(X(x), y); } g.stroke(); };
  if (gauss && s.sd > 0) curve(pdfG, '#ffd23f');
  if (logn && s.sg > 0) curve(pdfL, '#ff6b9a');
  g.strokeStyle = '#555'; g.lineWidth = 1; g.beginPath(); g.moveTo(mL, mT); g.lineTo(mL, mT + ph); g.lineTo(mL + pw, mT + ph); g.stroke();
  g.fillStyle = '#b9bdc6'; g.font = '11px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'top';
  const tk = niceTicks(lo, hi, 6); for (const t of tk) { g.fillText(fmtNum(t, 3), X(t), mT + ph + 4); g.fillRect(X(t), mT + ph, 1, 3); }
  g.fillText(`${label} (${unit})`, mL + pw / 2, h - 13);
  g.textAlign = 'right'; g.textBaseline = 'middle';
  for (const t of niceTicks(0, ymax, 4)) { if (t > ymax) continue; g.fillText(String(Math.round(t)), mL - 4, Y(t)); }
  g.textAlign = 'right'; g.textBaseline = 'top';
  let ly = mT + 2;
  if (gauss && s.sd > 0) { g.fillStyle = '#ffd23f'; g.fillText(`Gaussian μ ${fmtNum(s.mean, 3)}, σ ${fmtNum(s.sd, 3)}`, mL + pw - 2, ly); ly += 14; }
  if (logn && s.sg > 0) { g.fillStyle = '#ff6b9a'; g.fillText(`Log-normal x̄g ${fmtNum(s.gmean, 3)}, σg ×${fmtNum(s.gsd, 3)}`, mL + pw - 2, ly); ly += 14; }
  g.fillStyle = '#b9bdc6'; g.fillText(`N = ${values.length}`, mL + pw - 2, ly);
}
function niceTicks(lo, hi, n) {
  const span = hi - lo; if (!(span > 0)) return [lo];
  const step0 = span / n, p = Math.pow(10, Math.floor(Math.log10(step0))), step = [1, 2, 2.5, 5, 10].map((q) => q * p).find((q) => q >= step0) || p * 10;
  const out = []; for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) out.push(+t.toPrecision(10)); return out;
}

export function resultsDialog() {
  if (!PS.parts) { toast('No results yet.'); return; }
  const p = pset(), u = uLabel(), sh = SHAPES[p.shape] || SHAPES.sphere;
  const opt = { metric: 'size', bins: 0, gauss: true, logn: true, all: false, onlyInc: true };
  const metrics = { size: [sh.sizeName, (P) => P.size, u], ecd: ['ECD', (P) => P.ecd * lenK(), u], feret: ['Feret', (P) => P.q[2] * lenK(), u], minFeret: ['MinFeret', (P) => P.q[3] * lenK(), u],
    area: ['Area', (P) => P.q[0] * lenK() ** 2, u + '²'], circ: ['Circularity', (P) => P.circ, '—'], ar: ['Aspect ratio', (P) => P.ar, '—'], sol: ['Solidity', (P) => P.sol, '—'], nnd: ['NND', (P) => P.nnd, u] };
  const cv = el('canvas', { class: 'sizehist' });
  const sumEl = el('div', { class: 'readout' }, summaryLines().join('\n'));
  const tableWrap = el('div', { class: 'ptable' });
  const draw = () => { const [label, f, unit] = metrics[opt.metric]; drawSizeHist(cv, included().map(f).filter((v) => v != null && isFinite(v)), { bins: opt.bins, gauss: opt.gauss, logn: opt.logn, unit, label }); };
  const table = () => {
    const cols = columns(), use = opt.all ? cols : cols.filter((c, i) => BASIC.includes(i));
    const rows = (opt.onlyInc ? included() : PS.parts).slice(0, 3000);
    const t = el('table', { class: 'res' }, el('thead', {}, el('tr', {}, ...use.map((c) => el('th', {}, c[0])))),
      el('tbody', {}, ...rows.map((o) => el('tr', { class: o.inc ? '' : 'exc', onclick: () => { PS.sel = o.i; emit('overlay'); } }, ...use.map((c) => el('td', {}, fmtCell(c[1](o))))))));
    tableWrap.innerHTML = ''; tableWrap.append(t);
    if ((opt.onlyInc ? included() : PS.parts).length > 3000) tableWrap.append(hint('Showing the first 3000 rows. The CSV has all of them.'));
  };
  const msel = el('select', {}, ...Object.entries(metrics).map(([k, v]) => el('option', { value: k }, v[0])));
  msel.onchange = () => { opt.metric = msel.value; draw(); };
  const body = el('div', { class: 'form' },
    el('div', { class: 'sub' }, 'Summary (as ImageJ “Summarize”)'), summaryTable([ijSummary()]),
    sumEl,
    el('div', { class: 'row' }, el('label', { class: 'field', style: { flex: 1, minWidth: '140px' } }, el('span', {}, 'Histogram of'), msel),
      el('div', { style: { flex: 2, minWidth: '200px' } }, sliderRow({ label: 'Bins (0 = auto)', min: 0, max: 80, step: 1, def: 0 }, () => opt.bins, (v) => { opt.bins = v; draw(); }))),
    el('div', { class: 'row' }, toggle('Gaussian fit', () => opt.gauss, (v) => { opt.gauss = v; draw(); }), toggle('Log-normal fit', () => opt.logn, (v) => { opt.logn = v; draw(); })),
    cv,
    el('div', { class: 'row' }, toggle('All columns', () => opt.all, (v) => { opt.all = v; table(); }), toggle('Included only', () => opt.onlyInc, (v) => { opt.onlyInc = v; table(); })),
    tableWrap,
    el('div', { class: 'row-end' }, button('Save CSV (all)', () => saveCSV(false)), button('Save CSV (included)', () => saveCSV(true)), button('Copy table', async () => { try { await navigator.clipboard.writeText(csvText(opt.onlyInc ? included() : PS.parts).replace(/,/g, '\t')); toast('Copied — paste into Excel'); } catch { toast('Copy not allowed here; use Save CSV.'); } }),
      button('Save summary CSV', saveSummaryCSV), button('Save ROIs (ImageJ .zip)', () => saveROIs(true)),
      button('Save histogram', () => cv.toBlob((b) => offerSave(b, baseName() + '-histogram.png'))), button('Save report', saveReport), button('Add to dataset', addToDataset, 'primary')));
  modal('Particle results — ' + (A.img?.name || ''), body, { wide: true });
  requestAnimationFrame(() => { draw(); table(); });
}

// ---------------------------------------------------------------- ImageJ-style Summary
// Same columns as ImageJ's Analyze Particles › Summarize, plus the shape-based size.
export function ijSummary(parts = included()) {
  const R = PS.res, L = lenK(), u = uLabel(), sh = SHAPES[pset().shape] || SHAPES.sphere, n = parts.length;
  const avg = (f) => n ? parts.reduce((a, P) => a + f(P), 0) / n : null;
  const total = parts.reduce((a, P) => a + P.q[0], 0) * L * L;
  const st = stats(parts.map((P) => P.size)) || {};
  return [
    ['Slice', A.img?.name || ''], ['Count', n], [`Total Area (${u}²)`, total], [`Average Size (${u}²)`, n ? total / n : null],
    ['%Area', R ? 100 * parts.reduce((a, P) => a + P.q[0], 0) / R.area : null], ['Mean', avg((P) => grayFull(P.q[15]))],
    [`Perim. (${u})`, avg((P) => P.q[1] * L)], [`Major (${u})`, avg((P) => P.q[5] * L)], [`Minor (${u})`, avg((P) => P.q[6] * L)], ['Angle', avg((P) => P.q[7])],
    ['Circ.', avg((P) => P.circ)], ['Solidity', avg((P) => P.sol)], [`Feret (${u})`, avg((P) => P.q[2] * L)], ['FeretAngle', avg((P) => P.q[4])],
    [`MinFeret (${u})`, avg((P) => P.q[3] * L)], ['AR', avg((P) => P.ar)], ['Round', avg((P) => P.round)],
    [`${sh.sizeName} mean (${u})`, st.mean ?? null], [`${sh.sizeName} SD (${u})`, st.sd ?? null], [`${sh.sizeName} median (${u})`, st.median ?? null],
  ];
}
function summaryTable(rows) {
  const head = rows[0].map((c) => c[0]);
  return el('div', { class: 'ptable short' }, el('table', { class: 'res' }, el('thead', {}, el('tr', {}, ...head.map((h) => el('th', {}, h)))),
    el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c) => el('td', {}, fmtCell(c[1]))))))));
}
function summaryCSV(rows) {
  const esc = (v) => { const t = typeof v === 'number' ? fmtCell(v) : String(v ?? ''); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  return [rows[0].map((c) => esc(c[0])).join(','), ...rows.map((r) => r.map((c) => esc(c[1])).join(','))].join('\n');
}
export function saveSummaryCSV() { if (!PS.parts) return; saveBlob(new Blob([summaryCSV([ijSummary()])], { type: 'text/csv' }), baseName() + '-summary.csv'); }

// ---------------------------------------------------------------- ImageJ ROI set (.zip of .roi files)
// Traced ROIs in ImageJ's binary .roi format, so the outlines open in ImageJ's ROI Manager.
function roiBytes(P, idx) {
  const R = PS.res, a = R.offs[P.i], b = R.offs[P.i + 1], v = R.verts, n = (b - a) / 2;
  const xs = [], ys = [];
  for (let i = a; i < b; i += 2) { xs.push(Math.round(v[i])); ys.push(Math.round(v[i + 1])); }
  const left = Math.min(...xs), top = Math.min(...ys), right = Math.max(...xs), bottom = Math.max(...ys);
  const buf = new ArrayBuffer(64 + 4 * n), d = new DataView(buf);
  [73, 111, 117, 116].forEach((c, i) => d.setUint8(i, c));      // "Iout"
  d.setInt16(4, 227); d.setUint8(6, 8);                          // version, type = traced
  d.setInt16(8, top); d.setInt16(10, left); d.setInt16(12, bottom); d.setInt16(14, right); d.setUint16(16, n);
  for (let i = 0; i < n; i++) { d.setInt16(64 + 2 * i, xs[i] - left); d.setInt16(64 + 2 * n + 2 * i, ys[i] - top); }
  const cy = Math.round(P.q[9]), cx = Math.round(P.q[8]);
  return { name: `${String(idx).padStart(4, '0')}-${String(cy).padStart(4, '0')}-${String(cx).padStart(4, '0')}.roi`, data: new Uint8Array(buf) };
}
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zipStore(files) {
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  for (const f of files) {
    const nm = enc.encode(f.name), crc = crc32(f.data), h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint32(14, crc, true); h.setUint32(18, f.data.length, true); h.setUint32(22, f.data.length, true); h.setUint16(26, nm.length, true);
    parts.push(new Uint8Array(h.buffer), nm, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true); c.setUint32(20, f.data.length, true); c.setUint32(24, f.data.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), nm);
    off += 30 + nm.length + f.data.length;
  }
  const csize = central.reduce((a, x) => a + x.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
}
export function saveROIs(onlyIncluded = true) {
  if (!PS.parts) return;
  const list = onlyIncluded ? included() : PS.parts;
  if (!list.length) { toast('No particles to save.'); return; }
  saveBlob(zipStore(list.map((P, k) => roiBytes(P, P.i + 1))), baseName() + '-RoiSet.zip');
}

// ---------------------------------------------------------------- dataset (several images)
function dataset() { try { return JSON.parse(localStorage.getItem('ps.pdataset')) || { items: [] }; } catch { return { items: [] }; } }
function saveDataset(d) { try { localStorage.setItem('ps.pdataset', JSON.stringify(d)); return true; } catch { toast('Dataset is too large to keep on this device. Save it as CSV and clear it.', 6000); return false; } }
export function addToDataset() {
  if (!PS.parts) return;
  const p = pset(), inc = included();
  if (!inc.length) { toast('No included particles to add.'); return; }
  const nm = p.scale ? p.scale.nmPerPx : null, sh = SHAPES[p.shape] || SHAPES.sphere;
  const d = dataset();
  d.items = d.items.filter((it) => it.name !== A.img.name);
  d.items.push({ name: A.img.name, date: new Date().toISOString(), nmPerPx: nm, shape: p.shape, sizeName: sh.sizeName, unit: uLabel(), summary: ijSummary(),
    rows: inc.map((P) => [P.sizePx, P.ecd, P.q[2], P.q[3], +P.circ.toFixed(4), +P.ar.toFixed(4), +P.sol.toFixed(4), P.q[0]].map((v) => +(+v).toPrecision(6))) });
  if (saveDataset(d)) toast(`Added ${inc.length} particles from ${A.img.name}. Dataset: ${d.items.length} image(s), ${d.items.reduce((a, it) => a + it.rows.length, 0)} particles.`, 5000);
}
export function datasetDialog() {
  const d = dataset();
  const unit = pset().unit || 'nm';
  const anyPx = d.items.some((it) => !it.nmPerPx), U = anyPx ? 1 : 1 / UNITS[unit], uL = anyPx ? 'px' : unit;
  const conv = (it, px) => it.nmPerPx && !anyPx ? px * it.nmPerPx * U : px;
  const all = d.items.flatMap((it) => it.rows.map((r) => conv(it, r[0])));
  const s = stats(all);
  const cv = el('canvas', { class: 'sizehist' });
  const list = el('div', { class: 'dlist' }, ...d.items.map((it, i) => {
    const st = stats(it.rows.map((r) => conv(it, r[0])));
    return el('div', { class: 'favrow' }, el('span', {}, `${it.name} — ${it.rows.length} · ${fmtNum(st.mean)} ± ${fmtNum(st.sd)} ${uL}` + (it.nmPerPx ? '' : ' (no scale)')),
      el('button', { class: 'iconbtn', onclick: () => { d.items.splice(i, 1); saveDataset(d); m.close(); datasetDialog(); } }, icon('trash', 18)));
  }));
  const csv = () => {
    const head = ['Image', '#', `Size (${uL})`, `ECD (${uL})`, `Feret (${uL})`, `MinFeret (${uL})`, 'Circ.', 'AR', 'Solidity', `Area (${uL}²)`];
    const lines = [head.join(',')];
    for (const it of d.items) it.rows.forEach((r, j) => lines.push([JSON.stringify(it.name), j + 1, conv(it, r[0]), conv(it, r[1]), conv(it, r[2]), conv(it, r[3]), r[4], r[5], r[6], it.nmPerPx && !anyPx ? r[7] * (it.nmPerPx * U) ** 2 : r[7]].map((v) => typeof v === 'number' ? fmtNum(v, 6) : v).join(',')));
    return lines.join('\n');
  };
  // per-image summaries (same columns; images added before this version have none)
  const sums = d.items.filter((it) => it.summary).map((it) => it.summary);
  if (sums.length > 1 && sums.every((r) => r.length === sums[0].length && r.every((c, i) => c[0] === sums[0][i][0]))) {
    const n = sums.reduce((a, r) => a + r[1][1], 0), tot = sums.reduce((a, r) => a + r[2][1], 0);
    const wavg = (i) => sums.reduce((a, r) => a + (r[i][1] ?? 0) * r[1][1], 0) / Math.max(1, n);
    sums.push(sums[0].map((c, i) => [c[0], i === 0 ? 'All images' : i === 1 ? n : i === 2 ? tot : i === 3 ? tot / n : i === sums[0].length - 2 ? s?.sd ?? null : i === sums[0].length - 1 ? s?.median ?? null : i === sums[0].length - 3 ? s?.mean ?? null : wavg(i)]));
  }
  const m = modal('Particle dataset', el('div', { class: 'form' },
    d.items.length ? el('div', { class: 'readout' }, s ? `${d.items.length} image(s) · N = ${s.n}\nSize: ${fmtNum(s.mean)} ± ${fmtNum(s.sd)} ${uL} (mean ± SD) · SEM ${fmtNum(s.sem)} · median ${fmtNum(s.median)}\nDispersity ${fx(s.cv, 1)} % · Log-normal: x̄g ${fmtNum(s.gmean)} ${uL}, σg ×${fmtNum(s.gsd)}` : '') : hint('Empty. Analyze an image, then tap "Add to dataset". Repeat for more images of the same sample.'),
    anyPx && d.items.length ? hint('Some images have no scale, so everything is shown in pixels. Calibrate those images and add them again.') : null,
    list, d.items.length ? cv : null,
    sums.length ? el('div', { class: 'sub' }, 'Summary of each image (as ImageJ “Summarize”)') : null,
    sums.length ? summaryTable(sums) : null,
    el('div', { class: 'row-end' },
      sums.length ? button('Save summaries CSV', () => saveBlob(new Blob([summaryCSV(sums)], { type: 'text/csv' }), 'sample-summaries.csv')) : null,
      d.items.length ? button('Save all particles CSV', () => saveBlob(new Blob([csv()], { type: 'text/csv' }), 'particle-dataset.csv')) : null,
      d.items.length ? button('Clear dataset', async () => { if (await confirmBox('Clear dataset', 'Remove all images from the dataset?', 'Clear')) { saveDataset({ items: [] }); m.close(); } }) : null,
      button('Close', () => m.close(), 'primary'))), { wide: d.items.length > 0 });
  if (d.items.length) requestAnimationFrame(() => drawSizeHist(cv, all, { unit: uL, label: 'Size' }));
}

export function particlesState() { return PS; }

// ---------------------------------------------------------------- analysis presets
// A preset stores how to analyze (not the hand corrections, which belong to one image),
// optionally with the scale for a fixed instrument + magnification.
const PRESET_KEYS = ['polarity', 'steps', 'thr', 'ops', 'minPx', 'excludeEdges', 'shape', 'lim', 'sizeMeasure', 'size', 'areaLim', 'unit'];
const PFILE = 'photo-studio-particle-presets';
export function particlePresets() { try { return JSON.parse(localStorage.getItem('ps.ppresets')) || []; } catch { return []; } }
function savePresets(l) { localStorage.setItem('ps.ppresets', JSON.stringify(l)); }
function presetFromCurrent(name, withScale, withRoi) {
  const p = pset(), settings = {};
  for (const k of PRESET_KEYS) settings[k] = JSON.parse(JSON.stringify(p[k]));
  if (withRoi && p.roi) settings.roi = { ...p.roi };
  return { name, date: new Date().toISOString(), settings, scale: withScale && p.scale ? { nmPerPx: p.scale.nmPerPx, note: p.scale.note || p.scale.src || '' } : null };
}
function presetSummary(pr) {
  const s = pr.settings, sh = SHAPES[s.shape] || SHAPES.sphere;
  const thr = s.thr.local.on ? `local ${s.thr.local.method}` : s.thr.method === 'Manual' ? `manual ${s.thr.level}` : s.thr.method;
  const steps = s.steps || legacySteps({ ...s });
  return [sh.label, thr, s.polarity === 'auto' ? 'auto polarity' : s.polarity + ' particles', steps.length ? `${steps.length} step(s): ` + steps.map((st) => (STEP_TYPES[st.type]?.label || st.type)).join(' → ') : null, s.roi ? 'with region' : null,
    s.ops.watershed ? 'watershed' : null, pr.scale ? `scale ${fmtNum(pr.scale.nmPerPx)} nm/px` : 'scale from each image'].filter(Boolean).join(' · ');
}
export function applyParticlePreset(pr) {
  if (!A.img) { toast('Open an image first.'); return; }
  const p = pset();
  const st = { ...pr.settings };
  if (st.steps === undefined) st.steps = legacySteps({ ...st });
  for (const k of PRESET_KEYS) if (st[k] !== undefined) p[k] = JSON.parse(JSON.stringify(st[k]));
  if (st.roi) p.roi = { ...st.roi };
  if (pr.scale) p.scale = { nmPerPx: pr.scale.nmPerPx, src: 'preset', note: pr.name };
  p.preset = pr.name;
  change(); emit('refresh');
  toast(`Applied “${pr.name}”` + (pr.scale ? ' (with its scale)' : ''), 3000);
}
export function savePresetDialog() {
  if (!A.img) { toast('Open an image first.'); return; }
  const p = pset();
  const name = el('input', { type: 'text', value: p.preset || '', placeholder: 'e.g. CdSe tetrahedra – Hitachi HT7700 – 100kx' });
  let withScale = false, withRoi = false;
  const m = modal('Save particle settings', el('div', { class: 'form' },
    el('label', { class: 'field' }, el('span', {}, 'Name (sample, instrument, magnification)'), name),
    p.scale ? toggle(`Include the scale (1 px = ${fmtNum(p.scale.nmPerPx)} nm)`, () => withScale, (v) => { withScale = v; }) : null,
    p.roi ? toggle('Include the analysis region (same instrument, scale bar in the same place)', () => withRoi, (v) => { withRoi = v; }) : null,
    hint(p.scale ? 'Include the scale only when the instrument and magnification are always the same. Leave it off when the scale is read from each file.' : 'No scale is set, so each image will use its own scale.'),
    hint('Saved: particle polarity, preparation steps, threshold, clean-up and watershed, specks and edge exclusion, shape and its limits, size limits and units. Hand corrections are not saved (they belong to one image).'),
    el('div', { class: 'row-end' }, button('Cancel', () => m.close()), button('Save', () => {
      const n = name.value.trim(); if (!n) { toast('Please type a name.'); return; }
      const l = particlePresets(), pr = presetFromCurrent(n, withScale, withRoi), i = l.findIndex((q) => q.name === n);
      if (i >= 0) l[i] = pr; else l.push(pr);
      savePresets(l); p.preset = n; commit(); m.close(); emit('refresh');
      toast(i >= 0 ? `Updated “${n}”` : `Saved “${n}”`);
    }, 'primary'))));
  setTimeout(() => name.focus(), 50);
}
function exportPresets(list) {
  const blob = new Blob([JSON.stringify({ type: PFILE, app: 'Photo Studio', version: APP_VERSION, presets: list }, null, 2)], { type: 'application/json' });
  const nm = list.length === 1 ? list[0].name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') : 'particle-presets';
  saveBlob(blob, (nm || 'particle-preset') + '.json');
}
function importPresets(onDone) {
  const inp = el('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' } });
  document.body.append(inp);
  inp.onchange = async () => {
    const f = inp.files[0]; inp.remove(); if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      const arr = d.type === PFILE ? d.presets : d.settings ? [d] : null;
      if (!arr || !arr.every((q) => q.name && q.settings)) throw new Error('not a particle preset file');
      const l = particlePresets();
      for (const q of arr) { const i = l.findIndex((x) => x.name === q.name); if (i >= 0) l[i] = q; else l.push(q); }
      savePresets(l); toast(`Imported ${arr.length} preset(s)`); onDone?.();
    } catch (e) { toast('Could not import: ' + e.message, 5000); }
  };
  inp.click();
}
export function presetsDialog() {
  const body = el('div', { class: 'form' });
  const m = modal('Particle presets', body);
  const draw = () => {
    body.innerHTML = '';
    const l = particlePresets();
    if (!l.length) body.append(hint('No presets yet. Set up an analysis you are happy with, then tap “Save current settings”.'));
    l.forEach((pr, i) => body.append(el('div', { class: 'ppreset' },
      el('div', { class: 'ppname' }, el('b', {}, pr.name), el('div', { class: 'small muted' }, presetSummary(pr))),
      el('div', { class: 'row' },
        button('Apply', () => { m.close(); applyParticlePreset(pr); }, 'primary'),
        button('Export', () => exportPresets([pr])),
        el('button', { class: 'iconbtn', title: 'Delete', 'aria-label': 'Delete', onclick: async () => { if (!await confirmBox('Delete preset', `Delete “${pr.name}”?`, 'Delete')) { presetsDialog(); return; } const q = particlePresets(); q.splice(i, 1); savePresets(q); presetsDialog(); } }, icon('trash', 18))))));
    body.append(el('div', { class: 'row-end' },
      button('Import…', () => importPresets(draw)),
      l.length > 1 ? button('Export all', () => exportPresets(l)) : null,
      button('Save current settings…', () => { m.close(); savePresetDialog(); }, 'primary')));
  };
  draw();
}
export function secPresets() {
  const p = pset(), l = particlePresets();
  const sel = el('select', {}, el('option', { value: '' }, l.length ? 'Apply a saved preset…' : 'No presets saved yet'), ...l.map((pr, i) => el('option', { value: i }, pr.name)));
  sel.onchange = () => { const pr = l[+sel.value]; if (pr) applyParticlePreset(pr); };
  return section('Presets',
    p.preset ? el('div', { class: 'small muted' }, `Last applied or saved: ${p.preset}`) : null,
    el('div', { class: 'row' }, sel),
    el('div', { class: 'row' }, button('Save current settings…', () => savePresetDialog()), button('Manage…', () => presetsDialog())));
}
