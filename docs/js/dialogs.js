// Dialogs: export, batch, copy/paste edits, presets, snapshots, help, tools.
import { A, emit, commit, requestRender, replaceSettings, geometry, ctx, openImage, setImage, restoreEdit, bitsToBlobs, pngToGray, maskBits, uploadMaskBits, mergeDefaults, clearSavedEdits, editKey, encoding, runAuto } from './core.js';
import { el, icon, modal, button, toggle, segmented, sliderRow, hint, toast, busy, ask, confirmBox } from './ui.js';
import { defaultSettings, clone, GROUPS, APP_VERSION, FILTERS, BUILTIN_PRESETS } from './settings.js';
import { buildUniforms } from './params.js';
import { exportImage, outputSize } from './export.js';
import { drawScaleBar } from './interact.js';
import { HELP } from './help.js';
import { userPresets, saveUserPresets, applyPreset, integrityList, uid, runSubject } from './panels.js';
import { openFile } from './loader.js';
import { drawMarkup, preloadImages } from './markup.js';
import { drawLayers, layerBlob, layerFromBlob } from './layers.js';

const isIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
const isMobile = () => isIOS() || /Android/i.test(navigator.userAgent);
const baseName = () => (A.img?.name || 'photo').replace(/\.[^.]+$/, '');
const safeName = (s) => s.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim() || 'photo';

// ---------------------------------------------------------------- saving files
export async function saveBlob(blob, name, { handle } = {}) {
  if (handle) { const w = await handle.createWritable(); await w.write(blob); await w.close(); toast('Saved ' + name); return true; }
  const file = new File([blob], name, { type: blob.type });
  if (isMobile() && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast('Saved ' + name + ' (Downloads folder)');
  return true;
}
async function pickSaveHandle(name, type, ext) {
  if (!window.showSaveFilePicker || isIOS()) return null;
  try {
    return await window.showSaveFilePicker({ suggestedName: name, types: [{ description: type, accept: { [type]: ['.' + ext] } }] });
  } catch (e) { if (e.name === 'AbortError') throw e; return null; }
}

// ---------------------------------------------------------------- export
const LS_EXPORT = 'ps.export';
function exportPrefs() {
  return Object.assign({ format: 'jpeg', quality: 92, size: 'full', custom: 3000, keepMeta: true, keepGps: false, wm: false, wmText: '© ', wmPos: 'br', wmSize: 3, wmOpacity: 70, report: false }, JSON.parse(localStorage.getItem(LS_EXPORT) || '{}'));
}
export function exportDialog() {
  if (!A.img) { toast('Open a photo first.'); return; }
  const o = exportPrefs();
  const G = geometry();
  const save = () => localStorage.setItem(LS_EXPORT, JSON.stringify(o));
  const nameIn = el('input', { type: 'text', value: safeName(baseName() + '-edit') });
  const sizeInfo = el('div', { class: 'small muted' });
  const longEdge = () => ({ full: 0, '4096': 4096, '2048': 2048, '1080': 1080, custom: +o.custom || 0 })[o.size];
  const upd = () => {
    const [w, h] = outputSize(G, longEdge());
    sizeInfo.textContent = `${w} × ${h} px (${(w * h / 1e6).toFixed(1)} MP)` + (o.format === 'png' && w * h > 16.7e6 && isIOS() ? ' — too large for PNG on iPhone, use JPEG or TIFF' : '');
    qRow.style.display = o.format === 'jpeg' ? '' : 'none';
    customRow.style.display = o.size === 'custom' ? '' : 'none';
    wmBox.style.display = o.wm ? '' : 'none';
  };
  const qRow = sliderRow({ label: 'JPEG quality', min: 50, max: 100, step: 1, def: 92 }, () => o.quality, (v) => { o.quality = v; save(); });
  const customIn = el('input', { type: 'number', value: o.custom, min: 64, step: 1 });
  customIn.oninput = () => { o.custom = +customIn.value; save(); upd(); };
  const customRow = el('label', { class: 'field' }, el('span', {}, 'Long edge (px)'), customIn);
  const wmText = el('input', { type: 'text', value: o.wmText }); wmText.oninput = () => { o.wmText = wmText.value; save(); };
  const wmBox = el('div', { class: 'subbox' },
    el('label', { class: 'field' }, el('span', {}, 'Text'), wmText),
    segmented([['tl', '↖'], ['tr', '↗'], ['bl', '↙'], ['br', '↘'], ['c', 'Center']], () => o.wmPos, (v) => { o.wmPos = v; save(); }),
    sliderRow({ label: 'Size (% of short side)', min: 1, max: 10, step: 0.5, def: 3 }, () => o.wmSize, (v) => { o.wmSize = v; save(); }),
    sliderRow({ label: 'Opacity', min: 10, max: 100, step: 1, def: 70 }, () => o.wmOpacity, (v) => { o.wmOpacity = v; save(); }));
  const sc = A.S.science.scale;
  const go = button('Export', () => run(), 'primary wide');
  const quick = isMobile() ? el('div', { class: 'quicksave' },
    button(isIOS() ? 'Save to Photos' : 'Save to Gallery', () => run('jpeg'), 'primary wide big'),
    el('div', { class: 'small muted center' }, `JPEG · ${o.size === 'full' ? 'full size' : 'size below'} · then tap “${isIOS() ? 'Save Image' : 'your gallery app'}”`),
    el('div', { class: 'small muted center' }, 'or choose options below')) : null;
  const body = el('div', { class: 'form' },
    quick,
    el('label', { class: 'field' }, el('span', {}, 'File name'), nameIn),
    el('div', { class: 'sub' }, 'Format'),
    segmented([['jpeg', 'JPEG'], ['tiff16', 'TIFF 16-bit'], ['png', 'PNG']], () => o.format, (v) => { o.format = v; save(); upd(); }),
    qRow,
    el('div', { class: 'sub' }, 'Size'),
    segmented([['full', 'Full'], ['4096', '4096'], ['2048', 'Web 2048'], ['1080', 'Insta 1080'], ['custom', 'Custom']], () => o.size, (v) => { o.size = v; save(); upd(); }),
    customRow, sizeInfo,
    el('div', { class: 'sub' }, 'Metadata'),
    toggle('Keep camera details (camera, lens, exposure, date)', () => o.keepMeta, (v) => { o.keepMeta = v; save(); }),
    toggle('Keep location (GPS)', () => o.keepGps, (v) => { o.keepGps = v; save(); }),
    el('div', { class: 'sub' }, 'Extras'),
    toggle('Watermark', () => o.wm, (v) => { o.wm = v; save(); upd(); }), wmBox,
    sc ? toggle('Burn scale bar into image', () => sc.burn, (v) => { sc.burn = v; commit(); }) : null,
    toggle('Also save an edit report (.txt)', () => o.report, (v) => { o.report = v; save(); }),
    el('div', { class: 'row-end' }, go));
  const d = modal('Export', body);
  upd();
  async function run(force) {
    const name = safeName(nameIn.value || baseName());
    const ext = { jpeg: 'jpg', tiff16: 'tif', png: 'png' }[o.format];
    const type = { jpeg: 'image/jpeg', tiff16: 'image/tiff', png: 'image/png' }[o.format];
    let fmt = force || o.format;
    const [w, h] = outputSize(G, longEdge());
    if (fmt === 'png' && w * h > 16.7e6 && isIOS()) { toast('Too large for PNG on iPhone. Exporting as JPEG.'); fmt = 'jpeg'; }
    let handle = null;
    try { handle = await pickSaveHandle(`${name}.${fmt === 'jpeg' ? 'jpg' : ext}`, fmt === 'jpeg' ? 'image/jpeg' : type, fmt === 'jpeg' ? 'jpg' : ext); } catch { return; }
    d.close();
    try {
      const res = await renderExport({ ...o, format: fmt }, longEdge());
      const fname = `${name}.${res.ext}`;
      if (handle) await saveBlob(res.blob, fname, { handle });
      else await offerSave(res.blob, fname, fmt);
      if (o.report) await saveBlob(new Blob([editReport(res)], { type: 'text/plain' }), `${name}-edit-report.txt`);
    } catch (e) { busy(false); console.error(e); toast('Export failed: ' + e.message, 7000); }
  }
}
async function renderExport(o, longEdge) {
  busy('Exporting…', 0);
  await new Promise((r) => setTimeout(r, 30));
  const { u, G } = buildUniforms(A.S, ctx());
  const [W, H] = outputSize(G, longEdge);
  const overlays = [];
  if (o.wm && o.wmText) overlays.push(watermarkOverlay(W, H, o));
  const sc = A.S.science.scale;
  if (sc && sc.burn) overlays.push(scaleOverlay(W, H, sc, (W / G.outW) / G.rotS[2]));
  let bandDraw = null;
  if (A.S.layers.some((l) => !l.hidden) || A.S.markup.length) {
    await preloadImages(A.S.markup);
    bandDraw = (g, w, h) => { drawLayers(g, A.S.layers, w, h, true); drawMarkup(g, A.S.markup, w, h); };
  }
  const res = await exportImage(A.engine, u, G, { format: o.format, quality: o.quality, longEdge, meta: A.img.meta, keepMeta: o.keepMeta, keepGps: o.keepGps, overlays, bandDraw }, (p) => busy('Exporting…', p));
  busy(false);
  requestRender();
  return res;
}
// The share sheet must open from a tap, so after the (slow) export we ask for one more tap.
function offerSave(blob, name, fmt = 'jpeg') {
  return new Promise((resolve) => {
    const mb = (blob.size / 1e6).toFixed(1);
    const photos = fmt === 'jpeg' || fmt === 'png';
    const label = isIOS() ? (photos ? 'Save to Photos' : 'Save to Files') : isMobile() ? (photos ? 'Save to Gallery / Share' : 'Save / Share') : 'Save';
    const tip = isIOS() ? (photos ? 'Next, tap “Save Image” — it goes into the Photos app (filed under the date the photo was taken). “Save to Files” is there too.'
      : 'Next, tap “Save to Files”. (16-bit TIFF is best kept in Files; Photos may not keep the full 16-bit data.)')
      : isMobile() ? 'Choose your gallery or Photos app, or Files.' : null;
    const m = modal('Export ready', el('div', { class: 'form' },
      el('p', {}, `${name} · ${mb} MB`),
      tip ? hint(tip) : null,
      el('div', { class: 'row-end' }, button(label, async () => { await saveBlob(blob, name); m.close(); resolve(); }, 'primary wide big'))), { onClose: resolve });
  });
}
function watermarkOverlay(W, H, o) {
  const fs = Math.max(10, Math.round(Math.min(W, H) * o.wmSize / 100));
  const c = document.createElement('canvas'); const g = c.getContext('2d');
  g.font = `600 ${fs}px system-ui, -apple-system, Segoe UI, sans-serif`;
  const tw = Math.ceil(g.measureText(o.wmText).width), pad = Math.round(fs * 0.4);
  c.width = tw + pad * 2; c.height = Math.round(fs * 1.5) + pad;
  g.font = `600 ${fs}px system-ui, -apple-system, Segoe UI, sans-serif`;
  g.textBaseline = 'middle'; g.globalAlpha = o.wmOpacity / 100;
  g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = fs * 0.15; g.fillStyle = '#fff';
  g.fillText(o.wmText, pad, c.height / 2);
  const m = Math.round(Math.min(W, H) * 0.03);
  const x = o.wmPos === 'c' ? (W - c.width) / 2 : o.wmPos.includes('r') ? W - c.width - m : m;
  const y = o.wmPos === 'c' ? (H - c.height) / 2 : o.wmPos.includes('b') ? H - c.height - m : m;
  return { data: g.getImageData(0, 0, c.width, c.height).data, x: Math.round(x), y: Math.round(y), w: c.width, h: c.height };
}
function scaleOverlay(W, H, sc, pxPerSrc) {
  // draw into a band covering the bottom/top 20% only (keeps memory small on phones)
  const bandH = Math.round(Math.min(H, Math.max(80, H * 0.2)));
  const y0 = (sc.pos || 'br').includes('b') ? H - bandH : 0;
  const c = document.createElement('canvas'); c.width = W; c.height = bandH;
  const g = c.getContext('2d');
  drawScaleBar(g, { x: 0, y: -y0, w: W, h: H }, pxPerSrc, sc);
  return { data: g.getImageData(0, 0, W, bandH).data, x: 0, y: y0, w: W, h: bandH };
}

// ---------------------------------------------------------------- edit report
export function editReport(res) {
  const s = A.S, d = defaultSettings();
  const lines = [`Photo Studio ${APP_VERSION} — edit report`, `Date: ${new Date().toISOString()}`, `Source: ${A.img.name} (${A.img.info?.format || A.img.kind}, ${A.engine.W}×${A.engine.H}, ${A.img.info?.bits || '?'}-bit, ${encoding()} data)`];
  if (A.img.info?.camera || A.img.meta?.Model) lines.push(`Camera: ${A.img.info?.camera || A.img.meta?.Model}`);
  if (res) lines.push(`Output: ${res.w}×${res.h} ${res.ext.toUpperCase()}`);
  lines.push('', 'Changed settings (slider units):');
  const walk = (a, b, path) => {
    if (a && typeof a === 'object' && !Array.isArray(a)) { for (const k of Object.keys(a)) walk(a[k], b?.[k], path ? path + '.' + k : k); return; }
    if (JSON.stringify(a) !== JSON.stringify(b)) lines.push(`  ${path} = ${JSON.stringify(a)}`);
  };
  for (const g of ['auto', 'filter', 'light', 'color', 'effects', 'detail', 'hsl', 'grade', 'curves', 'levels', 'astro', 'lens', 'geometry', 'science']) walk(s[g], d[g], g);
  if (s.encoding) lines.push(`  encoding = ${s.encoding}`);
  if (s.filter.type) lines.push(`  filter name = ${FILTERS[s.filter.type]}`);
  lines.push('', `Masks: ${s.masks.length}`);
  for (const m of s.masks) lines.push(`  ${m.name} [${m.on ? 'on' : 'off'}] parts: ${m.comps.map((c) => c.mode + ' ' + c.type + (c.invert ? ' (inverted)' : '')).join(', ') || 'brush only'}${m.star ? (m.star === 1 ? '; stars only' : '; excluding stars') : ''}; adjustments: ${Object.entries(m.adj).filter(([, v]) => v).map(([k, v]) => k + ' ' + v).join(', ') || 'none'}`);
  lines.push(`Heal/clone spots: ${s.heal.length}`);
  for (const h of s.heal) lines.push(`  ${h.mode} at (${h.x}, ${h.y}) r=${h.r} from (${h.sx}, ${h.sy})`);
  lines.push('', 'Integrity summary:');
  const li = integrityList();
  lines.push(...(li.tagName === 'UL' ? [...li.children].map((x) => '  - ' + x.textContent) : ['  ' + li.textContent]));
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------- edit files (sidecar)
async function blobToDataURL(b) { return new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); }
export async function saveEditFile() {
  if (!A.img) return;
  const bits = await bitsToBlobs();
  const enc = {};
  for (const [id, layers] of Object.entries(bits)) { enc[id] = {}; for (const [k, b] of Object.entries(layers)) enc[id][k] = await blobToDataURL(b); }
  const layerImgs = {};
  for (const L of A.S.layers) { const b = await layerBlob(L.id); if (b) layerImgs[L.id] = await blobToDataURL(b); }
  const data = { app: 'Photo Studio', version: APP_VERSION, file: { name: A.img.name, size: A.img.fileSize }, mr: [A.engine.MRw, A.engine.MRh], settings: A.S, snapshots: A.snapshots, bits: enc, layerImgs };
  await saveBlob(new Blob([JSON.stringify(data)], { type: 'application/json' }), safeName(baseName()) + '.pstudio.json');
}
export async function loadEditFile(file) {
  if (!A.img) { toast('Open the photo first, then the edit file.'); return; }
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'Photo Studio') throw new Error('Not a Photo Studio edit file');
    const bits = {};
    for (const [id, layers] of Object.entries(data.bits || {})) { bits[id] = {}; for (const [k, url] of Object.entries(layers)) bits[id][k] = await (await fetch(url)).blob(); }
    for (const [id, url] of Object.entries(data.layerImgs || {})) await layerFromBlob(id, await (await fetch(url)).blob());
    if (data.file?.name && data.file.name !== A.img.name) toast(`Edit was made for ${data.file.name}; applying to this photo.`, 4000);
    await restoreEdit({ settings: data.settings, snapshots: data.snapshots, bits, mr: data.mr, silent: true });
    toast('Edit file loaded.');
  } catch (e) { toast('Could not load edit file: ' + e.message, 6000); }
}

// ---------------------------------------------------------------- copy / paste
const COPY_DEFAULT = ['light', 'color', 'effects', 'detail', 'hsl', 'grade', 'curves', 'levels', 'filter', 'lens', 'astro', 'auto'];
export function copyDialog() {
  if (!A.img) return;
  const sel = new Set(JSON.parse(localStorage.getItem('ps.copygroups') || 'null') || COPY_DEFAULT);
  const list = el('div', { class: 'checks' });
  for (const [k, label] of Object.entries(GROUPS)) list.append(toggle(label, () => sel.has(k), (v) => v ? sel.add(k) : sel.delete(k)));
  const m = modal('Copy edits', el('div', { class: 'form' }, hint('Choose what to copy. Then open another photo and use Edit › Paste edits.'), list,
    el('div', { class: 'row-end' }, button('Copy', () => {
      const out = {};
      for (const k of sel) out[k] = clone(A.S[k]);
      if (out.masks) out.masks = out.masks.map((mm) => ({ ...mm, slot: undefined }));
      localStorage.setItem('ps.clipboard', JSON.stringify(out));
      localStorage.setItem('ps.copygroups', JSON.stringify([...sel]));
      m.close(); toast('Edits copied.');
    }, 'primary'))));
}
export function quickCopy() {
  const out = {}; for (const k of COPY_DEFAULT) out[k] = clone(A.S[k]);
  localStorage.setItem('ps.clipboard', JSON.stringify(out)); toast('Edits copied (without crop, masks and heal).');
}
export async function pasteEdits(target = null) {
  const data = JSON.parse(localStorage.getItem('ps.clipboard') || 'null');
  if (!data) { toast('Nothing copied yet.'); return; }
  const ns = target || clone(A.S);
  const d = defaultSettings();
  for (const [k, v] of Object.entries(data)) {
    if (k === 'masks') {
      ns.masks = [];
      for (const m of v) { const used = new Set(ns.masks.map((q) => q.slot)); let slot = 0; while (used.has(slot)) slot++; if (slot >= 8) break; ns.masks.push({ ...m, id: uid(), slot }); }
    } else ns[k] = mergeDefaults(d[k], v);
  }
  if (target) return ns;
  if (data.auto?.on) ns.auto.values = null;
  replaceSettings(ns, true);
  if (ns.auto.on && !ns.auto.values) { ns.auto.values = runAuto(); commit(); requestRender(); }
  for (const m of ns.masks) { uploadMaskBits(m); if (m.comps.some((c) => c.type === 'subject')) await runSubject(m); }
  emit('settings');
  toast('Edits pasted.');
}

// ---------------------------------------------------------------- presets manager
export function presetsDialog() {
  const body = el('div', { class: 'form' });
  const render = () => {
    body.innerHTML = '';
    body.append(el('div', { class: 'sub' }, 'Built-in'));
    for (const p of BUILTIN_PRESETS) body.append(el('div', { class: 'favrow' }, el('span', {}, p.name), A.img ? button('Apply', () => { applyPreset(p); }) : null));
    body.append(el('div', { class: 'sub' }, 'Yours'));
    const up = userPresets();
    if (!up.length) body.append(hint('No presets yet. Use Auto › Save current as preset.'));
    up.forEach((p, i) => body.append(el('div', { class: 'favrow' }, el('span', {}, p.name), A.img ? button('Apply', () => applyPreset(p)) : null,
      el('button', { class: 'iconbtn', onclick: async () => { const r = await ask('Rename preset', [{ label: 'Name', value: p.name }]); if (r) { p.name = r[0]; saveUserPresets(up); render(); } } }, '✎'),
      el('button', { class: 'iconbtn', onclick: () => { up.splice(i, 1); saveUserPresets(up); render(); } }, icon('trash', 16)))));
    const imp = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
    imp.onchange = async () => {
      try { const l = JSON.parse(await imp.files[0].text()); const arr = Array.isArray(l) ? l : l.presets; const cur = userPresets(); cur.push(...arr.filter((p) => p && p.name && p.groups)); saveUserPresets(cur); render(); toast('Presets imported.'); }
      catch (e) { toast('Not a valid preset file.'); }
    };
    body.append(imp, el('div', { class: 'row-end' },
      button('Import…', () => imp.click()),
      button('Export all…', () => saveBlob(new Blob([JSON.stringify({ app: 'Photo Studio', presets: userPresets() }, null, 1)], { type: 'application/json' }), 'photo-studio-presets.json'))));
  };
  render();
  modal('Presets', body);
}

// ---------------------------------------------------------------- snapshots
export function snapshotsDialog() {
  if (!A.img) return;
  const body = el('div', { class: 'form' });
  const render = () => {
    body.innerHTML = '';
    if (!A.snapshots.length) body.append(hint('A snapshot stores the current edit so you can compare versions and come back later.'));
    A.snapshots.forEach((sn, i) => body.append(el('div', { class: 'favrow' }, el('span', {}, sn.name),
      button('Restore', () => { replaceSettings(mergeDefaults(defaultSettings(), JSON.parse(sn.s)), true); toast('Restored ' + sn.name); }),
      el('button', { class: 'iconbtn', onclick: () => { A.snapshots.splice(i, 1); commitSnap(); render(); } }, icon('trash', 16)))));
    body.append(el('div', { class: 'row-end' }, button('Save snapshot…', async () => {
      const r = await ask('Snapshot name', [{ label: 'Name', value: `Version ${A.snapshots.length + 1}` }], 'Save');
      if (r) { A.snapshots.push({ name: r[0], s: JSON.stringify(A.S), t: Date.now() }); commitSnap(); snapshotsDialog(); }
    }, 'primary')));
  };
  const commitSnap = () => { commit(); emit('saved'); import('./core.js').then((c) => c.saveSoon()); };
  render();
  modal('Snapshots', body);
}

// ---------------------------------------------------------------- batch
export function batchDialog() {
  if (!A.img) { toast('Open and edit one photo first. Its edits are applied to the batch.'); return; }
  const o = exportPrefs();
  const files = el('input', { type: 'file', multiple: true });
  const info = el('div', { class: 'small muted' }, 'No photos chosen.');
  let incMasks = false, incCrop = false;
  files.onchange = () => { info.textContent = `${files.files.length} photo(s) chosen.`; };
  const body = el('div', { class: 'form' },
    hint('The current edits (light, color, effects, detail, curves, levels, astro, lens, filter) are applied to every photo, then each is exported.'),
    files, info,
    toggle('Include masks (subject masks are re-detected per photo)', () => incMasks, (v) => { incMasks = v; }),
    toggle('Include crop & rotation', () => incCrop, (v) => { incCrop = v; }),
    el('div', { class: 'sub' }, 'Export as'),
    segmented([['jpeg', 'JPEG'], ['tiff16', 'TIFF 16-bit']], () => o.format === 'tiff16' ? 'tiff16' : 'jpeg', (v) => { o.format = v; }),
    segmented([['full', 'Full'], ['4096', '4096'], ['2048', '2048'], ['1080', '1080']], () => ['full', '4096', '2048', '1080'].includes(o.size) ? o.size : 'full', (v) => { o.size = v; }),
    toggle('Keep camera details', () => o.keepMeta, (v) => { o.keepMeta = v; }),
    toggle('Keep location (GPS)', () => o.keepGps, (v) => { o.keepGps = v; }),
    el('div', { class: 'row-end' }, button('Start', () => start(), 'primary')));
  const d = modal('Batch export', body);
  async function start() {
    const list = [...files.files];
    if (!list.length) { toast('Choose photos first.'); return; }
    let dir = null;
    if (window.showDirectoryPicker && !isIOS()) { try { dir = await window.showDirectoryPicker({ mode: 'readwrite' }); } catch (e) { if (e.name === 'AbortError') return; } }
    d.close();
    const groups = ['light', 'color', 'effects', 'detail', 'hsl', 'grade', 'curves', 'levels', 'filter', 'lens', 'astro', 'auto', 'science'];
    if (incCrop) groups.push('geometry');
    const template = {};
    for (const g of groups) template[g] = clone(A.S[g]);
    const tmplMasks = incMasks ? clone(A.S.masks).filter((m) => m.comps.length) : [];
    const keep = { img: A.img, S: clone(A.S), bits: A.bits, snapshots: A.snapshots, orig: A.healer.orig, layerImg: A.layerImg };
    const outs = [];
    const longEdge = { full: 0, '4096': 4096, '2048': 2048, '1080': 1080 }[o.size] || 0;
    let ok = 0;
    for (let i = 0; i < list.length; i++) {
      try {
        busy(`Batch ${i + 1} of ${list.length}: ${list[i].name}`, i / list.length);
        const img = await openFile(list[i], { maxDim: Math.min(A.engine.maxTex, 16384), maxPixels: isIOS() ? 62e6 : 200e6 });
        setImage(img);
        const ns = mergeDefaults(defaultSettings(), clone(template));
        ns.masks = tmplMasks.map((m) => ({ ...clone(m), id: uid() }));
        A.S = ns;
        if (ns.auto.on) ns.auto.values = runAuto();
        for (const m of ns.masks) { uploadMaskBits(m); if (m.comps.some((c) => c.type === 'subject')) await runSubject(m); }
        busy(`Batch ${i + 1} of ${list.length}: exporting`, (i + 0.5) / list.length);
        const res = await renderExport({ ...o }, longEdge);
        const name = safeName(list[i].name.replace(/\.[^.]+$/, '') + '-edit') + '.' + res.ext;
        if (dir) { const fh = await dir.getFileHandle(name, { create: true }); const w = await fh.createWritable(); await w.write(res.blob); await w.close(); }
        else outs.push(new File([res.blob], name, { type: res.blob.type }));
        ok++;
      } catch (e) { console.error(e); toast(`${list[i].name}: ${e.message}`, 5000); }
    }
    busy('Reopening your photo…');
    setImage(keep.img);
    A.healer.orig = keep.orig;
    A.layerImg = keep.layerImg;
    A.bits = keep.bits; A.snapshots = keep.snapshots;
    await restoreEdit({ settings: keep.S, snapshots: keep.snapshots, silent: true });
    for (const m of A.S.masks) uploadMaskBits(m);
    busy(false);
    requestRender();
    if (dir) toast(`Batch finished: ${ok} of ${list.length} saved to the chosen folder.`, 5000);
    else if (outs.length) {
      const m = modal('Batch finished', el('div', { class: 'form' }, el('p', {}, `${ok} of ${list.length} photos exported.`),
        el('div', { class: 'row-end' }, button('Save / Share all', async () => {
          if (isIOS() && navigator.canShare?.({ files: outs })) { try { await navigator.share({ files: outs }); } catch {} }
          else for (const f of outs) await saveBlob(f, f.name);
          m.close();
        }, 'primary'))));
    }
  }
}

// ---------------------------------------------------------------- help & tools
export function helpDialog(key) {
  if (key === 'packages') return packagesDialog();
  const keys = ['manual', 'quick', 'built', 'shortcuts', 'trouble', 'limits', 'privacy', 'about'];
  const content = el('div', { class: 'helpc' });
  const nav = el('div', { class: 'helpnav' });
  const show = (k) => { content.innerHTML = `<h2>${HELP[k].title}</h2>` + HELP[k].html; for (const b of nav.children) b.classList.toggle('on', b.dataset.k === k); content.scrollTop = 0; };
  for (const k of keys) { const b = el('button', { onclick: () => show(k) }, HELP[k].title); b.dataset.k = k; nav.append(b); }
  nav.append(el('button', { onclick: () => packagesDialog() }, 'Python Packages Check'));
  modal('Help', el('div', { class: 'help' }, nav, content), { wide: true });
  show(key || 'manual');
}
export async function packagesDialog() {
  const body = el('div', { class: 'form' }, el('p', {}, 'Checking…'));
  modal('Python Packages Check', body);
  try {
    const r = await fetch('api/env', { cache: 'no-store' });
    if (!r.ok) throw new Error();
    const env = await r.json();
    body.innerHTML = '';
    body.append(el('table', { class: 'kbd' },
      el('tr', {}, el('td', {}, 'Python'), el('td', {}, env.python)),
      el('tr', {}, el('td', {}, 'System'), el('td', {}, env.platform)),
      el('tr', {}, el('td', {}, 'App folder'), el('td', { class: 'small' }, env.folder)),
      el('tr', {}, el('td', {}, 'Window'), el('td', {}, env.browser || 'default browser')),
      ...env.packages.map((p) => el('tr', {}, el('td', {}, p.name), el('td', {}, p.ok ? '✓ ' + (p.version || 'available') : '✗ missing' + (p.optional ? ' (optional)' : ''))))),
    hint(env.packages.every((p) => p.ok || p.optional) ? '✓ Everything Photo Studio needs is installed. It uses only Python’s standard library; nothing to install.' : 'Something is missing. See Help › Troubleshooting.'));
  } catch {
    body.innerHTML = '';
    body.append(el('p', {}, 'Not needed here: this is the phone/web version. It runs entirely in the browser and uses no Python.'),
      hint('On a computer, Photo Studio is started with its launcher (uses Python 3, standard library only).'));
  }
}
export async function desktopShortcut() {
  try {
    const r = await fetch('api/shortcut', { method: 'POST' });
    const j = await r.json();
    if (!r.ok || !j.ok) throw new Error(j.error || 'failed');
    toast('Shortcut created: ' + j.path, 5000);
  } catch (e) {
    if (A.isDesktopApp) { toast('Could not create the shortcut: ' + e.message, 6000); return; }
    installDialog();
  }
}
export function installDialog() {
  modal('Install on your phone or computer', el('div', { class: 'helpc' }, el('div', { html: HELP.quick.html.split('<h3>Install on your phone</h3>')[1] || '' }),
    el('h3', {}, 'Computer'), el('p', {}, 'Download PhotoStudio.zip from github.com/moinulshdu/PhotoStudio/releases/latest, unzip it, double-click “Photo Studio (Windows).bat” or “Photo Studio (macOS).command”, then use Tools › Create Desktop Shortcut.')));
}
export async function resetAll() {
  if (!A.img) return;
  if (!await confirmBox('Reset all edits', 'Remove all edits from this photo, including crop, masks and heal spots? (You can undo.)', 'Reset')) return;
  const ns = defaultSettings();
  replaceSettings(ns, true);
  toast('All edits reset.');
}
export async function clearStorage() {
  if (!await confirmBox('Clear saved edits', 'Delete the saved edits of all photos on this device? Favorites and presets are kept.', 'Delete')) return;
  await clearSavedEdits(); toast('Saved edits cleared.');
}
export function photoInfo() {
  if (!A.img) return;
  const i = A.img.info || {}, m = A.img.meta || {};
  const rows = [['File', A.img.name], ['Type', `${i.format || A.img.kind} · ${i.bits || '?'}-bit${i.sampleFormat ? ' ' + i.sampleFormat : ''}`], ['Size', `${A.engine.W} × ${A.engine.H} px`], ['Data', encoding()],
    ['Camera', i.camera || [m.Make, m.Model].filter(Boolean).join(' ')], ['Lens', m.LensModel], ['Exposure', m.ExposureTime ? (m.ExposureTime < 1 ? '1/' + Math.round(1 / m.ExposureTime) : m.ExposureTime) + ' s' : ''],
    ['Aperture', m.FNumber ? 'f/' + (+m.FNumber).toFixed(1) : ''], ['ISO', m.ISO], ['Focal length', m.FocalLength ? Math.round(m.FocalLength) + ' mm' : ''], ['Date', m.DateTimeOriginal],
    ['Location', m.GPS ? `${m.GPS.lat.toFixed(5)}, ${m.GPS.lon.toFixed(5)}` : ''], ['Object', i.object], ['Telescope', i.telescope]].filter(([, v]) => v);
  modal('Photo info', el('table', { class: 'kbd' }, ...rows.map(([k, v]) => el('tr', {}, el('td', {}, k), el('td', {}, String(v))))));
}
void editKey; void maskBits; void pngToGray; void openImage;
