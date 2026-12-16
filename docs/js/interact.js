// Touch / mouse interaction on the photo, and the overlay (crop box, mask handles, heal spots...).
import { A, on, emit, viewMetrics, screenToOut, screenToSrc, srcToScreen, requestRender, commit, changed, zoomAt, setZoom, clampView, getMask, maskBits, geometry, encoding } from './core.js';
import { outToSrc } from './geometry.js';
import { aspectValue, syncHeal } from './panels.js';
import { autoSource } from './heal.js';
import { halfTable } from './half.js';
import { buildUniforms } from './params.js';
import { toast, ask } from './ui.js';
import { markupDown, drawMarkupOverlay } from './markup.js';
import { layersDown, drawLayersOverlay } from './layers.js';
import { particlesDown, particlesTap, drawParticlesOverlay } from './particles.js';

let ov, octx;
const P = new Map();
let gesture = null;
let lastTap = { t: 0, x: 0, y: 0 };

export function initInteraction(overlayCanvas) {
  ov = overlayCanvas; octx = ov.getContext('2d');
  ov.addEventListener('pointerdown', down);
  ov.addEventListener('pointermove', move);
  ov.addEventListener('pointerup', up);
  ov.addEventListener('pointercancel', up);
  ov.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { A.cursor = null; drawOverlay(); } });
  ov.addEventListener('wheel', (e) => {
    if (!A.img) return; e.preventDefault();
    const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022));
    zoomAt(e.clientX, e.clientY, f);
  }, { passive: false });
  ov.addEventListener('contextmenu', (e) => e.preventDefault());
  on('overlay', drawOverlay);
  new ResizeObserver(() => { requestRender(); }).observe(ov.parentElement);
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function local(e) { const r = ov.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

function down(e) {
  if (!A.img) return;
  ov.setPointerCapture(e.pointerId);
  P.set(e.pointerId, { x: e.clientX, y: e.clientY, t: Date.now(), x0: e.clientX, y0: e.clientY });
  if (P.size === 2) {
    if (gesture?.type === 'tool' && gesture.cancel) gesture.cancel();
    const [a, b] = [...P.values()];
    const m = viewMetrics();
    const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const [ox, oy] = screenToOut(c.x, c.y);
    gesture = { type: 'pinch', d0: dist(a, b), s0: m.scale, ox, oy };
    return;
  }
  if (P.size > 2) return;
  const g = toolDown(e);
  if (g) { gesture = { type: 'tool', ...g }; return; }
  const m = viewMetrics();
  gesture = { type: 'pan', x0: e.clientX, y0: e.clientY, cx0: A.view.cx, cy0: A.view.cy, scale: m.scale, fit: m.fit };
}

function move(e) {
  if (!A.img) return;
  if (!P.has(e.pointerId)) {
    if (e.pointerType === 'mouse' && (A.tool === 'brush')) { A.cursor = local(e); drawOverlay(); }
    return;
  }
  const p = P.get(e.pointerId); p.x = e.clientX; p.y = e.clientY;
  if (!gesture) return;
  if (gesture.type === 'pinch' && P.size >= 2) {
    const [a, b] = [...P.values()];
    const m = viewMetrics();
    const ns = Math.min(16, Math.max(m.fit * 0.5, gesture.s0 * dist(a, b) / gesture.d0));
    const vp = ov.getBoundingClientRect();
    const cx = (a.x + b.x) / 2 - vp.left, cy = (a.y + b.y) / 2 - vp.top;
    A.view.scale = ns;
    A.view.cx = gesture.ox - (cx - m.vw / 2) / ns;
    A.view.cy = gesture.oy - (cy - m.vh / 2) / ns;
    clampView(); requestRender(true);
  } else if (gesture.type === 'pan') {
    if (!A.view.scale) { A.view.scale = gesture.scale; }
    A.view.cx = gesture.cx0 - (e.clientX - gesture.x0) / gesture.scale;
    A.view.cy = gesture.cy0 - (e.clientY - gesture.y0) / gesture.scale;
    clampView(); requestRender(true);
  } else if (gesture.type === 'tool') {
    if (e.pointerType === 'mouse' || A.tool === 'brush') A.cursor = local(e);
    gesture.move?.(e);
  }
}

function up(e) {
  const p = P.get(e.pointerId);
  P.delete(e.pointerId);
  if (!gesture || !p) return;
  const moved = Math.hypot(p.x - p.x0, p.y - p.y0);
  const quick = Date.now() - p.t < 350;
  if (gesture.type === 'tool') { gesture.up?.(e, moved < 8 && quick); if (!P.size) gesture = null; if (e.pointerType !== 'mouse') A.cursor = null; drawOverlay(); return; }
  if (gesture.type === 'pinch') { if (P.size < 2) gesture = null; return; }
  if (gesture.type === 'pan') {
    gesture = null;
    if (moved < 8 && quick) {
      const now = Date.now();
      if (now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
        lastTap.t = 0;
        const m = viewMetrics();
        if (Math.abs(m.scale - m.fit) / m.fit < 0.05) { const target = 1 / (window.devicePixelRatio || 1) / m.G.rotS[2]; zoomAt(e.clientX, e.clientY, Math.max(target, m.fit * 2) / m.scale); }
        else setZoom('fit');
      } else { lastTap = { t: now, x: e.clientX, y: e.clientY }; if (A.tab === 'particles') particlesTap(e); }
    }
    requestRender();
  }
}

// ---------------------------------------------------------------- tools
function toolDown(e) {
  if (A.tab === 'crop') return cropDown(e);
  if (A.tab === 'markup') return markupDown(e);
  if (A.tab === 'layers') return layersDown(e);
  if (A.tab === 'heal') return healDown(e);
  if (A.tab === 'masks') {
    const m = getMask(A.selMask);
    if (!m) return null;
    if (A.tool === 'brush') return brushDown(e, m);
    if (A.tool === 'pickColor') return { up: (ev, tap) => { if (tap) pickColor(ev, m); } };
    const c = m.comps[A.selComp];
    if (c?.type === 'linear') return linearDown(e, c);
    if (c?.type === 'radial') return radialDown(e, c);
  }
  if (A.tab === 'particles') return particlesDown(e);
  if (A.tool === 'inspect') return { up: (ev, tap) => { if (tap) inspect(ev); } };
  if (A.tool === 'calibrate' || A.tool === 'measure') return lineDown(e);
  return null;
}

// ---- crop
function cropRectScreen(m) {
  const c = A.S.geometry.crop;
  const x = m.offX + c.x * m.G.outW * m.scale, y = m.offY + c.y * m.G.outH * m.scale;
  return { x, y, w: c.w * m.G.outW * m.scale, h: c.h * m.G.outH * m.scale };
}
function cropDown(e) {
  const m = viewMetrics();
  const r = cropRectScreen(m), p = local(e);
  const near = 26;
  const L = Math.abs(p.x - r.x) < near, R = Math.abs(p.x - (r.x + r.w)) < near, T = Math.abs(p.y - r.y) < near, B = Math.abs(p.y - (r.y + r.h)) < near;
  const inX = p.x > r.x - near && p.x < r.x + r.w + near, inY = p.y > r.y - near && p.y < r.y + r.h + near;
  let mode = null;
  if (inX && inY) {
    if ((L || R) && (T || B)) mode = (T ? 't' : 'b') + (L ? 'l' : 'r');
    else if (L) mode = 'l'; else if (R) mode = 'r'; else if (T) mode = 't'; else if (B) mode = 'b';
    else if (p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) mode = 'move';
  }
  if (!mode) return null;
  const c0 = { ...A.S.geometry.crop };
  const asp = aspectValue(A.S.geometry.aspect);
  const ratio = asp === null ? null : asp * m.G.frameH / m.G.frameW; // in normalized units w/h
  return {
    move: (ev) => {
      const q = local(ev);
      const dx = (q.x - p.x) / (m.G.outW * m.scale), dy = (q.y - p.y) / (m.G.outH * m.scale);
      let { x, y, w, h } = c0;
      if (mode === 'move') { x = Math.min(1 - w, Math.max(0, x + dx)); y = Math.min(1 - h, Math.max(0, y + dy)); }
      else {
        let x1 = x + w, y1 = y + h;
        if (mode.includes('l')) x = Math.min(x1 - 0.03, Math.max(0, x + dx));
        if (mode.includes('r')) x1 = Math.max(x + 0.03, Math.min(1, x1 + dx));
        if (mode.includes('t')) y = Math.min(y1 - 0.03, Math.max(0, y + dy));
        if (mode.includes('b')) y1 = Math.max(y + 0.03, Math.min(1, y1 + dy));
        w = x1 - x; h = y1 - y;
        if (ratio) {
          const L = mode.includes('l'), T = mode.includes('t');
          if (mode.length === 2) {
            const ax = L ? c0.x + c0.w : c0.x, ay = T ? c0.y + c0.h : c0.y;
            let nw = Math.max(0.03, w);
            const maxW = L ? ax : 1 - ax, maxH = T ? ay : 1 - ay;
            nw = Math.min(nw, maxW, maxH * ratio);
            const nh = nw / ratio;
            x = L ? ax - nw : ax; y = T ? ay - nh : ay; w = nw; h = nh;
          } else if (mode === 'l' || mode === 'r') {
            const cy = c0.y + c0.h / 2;
            let nw = Math.min(w, ratio);
            nw = Math.min(nw, mode === 'l' ? c0.x + c0.w : 1 - c0.x);
            const nh = nw / ratio;
            x = mode === 'l' ? c0.x + c0.w - nw : c0.x; w = nw; h = nh;
            y = Math.min(1 - nh, Math.max(0, cy - nh / 2));
          } else {
            const cx = c0.x + c0.w / 2;
            let nh = Math.min(h, 1 / ratio);
            nh = Math.min(nh, mode === 't' ? c0.y + c0.h : 1 - c0.y);
            const nw = nh * ratio;
            y = mode === 't' ? c0.y + c0.h - nh : c0.y; h = nh; w = nw;
            x = Math.min(1 - nw, Math.max(0, cx - nw / 2));
          }
        }
      }
      A.S.geometry.crop = { x, y, w, h };
      requestRender(true);
    },
    up: () => commit(),
  };
}

// ---- brush
function brushDown(e, m) {
  const eng = A.engine;
  const b = maskBits(m.id);
  const before = { add: b.add.slice(), sub: b.sub.slice() };
  const bbox = { x0: Infinity, y0: Infinity, x1: -1, y1: -1 };
  let last = null;
  const mv = viewMetrics();
  const rMask = () => (A.brush.size / 2) / mv.scale * mv.G.rotS[2] * eng.MRw / eng.W;
  const paintAt = (ev) => {
    const [su, sv] = screenToSrc(ev.clientX, ev.clientY);
    const x = su * eng.MRw, y = sv * eng.MRh;
    const r = Math.max(1, rMask());
    const pts = [];
    if (last) { const d = Math.hypot(x - last[0], y - last[1]); const n = Math.max(1, Math.ceil(d / (r * 0.3))); for (let i = 1; i <= n; i++) pts.push([last[0] + (x - last[0]) * i / n, last[1] + (y - last[1]) * i / n]); }
    else pts.push([x, y]);
    last = [x, y];
    const dirty = { x0: Infinity, y0: Infinity, x1: -1, y1: -1 };
    for (const [px, py] of pts) stamp(b, px, py, r, dirty);
    if (dirty.x1 < 0) return;
    for (const k of ['x0', 'y0']) bbox[k] = Math.min(bbox[k], dirty[k]);
    for (const k of ['x1', 'y1']) bbox[k] = Math.max(bbox[k], dirty[k]);
    const rect = { x: dirty.x0, y: dirty.y0, w: dirty.x1 - dirty.x0 + 1, h: dirty.y1 - dirty.y0 + 1 };
    eng.uploadBits(m.slot, 0, b.add, rect); eng.uploadBits(m.slot, 1, b.sub, rect);
    A.bitsVer[m.id] = (A.bitsVer[m.id] || 0) + 1;
    requestRender(true);
  };
  paintAt(e);
  return {
    move: paintAt,
    cancel: () => { b.add.set(before.add); b.sub.set(before.sub); eng.uploadBits(m.slot, 0, b.add); eng.uploadBits(m.slot, 1, b.sub); A.bitsVer[m.id]++; requestRender(); gesture = null; },
    up: () => {
      if (bbox.x1 < 0) return;
      const rect = { x: bbox.x0, y: bbox.y0, w: bbox.x1 - bbox.x0 + 1, h: bbox.y1 - bbox.y0 + 1 };
      for (const k of ['add', 'sub']) A.pendingBits.push({ id: m.id, layer: k, rect, before: crop(before[k], eng.MRw, rect), after: crop(b[k], eng.MRw, rect) });
      A._bitsDirty = true;
      commit();
    },
  };
}
function crop(arr, W, r) { const o = new Uint8Array(r.w * r.h); for (let y = 0; y < r.h; y++) o.set(arr.subarray((r.y + y) * W + r.x, (r.y + y) * W + r.x + r.w), y * r.w); return o; }
function stamp(b, cx, cy, r, dirty) {
  const W = A.engine.MRw, H = A.engine.MRh;
  const hard = 1 - A.brush.feather / 100 * 0.95, flow = A.brush.flow / 100;
  const erase = A.brush.mode === 'erase';
  const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(W - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(H - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d = Math.hypot(x - cx, y - cy) / r;
    if (d > 1) continue;
    let f = d <= hard ? 1 : 1 - (d - hard) / (1 - hard);
    f = f * f * (3 - 2 * f);
    const a = f * flow;
    const i = y * W + x;
    if (!erase) { b.add[i] = Math.min(255, b.add[i] + (255 - b.add[i]) * a + 0.5); b.sub[i] = b.sub[i] * (1 - a); }
    else { b.sub[i] = Math.min(255, b.sub[i] + (255 - b.sub[i]) * a + 0.5); b.add[i] = b.add[i] * (1 - a); }
  }
  dirty.x0 = Math.min(dirty.x0, x0); dirty.y0 = Math.min(dirty.y0, y0); dirty.x1 = Math.max(dirty.x1, x1); dirty.y1 = Math.max(dirty.y1, y1);
}

// ---- linear / radial gradients
function linearDown(e, c) {
  const m = viewMetrics();
  const p = local(e);
  const a = srcToScreen(c.x0, c.y0, m), b = srcToScreen(c.x1, c.y1, m);
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const d = (q) => Math.hypot(q[0] - p.x, q[1] - p.y);
  let mode = null;
  if (!c.fresh) { if (d(a) < 28) mode = 'a'; else if (d(b) < 28) mode = 'b'; else if (d(mid) < 28) mode = 'mid'; }
  const s0 = screenToSrc(e.clientX, e.clientY);
  const c0 = { ...c };
  if (!mode) mode = 'new';
  return {
    move: (ev) => {
      const s = screenToSrc(ev.clientX, ev.clientY);
      if (mode === 'new') { c.x0 = s0[0]; c.y0 = s0[1]; c.x1 = s[0]; c.y1 = s[1]; }
      else if (mode === 'a') { c.x0 = s[0]; c.y0 = s[1]; }
      else if (mode === 'b') { c.x1 = s[0]; c.y1 = s[1]; }
      else { const dx = s[0] - s0[0], dy = s[1] - s0[1]; c.x0 = c0.x0 + dx; c.y0 = c0.y0 + dy; c.x1 = c0.x1 + dx; c.y1 = c0.y1 + dy; }
      requestRender(true);
    },
    up: (ev, tap) => {
      if (mode === 'new' && tap) { Object.assign(c, c0); requestRender(); return; }
      delete c.fresh; changed(true);
    },
  };
}
function radialDown(e, c) {
  const m = viewMetrics();
  const p = local(e);
  const W = A.engine.W, H = A.engine.H;
  const pt = (dx, dy) => { const ca = Math.cos(c.angle || 0), sa = Math.sin(c.angle || 0); return srcToScreen(c.cx + (ca * dx - sa * dy) / W, c.cy + (sa * dx + ca * dy) / H, m); };
  const center = srcToScreen(c.cx, c.cy, m), hx = pt(c.rx, 0), hy = pt(0, -c.ry);
  const d = (q) => Math.hypot(q[0] - p.x, q[1] - p.y);
  let mode = 'new';
  if (!c.fresh) { if (d(hx) < 28) mode = 'rx'; else if (d(hy) < 28) mode = 'ry'; else if (d(center) < 34) mode = 'move'; }
  const s0 = screenToSrc(e.clientX, e.clientY);
  const c0 = { ...c };
  return {
    move: (ev) => {
      const s = screenToSrc(ev.clientX, ev.clientY);
      const dx = (s[0] - c.cx) * W, dy = (s[1] - c.cy) * H;
      if (mode === 'new') {
        c.cx = s0[0]; c.cy = s0[1];
        const r = Math.max(4, Math.hypot((s[0] - s0[0]) * W, (s[1] - s0[1]) * H));
        c.rx = r; c.ry = r; c.angle = 0;
      } else if (mode === 'move') { c.cx = c0.cx + s[0] - s0[0]; c.cy = c0.cy + s[1] - s0[1]; }
      else if (mode === 'rx') { c.rx = Math.max(4, Math.hypot(dx, dy)); c.angle = Math.atan2(dy, dx); }
      else if (mode === 'ry') { const ca = Math.cos(c.angle || 0), sa = Math.sin(c.angle || 0); c.ry = Math.max(4, Math.abs(-sa * dx + ca * dy)); }
      requestRender(true);
    },
    up: (ev, tap) => { if (mode === 'new' && tap) { Object.assign(c, c0); requestRender(); return; } delete c.fresh; changed(true); },
  };
}

// ---- heal
function healDown(e) {
  const m = viewMetrics();
  const p = local(e);
  const spots = A.S.heal;
  const W = A.engine.W, H = A.engine.H;
  const pxScale = m.scale / m.G.rotS[2];
  let hit = null;
  for (let i = spots.length - 1; i >= 0 && !hit; i--) {
    const s = spots[i];
    const t = srcToScreen(s.x / W, s.y / H, m), so = srcToScreen(s.sx / W, s.sy / H, m);
    const rr = Math.max(16, s.r * pxScale);
    if (Math.hypot(t[0] - p.x, t[1] - p.y) < rr) hit = [i, 'target'];
    else if (Math.hypot(so[0] - p.x, so[1] - p.y) < rr) hit = [i, 'source'];
  }
  if (!hit) {
    return {
      up: (ev, tap) => {
        if (!tap) return;
        const [su, sv] = screenToSrc(ev.clientX, ev.clientY);
        if (su < 0 || sv < 0 || su > 1 || sv > 1) return;
        const x = su * W, y = sv * H, r = A.heal.size;
        const [sx, sy] = autoSource(A.img.proxy, W, H, x, y, r);
        const spot = { x: Math.round(x), y: Math.round(y), r, sx: Math.round(sx), sy: Math.round(sy), mode: A.heal.mode, feather: A.heal.feather };
        spots.push(spot); A.selSpot = spots.length - 1;
        syncHeal([spot]); emit('refresh');
      },
    };
  }
  const [i, which] = hit;
  A.selSpot = i; emit('refresh');
  const s = spots[i], old = { ...s };
  const s0 = screenToSrc(e.clientX, e.clientY);
  return {
    move: (ev) => {
      const q = screenToSrc(ev.clientX, ev.clientY);
      const dx = (q[0] - s0[0]) * W, dy = (q[1] - s0[1]) * H;
      if (which === 'target') { s.x = Math.round(old.x + dx); s.y = Math.round(old.y + dy); s.sx = Math.round(old.sx + dx); s.sy = Math.round(old.sy + dy); }
      else { s.sx = Math.round(old.sx + dx); s.sy = Math.round(old.sy + dy); }
      drawOverlay();
    },
    up: (ev, tap) => { if (!tap) syncHeal([old, s]); },
  };
}

// ---- color pick / inspector / line
function sampleOut(ev, stage, float) {
  const [ox, oy, m] = screenToOut(ev.clientX, ev.clientY);
  const { u } = buildUniforms(A.S, { W: A.engine.W, H: A.engine.H, kind: A.img.kind, encoding: A.img.encoding });
  const px = A.engine.renderToArray(u, { w: 1, h: 1, offX: -(ox - 0.5), offY: -(oy - 0.5), scale: 1, outW: m.G.outW, outH: m.G.outH, invS: m.G.rotS[2], stage }, float);
  return px;
}
function pickColor(ev, m) {
  const c = m.comps[A.selComp];
  if (!c || c.type !== 'color') return;
  const px = sampleOut(ev, 3, true);
  const f = A.engine.floatRT ? 1 : 1 / 255;
  c.r = Math.min(1, Math.max(0, px[0] * f)); c.g = Math.min(1, Math.max(0, px[1] * f)); c.b = Math.min(1, Math.max(0, px[2] * f));
  A.tool = null; changed(true); emit('refresh');
  toast('Color picked. Adjust Range to include more or less.');
}
function inspect(ev) {
  const [su, sv] = screenToSrc(ev.clientX, ev.clientY);
  if (su < 0 || sv < 0 || su > 1 || sv > 1) return;
  const W = A.engine.W, H = A.engine.H;
  const x = Math.min(W - 1, Math.floor(su * W)), y = Math.min(H - 1, Math.floor(sv * H));
  const T = halfTable(), cpu = A.engine.cpu, i = (y * W + x) * 3;
  const raw = [T[cpu[i]], T[cpu[i + 1]], T[cpu[i + 2]]];
  const out = sampleOut(ev, 0, false);
  const lum = 0.2126 * raw[0] + 0.7152 * raw[1] + 0.0722 * raw[2];
  const bits = A.img.info?.bits || 8;
  const max = bits >= 16 ? 65535 : 255;
  A.inspectText = `Pixel x ${x}, y ${y}\nOriginal (${encoding()}): R ${raw[0].toFixed(5)}  G ${raw[1].toFixed(5)}  B ${raw[2].toFixed(5)}\n≈ ${bits >= 16 ? '16-bit' : '8-bit'}: ${raw.map((v) => Math.round(v * max)).join(' / ')}   luminance ${lum.toFixed(5)}\nDisplayed: ${out[0]} / ${out[1]} / ${out[2]}`;
  const elx = document.getElementById('inspect-out'); if (elx) elx.textContent = A.inspectText;
  A.inspectAt = [su, sv]; drawOverlay();
}
function lineDown(e) {
  const W = A.engine.W, H = A.engine.H;
  const s0 = screenToSrc(e.clientX, e.clientY);
  A.measure = { a: [s0[0] * W, s0[1] * H], b: [s0[0] * W, s0[1] * H] };
  return {
    move: (ev) => { const s = screenToSrc(ev.clientX, ev.clientY); A.measure.b = [s[0] * W, s[1] * H]; updateMeasure(); drawOverlay(); },
    up: async () => {
      const d = Math.hypot(A.measure.b[0] - A.measure.a[0], A.measure.b[1] - A.measure.a[1]);
      if (d < 3) return;
      if (A.tool === 'calibrate') {
        const r = await ask('Calibrate scale', [{ label: `Real length of the line (${d.toFixed(1)} px)`, type: 'number', value: '1' }, { label: 'Unit', options: ['mm', 'µm', 'nm', 'cm', 'm', 'km', 'in', 'px', 'arcsec', 'arcmin', 'deg'], value: 'mm' }], 'Set scale');
        if (r && +r[0] > 0) {
          A.S.science.scale = { pxPerUnit: d / +r[0], unit: r[1], show: true, burn: false, pos: 'br' };
          commit(); toast('Scale set: ' + (d / +r[0]).toFixed(3) + ' px per ' + r[1]);
        }
        A.tool = 'measure'; emit('refresh'); requestRender();
      } else { updateMeasure(); emit('refresh'); }
    },
  };
}
function updateMeasure() {
  const d = Math.hypot(A.measure.b[0] - A.measure.a[0], A.measure.b[1] - A.measure.a[1]);
  const sc = A.S.science.scale;
  const ang = Math.atan2(A.measure.b[1] - A.measure.a[1], A.measure.b[0] - A.measure.a[0]) * 180 / Math.PI;
  A.measureText = `Length: ${d.toFixed(1)} px` + (sc ? ` = ${(d / sc.pxPerUnit).toPrecision(4)} ${sc.unit}` : '') + `   angle ${(-ang).toFixed(1)}°`;
}

// ---------------------------------------------------------------- overlay drawing
export function drawOverlay() {
  if (!ov) return;
  const dpr = window.devicePixelRatio || 1;
  const vw = ov.clientWidth, vh = ov.clientHeight;
  if (ov.width !== Math.round(vw * dpr) || ov.height !== Math.round(vh * dpr)) { ov.width = Math.round(vw * dpr); ov.height = Math.round(vh * dpr); }
  const g = octx;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, vw, vh);
  if (!A.img || !A.engine.src) return;
  const m = viewMetrics();
  const imgRect = { x: m.offX, y: m.offY, w: m.G.outW * m.scale, h: m.G.outH * m.scale };
  if (A.tab === 'particles') { if (!A.compare) drawParticlesOverlay(g, m); return; }
  if (A.tab !== 'crop' && !A.compare) { drawLayersOverlay(g, m); drawMarkupOverlay(g, m); }
  if (A.tab === 'crop') drawCrop(g, m);
  if (A.grid !== 'none' && A.tab !== 'crop') drawGrid(g, imgRect, A.grid === 'thirds' ? 3 : 6);
  if (A.tab === 'masks') drawMaskHandles(g, m);
  if (A.tab === 'heal') drawSpots(g, m);
  if (A.tool === 'brush' && A.cursor) {
    g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 1.5; g.beginPath(); g.arc(A.cursor.x, A.cursor.y, A.brush.size / 2, 0, 7); g.stroke();
    g.strokeStyle = 'rgba(0,0,0,0.6)'; g.beginPath(); g.arc(A.cursor.x, A.cursor.y, A.brush.size / 2 + 1.5, 0, 7); g.stroke();
    const hard = 1 - A.brush.feather / 100 * 0.95;
    g.setLineDash([3, 3]); g.strokeStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.arc(A.cursor.x, A.cursor.y, A.brush.size / 2 * hard, 0, 7); g.stroke(); g.setLineDash([]);
  }
  const sc = A.S.science.scale;
  if (sc && sc.show && A.tab !== 'crop') drawScaleBar(g, imgRect, m.scale / m.G.rotS[2], sc);
  if ((A.tool === 'measure' || A.tool === 'calibrate') && A.measure) {
    const W = A.engine.W, H = A.engine.H;
    const a = srcToScreen(A.measure.a[0] / W, A.measure.a[1] / H, m), b = srcToScreen(A.measure.b[0] / W, A.measure.b[1] / H, m);
    g.strokeStyle = '#ffd23f'; g.lineWidth = 2; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    for (const q of [a, b]) { g.beginPath(); g.arc(q[0], q[1], 4, 0, 7); g.fillStyle = '#ffd23f'; g.fill(); }
    if (A.measureText && A.tool === 'measure') label(g, A.measureText.split('   ')[0], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 14);
  }
  if (A.tool === 'inspect' && A.inspectAt) {
    const q = srcToScreen(A.inspectAt[0], A.inspectAt[1], m);
    g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(q[0] - 10, q[1]); g.lineTo(q[0] + 10, q[1]); g.moveTo(q[0], q[1] - 10); g.lineTo(q[0], q[1] + 10); g.stroke();
  }
}
function label(g, text, x, y) {
  g.font = '600 13px system-ui, sans-serif'; const w = g.measureText(text).width + 12;
  g.fillStyle = 'rgba(0,0,0,0.7)'; g.fillRect(x - w / 2, y - 11, w, 22); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, x, y);
}
function drawGrid(g, r, n) {
  g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1; g.beginPath();
  for (let i = 1; i < n; i++) { g.moveTo(r.x + r.w * i / n, r.y); g.lineTo(r.x + r.w * i / n, r.y + r.h); g.moveTo(r.x, r.y + r.h * i / n); g.lineTo(r.x + r.w, r.y + r.h * i / n); }
  g.stroke();
}
function drawCrop(g, m) {
  const r = cropRectScreen(m);
  g.fillStyle = 'rgba(0,0,0,0.55)';
  const W = ov.clientWidth, H = ov.clientHeight;
  g.fillRect(0, 0, W, r.y); g.fillRect(0, r.y + r.h, W, H - r.y - r.h); g.fillRect(0, r.y, r.x, r.h); g.fillRect(r.x + r.w, r.y, W - r.x - r.w, r.h);
  g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(r.x, r.y, r.w, r.h);
  drawGrid(g, r, 3);
  g.lineWidth = 4; g.strokeStyle = '#fff';
  const L = Math.min(24, r.w / 3, r.h / 3);
  for (const [x, y, sx, sy] of [[r.x, r.y, 1, 1], [r.x + r.w, r.y, -1, 1], [r.x, r.y + r.h, 1, -1], [r.x + r.w, r.y + r.h, -1, -1]]) {
    g.beginPath(); g.moveTo(x + sx * L, y); g.lineTo(x, y); g.lineTo(x, y + sy * L); g.stroke();
  }
  for (const [x, y] of [[r.x + r.w / 2, r.y], [r.x + r.w / 2, r.y + r.h], [r.x, r.y + r.h / 2], [r.x + r.w, r.y + r.h / 2]]) { g.fillStyle = '#fff'; g.fillRect(x - 8, y - 2.5, 16, 5); }
  const G = m.G; const c = A.S.geometry.crop;
  label(g, `${Math.round(c.w * G.frameW)} × ${Math.round(c.h * G.frameH)}`, r.x + r.w / 2, r.y + r.h - 18);
}
function drawMaskHandles(g, m) {
  const mask = getMask(A.selMask); if (!mask) return;
  const c = mask.comps[A.selComp]; if (!c) return;
  const W = A.engine.W, H = A.engine.H;
  const handle = (q, fill = '#fff') => { g.beginPath(); g.arc(q[0], q[1], 9, 0, 7); g.fillStyle = fill; g.fill(); g.lineWidth = 2; g.strokeStyle = '#000'; g.stroke(); };
  if (c.type === 'linear' && !c.fresh) {
    const a = srcToScreen(c.x0, c.y0, m), b = srcToScreen(c.x1, c.y1, m);
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len * 2000, ny = dx / len * 2000;
    g.lineWidth = 1.5;
    for (const [q, col] of [[a, '#fff'], [b, 'rgba(255,255,255,0.6)']]) { g.strokeStyle = col; g.beginPath(); g.moveTo(q[0] - nx, q[1] - ny); g.lineTo(q[0] + nx, q[1] + ny); g.stroke(); }
    g.setLineDash([5, 4]); g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.setLineDash([]);
    handle(a); handle(b, '#aaa'); handle([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], mask.color);
  }
  if (c.type === 'radial' && !c.fresh) {
    const ca = Math.cos(c.angle || 0), sa = Math.sin(c.angle || 0);
    const ell = (k) => { g.beginPath(); for (let i = 0; i <= 64; i++) { const t = i / 64 * Math.PI * 2; const dx = Math.cos(t) * c.rx * k, dy = Math.sin(t) * c.ry * k; const q = srcToScreen(c.cx + (ca * dx - sa * dy) / W, c.cy + (sa * dx + ca * dy) / H, m); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); } g.stroke(); };
    g.lineWidth = 1.5; g.strokeStyle = '#fff'; ell(1);
    g.setLineDash([4, 4]); ell(Math.max(0.02, 1 - (c.feather ?? 50) / 100)); g.setLineDash([]);
    handle(srcToScreen(c.cx, c.cy, m), mask.color);
    handle(srcToScreen(c.cx + ca * c.rx / W, c.cy + sa * c.rx / H, m));
    handle(srcToScreen(c.cx + sa * c.ry / W, c.cy - ca * c.ry / H, m));
  }
}
function drawSpots(g, m) {
  const W = A.engine.W, H = A.engine.H;
  const k = m.scale / m.G.rotS[2];
  A.S.heal.forEach((s, i) => {
    const t = srcToScreen(s.x / W, s.y / H, m), so = srcToScreen(s.sx / W, s.sy / H, m);
    const r = Math.max(4, s.r * k);
    const sel = i === A.selSpot;
    g.lineWidth = sel ? 2.5 : 1.5;
    g.strokeStyle = sel ? '#ffd23f' : 'rgba(255,255,255,0.85)';
    g.beginPath(); g.arc(t[0], t[1], r, 0, 7); g.stroke();
    if (sel) {
      g.setLineDash([4, 4]); g.beginPath(); g.arc(so[0], so[1], r, 0, 7); g.stroke(); g.setLineDash([]);
      g.beginPath(); g.moveTo(t[0], t[1]); g.lineTo(so[0], so[1]); g.stroke();
    }
  });
}

// Scale bar; used on screen and burned into exports. pxPerSrc = drawn px per source px.
export function drawScaleBar(g, rect, pxPerSrc, sc) {
  const targetPx = rect.w * 0.18;
  const unitsTarget = targetPx / pxPerSrc / sc.pxPerUnit;
  const p = Math.pow(10, Math.floor(Math.log10(unitsTarget)));
  const n = [1, 2, 5, 10].find((v) => v * p >= unitsTarget * 0.7) * p;
  const len = n * sc.pxPerUnit * pxPerSrc;
  const fs = Math.max(11, Math.round(rect.w * 0.018));
  const pad = Math.max(10, rect.w * 0.025), thick = Math.max(3, fs * 0.35);
  const pos = sc.pos || 'br';
  const x = pos.includes('r') ? rect.x + rect.w - pad - len : rect.x + pad;
  const y = pos.includes('b') ? rect.y + rect.h - pad - thick : rect.y + pad + fs * 1.6;
  const text = `${+n.toPrecision(3)} ${sc.unit}`;
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.8)'; g.shadowBlur = Math.max(2, fs * 0.25);
  g.fillStyle = '#fff'; g.fillRect(x, y, len, thick);
  g.font = `600 ${fs}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'bottom';
  g.fillText(text, x + len / 2, y - fs * 0.25);
  g.restore();
}
void outToSrc; void geometry;
