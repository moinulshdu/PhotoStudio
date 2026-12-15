// Markup: pen, highlighter, lines, arrows, shapes, speech bubbles, text and signatures.
// Items live in settings.markup in output-normalized coordinates (0..1 of the edited photo),
// so they stay put when you zoom and are drawn at full resolution on export.
import { A, emit, commit, requestRender, screenToOut, viewMetrics } from './core.js';
import { el, icon, section, button, sliderRow, segmented, toggle, hint, toast, modal, ask } from './ui.js';
import { uid } from './panels.js';

export const COLORS = ['#ffffff', '#000000', '#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#0a84ff', '#af52de', '#ff2d92', '#8e8e93'];
export const FONTS = { sans: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', serif: 'Georgia, "Times New Roman", serif', mono: 'ui-monospace, Menlo, Consolas, monospace', hand: '"Bradley Hand", "Segoe Print", "Comic Sans MS", cursive' };
const SCRIPT_FONTS = ['Snell Roundhand', 'Zapfino', 'Bradley Hand', 'Segoe Script', 'Lucida Handwriting', 'Brush Script MT', 'Savoye LET', 'cursive'];
export const TOOLS = [
  ['select', 'Select', 'select'], ['pen', 'Pen', 'pen'], ['highlighter', 'Highlighter', 'hl'], ['line', 'Line', 'line'], ['arrow', 'Arrow', 'arrow'],
  ['rect', 'Rectangle', 'rect'], ['ellipse', 'Oval', 'ellipse'], ['bubble', 'Speech bubble', 'bubble'], ['text', 'Text', 'text'],
];

export function mk() {
  A.mk ??= { tool: 'select', color: '#ff3b30', width: 0.006, opacity: 100, fill: false, size: 0.05, font: 'sans', bold: true, bg: false };
  return A.mk;
}
export function selItem() { return A.S.markup.find((i) => i.id === A.selMark); }

// ---------------------------------------------------------------- drawing
const imgCache = new Map();
export function getImg(src) {
  let im = imgCache.get(src);
  if (!im) { im = new Image(); im.src = src; im.onload = () => requestRender(); imgCache.set(src, im); }
  return im;
}
export async function preloadImages(items) {
  await Promise.all(items.filter((i) => i.type === 'image').map((i) => { const im = getImg(i.src); return im.complete ? null : im.decode().catch(() => {}); }));
}
const tinted = new Map();
function tintedImg(src, color) {
  const key = src.length + ':' + src.slice(-40) + color;
  let c = tinted.get(key);
  const im = getImg(src);
  if (!c && im.complete && im.naturalWidth) {
    c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
    const g = c.getContext('2d'); g.drawImage(im, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
    tinted.set(key, c);
  }
  return c || im;
}

// Draw items into a context whose (0,0) is the photo's top-left and size W×H px.
export function drawMarkup(g, items, W, H) {
  const S = Math.min(W, H);
  for (const it of items) {
    g.save();
    g.globalAlpha = (it.opacity ?? 100) / 100;
    const lw = Math.max(1, (it.width || 0.006) * S);
    g.lineWidth = lw; g.strokeStyle = it.color; g.fillStyle = it.color; g.lineCap = 'round'; g.lineJoin = 'round';
    const X = (u) => u * W, Y = (v) => v * H;
    if (it.type === 'pen' || it.type === 'highlighter') {
      if (it.type === 'highlighter') { g.globalAlpha *= 0.4; g.lineCap = 'butt'; g.lineWidth = lw * 3; }
      const p = it.pts;
      g.beginPath();
      if (p.length === 1) { g.arc(X(p[0][0]), Y(p[0][1]), g.lineWidth / 2, 0, 7); g.fill(); }
      else {
        g.moveTo(X(p[0][0]), Y(p[0][1]));
        for (let i = 1; i < p.length - 1; i++) { const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2; g.quadraticCurveTo(X(p[i][0]), Y(p[i][1]), X(mx), Y(my)); }
        g.lineTo(X(p[p.length - 1][0]), Y(p[p.length - 1][1]));
        g.stroke();
      }
    } else if (it.type === 'line' || it.type === 'arrow') {
      const x0 = X(it.x0), y0 = Y(it.y0), x1 = X(it.x1), y1 = Y(it.y1);
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      if (it.type === 'arrow') {
        const a = Math.atan2(y1 - y0, x1 - x0), L = Math.max(10, lw * 4.5);
        g.beginPath(); g.moveTo(x1, y1);
        g.lineTo(x1 - L * Math.cos(a - 0.45), y1 - L * Math.sin(a - 0.45));
        g.lineTo(x1 - L * Math.cos(a + 0.45), y1 - L * Math.sin(a + 0.45));
        g.closePath(); g.fill();
      }
    } else if (it.type === 'rect' || it.type === 'ellipse' || it.type === 'bubble') {
      const x = X(Math.min(it.x0, it.x1)), y = Y(Math.min(it.y0, it.y1)), w = Math.abs(X(it.x1) - X(it.x0)), h = Math.abs(Y(it.y1) - Y(it.y0));
      g.beginPath();
      if (it.type === 'rect') g.rect(x, y, w, h);
      else if (it.type === 'ellipse') g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      else bubblePath(g, x, y, w, h);
      if (it.fill) g.fill(); else g.stroke();
    } else if (it.type === 'text') {
      const fs = Math.max(6, (it.size || 0.05) * S);
      g.font = `${it.bold ? '700' : '400'} ${fs}px ${FONTS[it.font] || FONTS.sans}`;
      g.textBaseline = 'top';
      const lines = String(it.text || '').split('\n');
      const lh = fs * 1.2;
      const tw = Math.max(...lines.map((l) => g.measureText(l).width));
      const x = X(it.x), y = Y(it.y);
      if (it.bg) {
        g.save(); g.globalAlpha *= 0.85; g.fillStyle = it.color === '#000000' ? '#ffffff' : '#000000';
        const pad = fs * 0.3; roundRect(g, x - pad, y - pad, tw + pad * 2, lh * lines.length + pad * 2 - fs * 0.2, fs * 0.25); g.fill(); g.restore();
      } else { g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = fs * 0.08; }
      lines.forEach((l, i) => g.fillText(l, x, y + i * lh));
      it._w = tw / W; it._h = (lh * lines.length) / H;
    } else if (it.type === 'image') {
      const im = it.tint ? tintedImg(it.src, it.tint) : getImg(it.src);
      if ((im.complete === undefined || im.complete) && (im.naturalWidth || im.width)) g.drawImage(im, X(it.x), Y(it.y), it.w * W, it.h * H);
    }
    g.restore();
  }
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function bubblePath(g, x, y, w, h) {
  const r = Math.min(w, h) * 0.25, bh = h * 0.78;
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + bh, r); g.arcTo(x + w, y + bh, x, y + bh, r);
  g.lineTo(x + w * 0.38, y + bh); g.lineTo(x + w * 0.2, y + h); g.lineTo(x + w * 0.24, y + bh);
  g.arcTo(x, y + bh, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

export function bbox(it) {
  if (it.type === 'pen' || it.type === 'highlighter') {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const [u, v] of it.pts) { x0 = Math.min(x0, u); y0 = Math.min(y0, v); x1 = Math.max(x1, u); y1 = Math.max(y1, v); }
    return { x0, y0, x1, y1 };
  }
  if (it.type === 'text') return { x0: it.x, y0: it.y, x1: it.x + (it._w || 0.2), y1: it.y + (it._h || 0.06) };
  if (it.type === 'image') return { x0: it.x, y0: it.y, x1: it.x + it.w, y1: it.y + it.h };
  return { x0: Math.min(it.x0, it.x1), y0: Math.min(it.y0, it.y1), x1: Math.max(it.x0, it.x1), y1: Math.max(it.y0, it.y1) };
}
function moveItem(it, du, dv) {
  if (it.pts) it.pts = it.pts.map(([u, v]) => [u + du, v + dv]);
  for (const k of ['x', 'x0', 'x1']) if (k in it) it[k] += du;
  for (const k of ['y', 'y0', 'y1']) if (k in it) it[k] += dv;
}
// scale an item so its bbox goes from b to nb (top-left anchored)
function scaleItem(it, b, nb, orig) {
  const sx = (nb.x1 - nb.x0) / Math.max(1e-6, b.x1 - b.x0), sy = (nb.y1 - nb.y0) / Math.max(1e-6, b.y1 - b.y0);
  const mx = (u) => nb.x0 + (u - b.x0) * sx, my = (v) => nb.y0 + (v - b.y0) * sy;
  if (orig.pts) it.pts = orig.pts.map(([u, v]) => [mx(u), my(v)]);
  for (const k of ['x0', 'x1']) if (k in orig) it[k] = mx(orig[k]);
  for (const k of ['y0', 'y1']) if (k in orig) it[k] = my(orig[k]);
  if (orig.type === 'image') { it.x = nb.x0; it.y = nb.y0; it.w = orig.w * sx; it.h = orig.h * sy; }
  if (orig.type === 'text') { it.size = orig.size * sx; it.x = nb.x0; it.y = nb.y0; }
}

// ---------------------------------------------------------------- overlay (screen) drawing
export function drawMarkupOverlay(g, m) {
  const r = { x: m.offX, y: m.offY, w: m.G.outW * m.scale, h: m.G.outH * m.scale };
  g.save(); g.translate(r.x, r.y);
  drawMarkup(g, A.S.markup, r.w, r.h);
  if (A.mkDraft) drawMarkup(g, [A.mkDraft], r.w, r.h);
  const it = A.tab === 'markup' ? selItem() : null;
  if (it) {
    const b = bbox(it);
    const x = b.x0 * r.w - 6, y = b.y0 * r.h - 6, w = (b.x1 - b.x0) * r.w + 12, h = (b.y1 - b.y0) * r.h + 12;
    g.setLineDash([5, 4]); g.strokeStyle = '#4da3ff'; g.lineWidth = 1.5; g.strokeRect(x, y, w, h); g.setLineDash([]);
    g.fillStyle = '#4da3ff'; g.beginPath(); g.arc(x + w, y + h, 9, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
  }
  g.restore();
}

// ---------------------------------------------------------------- interaction
function outNorm(ev) { const [ox, oy, m] = screenToOut(ev.clientX, ev.clientY); return [ox / m.G.outW, oy / m.G.outH, m]; }
export function markupDown(e) {
  const t = mk();
  const [u, v, m] = outNorm(e);
  const sel = selItem();
  // resize handle of selected item
  if (sel) {
    const b = bbox(sel);
    const hx = m.offX + b.x1 * m.G.outW * m.scale + 6, hy = m.offY + b.y1 * m.G.outH * m.scale + 6;
    const vp = document.getElementById('viewport').getBoundingClientRect();
    if (Math.hypot(e.clientX - vp.left - hx, e.clientY - vp.top - hy) < 26) {
      const orig = JSON.parse(JSON.stringify(sel));
      const keepAspect = sel.type === 'image' || sel.type === 'text';
      return {
        move: (ev) => {
          const [u2, v2] = outNorm(ev);
          let x1 = Math.max(b.x0 + 0.01, u2 - 6 / (m.G.outW * m.scale)), y1 = Math.max(b.y0 + 0.01, v2 - 6 / (m.G.outH * m.scale));
          if (keepAspect) { const s = (x1 - b.x0) / Math.max(1e-6, b.x1 - b.x0); y1 = b.y0 + (b.y1 - b.y0) * s; }
          scaleItem(sel, b, { x0: b.x0, y0: b.y0, x1, y1 }, orig); requestRender();
        },
        up: () => { commit(); emit('refresh'); },
      };
    }
  }
  if (t.tool === 'select') {
    const hit = [...A.S.markup].reverse().find((it) => { const b = bbox(it); const pad = 0.015; return u >= b.x0 - pad && u <= b.x1 + pad && v >= b.y0 - pad && v <= b.y1 + pad; });
    if (!hit) { return { up: (ev, tap) => { if (tap && A.selMark) { A.selMark = null; emit('refresh'); requestRender(); } } }; }
    const wasSel = A.selMark === hit.id;
    A.selMark = hit.id; emit('refresh'); requestRender();
    let last = [u, v], moved = false;
    return {
      move: (ev) => { const [u2, v2] = outNorm(ev); moveItem(hit, u2 - last[0], v2 - last[1]); last = [u2, v2]; moved = true; requestRender(); },
      up: async (ev, tap) => {
        if (moved) commit();
        else if (tap && wasSel && hit.type === 'text') await editText(hit);
      },
    };
  }
  const base = { id: uid(), color: t.color, width: t.width, opacity: t.opacity };
  if (t.tool === 'text') {
    return { up: async (ev, tap) => { if (!tap) return; const r = await ask('Add text', [{ label: 'Text', value: '' }], 'Add'); if (!r || !r[0]) return;
      const it = { ...base, type: 'text', text: r[0], x: u, y: v, size: t.size, font: t.font, bold: t.bold, bg: t.bg };
      A.S.markup.push(it); A.selMark = it.id; commit(); emit('refresh'); requestRender(); } };
  }
  const it = t.tool === 'pen' || t.tool === 'highlighter' ? { ...base, type: t.tool, pts: [[u, v]] }
    : { ...base, type: t.tool, x0: u, y0: v, x1: u, y1: v, fill: t.fill };
  A.mkDraft = it;
  return {
    move: (ev) => {
      const [u2, v2] = outNorm(ev);
      if (it.pts) { const p = it.pts[it.pts.length - 1]; if (Math.hypot(u2 - p[0], v2 - p[1]) > 0.0015) it.pts.push([u2, v2]); }
      else { it.x1 = u2; it.y1 = v2; if (ev.shiftKey && (it.type === 'rect' || it.type === 'ellipse')) { const d = Math.max(Math.abs(u2 - u), Math.abs(v2 - v)); it.x1 = u + Math.sign(u2 - u) * d; it.y1 = v + Math.sign(v2 - v) * d * m.G.outW / m.G.outH; } }
      requestRender();
    },
    cancel: () => { A.mkDraft = null; requestRender(); },
    up: () => {
      A.mkDraft = null;
      const b = bbox(it);
      if (!it.pts && Math.hypot(b.x1 - b.x0, b.y1 - b.y0) < 0.005) { requestRender(); return; }
      A.S.markup.push(it); commit(); requestRender();
    },
  };
}
async function editText(it) {
  const r = await ask('Edit text', [{ label: 'Text', value: it.text }], 'Save');
  if (r) { it.text = r[0]; if (!it.text) A.S.markup = A.S.markup.filter((x) => x !== it); commit(); requestRender(); emit('refresh'); }
}

// ---------------------------------------------------------------- panels
export function secMarkupTools() {
  const t = mk();
  const grid = el('div', { class: 'chips' });
  for (const [id, label] of TOOLS) grid.append(el('button', { class: 'chip' + (t.tool === id ? ' on' : ''), onclick: () => { t.tool = id; if (id !== 'select') A.selMark = null; emit('refresh'); requestRender(); } }, label));
  return section('Tool', grid, hint(t.tool === 'select' ? 'Tap an item to select it, drag to move, drag the blue dot to resize. Tap selected text to edit it.' : t.tool === 'text' ? 'Tap the photo where the text should go.' : 'Draw on the photo with one finger. Two fingers move and zoom.'));
}
export function secMarkupStyle() {
  const t = mk(), it = selItem();
  const apply = (k, v, final = true) => { t[k] = v; if (it && k in it || (it && ['color', 'width', 'opacity', 'fill', 'size', 'font', 'bold', 'bg'].includes(k))) { it[k] = v; if (final) commit(); requestRender(); } };
  const colors = el('div', { class: 'swatches' });
  for (const c of COLORS) colors.append(el('button', { class: 'sw' + ((it?.color || t.color) === c ? ' on' : ''), style: { background: c }, 'aria-label': c, onclick: () => { apply('color', c); emit('refresh'); } }));
  const isText = it ? it.type === 'text' : t.tool === 'text';
  const isImg = it?.type === 'image';
  return section(it ? 'Selected item' : 'Style', isImg ? null : colors,
    isImg ? el('div', { class: 'row' }, el('span', { class: 'small muted' }, 'Ink color:'), ...['', '#000000', '#ffffff', '#0a84ff', '#ff3b30'].map((c) => el('button', { class: 'sw' + ((it.tint || '') === c ? ' on' : ''), style: { background: c || 'linear-gradient(135deg,#fff 45%,#f33 50%,#fff 55%)' }, onclick: () => { it.tint = c || null; commit(); requestRender(); emit('refresh'); } }))) : null,
    !isText && !isImg ? sliderRow({ label: 'Thickness', min: 1, max: 40, step: 1, def: 6 }, () => Math.round((it?.width ?? t.width) * 1000), (v, f) => apply('width', v / 1000, f)) : null,
    isText ? sliderRow({ label: 'Text size', min: 1, max: 30, step: 0.5, def: 5 }, () => (it?.size ?? t.size) * 100, (v, f) => apply('size', v / 100, f)) : null,
    isText ? segmented([['sans', 'Sans'], ['serif', 'Serif'], ['mono', 'Mono'], ['hand', 'Hand']], () => it?.font ?? t.font, (v) => apply('font', v)) : null,
    isText ? el('div', { class: 'row' }, toggle('Bold', () => it?.bold ?? t.bold, (v) => apply('bold', v)), toggle('Background', () => it?.bg ?? t.bg, (v) => apply('bg', v))) : null,
    !isText && !isImg && (!it || ['rect', 'ellipse', 'bubble'].includes(it.type)) ? toggle('Filled shapes', () => it?.fill ?? t.fill, (v) => apply('fill', v)) : null,
    sliderRow({ label: 'Opacity', min: 5, max: 100, step: 1, def: 100 }, () => it?.opacity ?? t.opacity, (v, f) => apply('opacity', v, f)),
    it ? el('div', { class: 'row' },
      button('Delete', () => deleteSelected()),
      button('Duplicate', () => { const c = JSON.parse(JSON.stringify(it)); c.id = uid(); moveItemCopy(c); A.S.markup.push(c); A.selMark = c.id; commit(); requestRender(); emit('refresh'); }),
      button('To front', () => { A.S.markup = [...A.S.markup.filter((x) => x !== it), it]; commit(); requestRender(); }),
      it.type === 'text' ? button('Edit text', () => editText(it)) : null) : null,
    !it && A.S.markup.length ? el('div', { class: 'row-end' }, button('Remove all markup', () => { A.S.markup = []; A.selMark = null; commit(); requestRender(); emit('refresh'); })) : null);
}
function moveItemCopy(c) { moveItem(c, 0.02, 0.02); }
export function deleteSelected() {
  if (!A.selMark) return;
  A.S.markup = A.S.markup.filter((x) => x.id !== A.selMark); A.selMark = null; commit(); requestRender(); emit('refresh');
}

// ---------------------------------------------------------------- signatures
function sigs() { try { return JSON.parse(localStorage.getItem('ps.signatures')) || []; } catch { return []; } }
function saveSigs(l) { try { localStorage.setItem('ps.signatures', JSON.stringify(l)); } catch { toast('Not enough storage for more signatures. Delete one first.'); } }
export function secSignature() {
  const list = el('div', { class: 'siglist' });
  const l = sigs();
  l.forEach((s, i) => list.append(el('div', { class: 'sigitem' },
    el('button', { class: 'sigbtn', onclick: () => placeSignature(s.src), title: 'Add to photo' }, el('img', { src: s.src, alt: 'Signature' })),
    el('button', { class: 'iconbtn sigdel', 'aria-label': 'Delete signature', onclick: () => { l.splice(i, 1); saveSigs(l); emit('refresh'); } }, icon('trash', 14)))));
  return section('Signatures', l.length ? list : hint('No saved signatures yet. Create one below; it is kept on this device for every photo.'),
    el('div', { class: 'row' }, button('Draw…', drawSignature), button('Type…', typeSignature), button('Upload…', uploadSignature)),
    l.length ? hint('Tap a signature to add it. Then drag to move, use the blue dot to resize, and set its ink color in Style.') : null);
}
export function placeSignature(src) {
  const im = getImg(src);
  const go = () => {
    const m = viewMetrics();
    const ar = (im.naturalHeight / im.naturalWidth) * (m.G.outW / m.G.outH);
    const w = 0.3, h = w * ar;
    const it = { id: uid(), type: 'image', src, x: 0.65 - w / 2, y: Math.min(0.92 - h, 0.82), w, h, opacity: 100, tint: null };
    A.S.markup.push(it); A.selMark = it.id; mk().tool = 'select'; commit(); requestRender(); emit('refresh');
  };
  if (im.complete && im.naturalWidth) go(); else im.onload = () => { go(); requestRender(); };
}
function trimToDataURL(c) {
  const g = c.getContext('2d'); const d = g.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const pad = 6; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(c.width - 1, x1 + pad); y1 = Math.min(c.height - 1, y1 + pad);
  const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
  o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
  return o.toDataURL('image/png');
}
function addSig(src) { if (!src) { toast('The signature is empty.'); return; } const l = sigs(); l.push({ src, t: Date.now() }); saveSigs(l); emit('refresh'); placeSignature(src); }
function drawSignature() {
  const c = el('canvas', { class: 'sigpad', width: 1200, height: 450 });
  const g = c.getContext('2d'); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#000'; g.lineWidth = 7;
  let last = null;
  const pos = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
  c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); last = pos(e); g.beginPath(); g.arc(last[0], last[1], 3.5, 0, 7); g.fillStyle = '#000'; g.fill(); });
  c.addEventListener('pointermove', (e) => { if (!last) return; const p = pos(e); const w = Math.max(3, Math.min(9, 9 - Math.hypot(p[0] - last[0], p[1] - last[1]) * 0.08)); g.lineWidth = w; g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(p[0], p[1]); g.stroke(); last = p; });
  c.addEventListener('pointerup', () => { last = null; });
  const d = modal('Draw your signature', el('div', { class: 'form' }, c, hint('Sign with your finger, a stylus or the mouse.'),
    el('div', { class: 'row-end' }, button('Clear', () => g.clearRect(0, 0, c.width, c.height)), button('Save signature', () => { const src = trimToDataURL(c); d.close(); addSig(src); }, 'primary'))));
}
function typeSignature() {
  const input = el('input', { type: 'text', value: 'Md Moinul Islam', placeholder: 'Your name' });
  const prev = el('div', { class: 'sigprev' });
  let font = SCRIPT_FONTS[0];
  const render = () => { prev.innerHTML = ''; for (const f of SCRIPT_FONTS) prev.append(el('button', { class: 'sigfont' + (f === font ? ' on' : ''), style: { fontFamily: `"${f}", cursive` }, onclick: () => { font = f; render(); } }, input.value || 'Signature')); };
  input.oninput = render; render();
  const d = modal('Type your signature', el('div', { class: 'form' }, input, el('div', { class: 'sub' }, 'Choose a style'), prev,
    el('div', { class: 'row-end' }, button('Save signature', () => {
      const c = document.createElement('canvas'); c.width = 2400; c.height = 400;
      const g = c.getContext('2d'); g.font = `160px "${font}", cursive`; g.fillStyle = '#000'; g.textBaseline = 'middle'; g.fillText(input.value, 40, 200);
      const src = trimToDataURL(c); d.close(); addSig(src);
    }, 'primary'))));
}
function uploadSignature() {
  const fi = el('input', { type: 'file', accept: 'image/*' });
  fi.onchange = async () => {
    const f = fi.files[0]; if (!f) return;
    let bmp;
    try { bmp = await createImageBitmap(f); } catch { toast('This image cannot be opened here. Use PNG or JPEG.'); return; }
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d'); g.drawImage(bmp, 0, 0, c.width, c.height);
    const preview = el('img', { class: 'sigupl' });
    let removeBg = true;
    const make = () => {
      const o = document.createElement('canvas'); o.width = c.width; o.height = c.height;
      const og = o.getContext('2d'); og.drawImage(c, 0, 0);
      if (removeBg) {
        const id = og.getImageData(0, 0, o.width, o.height), d = id.data;
        for (let i = 0; i < d.length; i += 4) {
          const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          const a = Math.max(0, Math.min(1, (235 - l) / 90));
          d[i + 3] = Math.round(d[i + 3] * a);
        }
        og.putImageData(id, 0, 0);
      }
      return o;
    };
    const upd = () => { preview.src = make().toDataURL('image/png'); };
    upd();
    const d = modal('Upload signature', el('div', { class: 'form' }, el('div', { class: 'checker' }, preview),
      toggle('Remove white paper background', () => removeBg, (v) => { removeBg = v; upd(); }),
      hint('A photo or scan of your signature on white paper works well.'),
      el('div', { class: 'row-end' }, button('Save signature', () => { const src = trimToDataURL(make()); d.close(); addSig(src); }, 'primary'))));
  };
  fi.click();
}
void icon;
