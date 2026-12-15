// Heal / Clean Up: spots are painted into the working copy of the image.
// Originals of touched 256-px tiles are kept so spots can be moved or removed.
import { toHalf, halfTable } from './half.js';

const TS = 256;

export class Healer {
  constructor(engine) {
    this.engine = engine;
    this.T = halfTable();
    this.orig = new Map();
  }
  reset() { this.orig = new Map(); }
  get W() { return this.engine.W; }
  get H() { return this.engine.H; }
  get cpu() { return this.engine.cpu; }

  bbox(s) {
    const r = Math.ceil(s.r) + 2;
    const x0 = Math.max(0, Math.floor(s.x - r)), y0 = Math.max(0, Math.floor(s.y - r));
    const x1 = Math.min(this.W, Math.ceil(s.x + r)), y1 = Math.min(this.H, Math.ceil(s.y + r));
    return { x0, y0, x1, y1 };
  }
  tilesOf(b) {
    const out = [];
    for (let ty = Math.floor(b.y0 / TS); ty <= Math.floor((b.y1 - 1) / TS); ty++)
      for (let tx = Math.floor(b.x0 / TS); tx <= Math.floor((b.x1 - 1) / TS); tx++) out.push(ty * 100000 + tx);
    return out;
  }
  saveTile(key) {
    if (this.orig.has(key)) return;
    const tx = key % 100000, ty = Math.floor(key / 100000);
    const x0 = tx * TS, y0 = ty * TS, w = Math.min(TS, this.W - x0), h = Math.min(TS, this.H - y0);
    const buf = new Uint16Array(w * h * 3);
    for (let y = 0; y < h; y++) buf.set(this.cpu.subarray(((y0 + y) * this.W + x0) * 3, ((y0 + y) * this.W + x0 + w) * 3), y * w * 3);
    this.orig.set(key, { x0, y0, w, h, buf });
  }
  restoreTile(key) {
    const t = this.orig.get(key); if (!t) return;
    for (let y = 0; y < t.h; y++) this.cpu.set(t.buf.subarray(y * t.w * 3, (y + 1) * t.w * 3), ((t.y0 + y) * this.W + t.x0) * 3);
  }

  // Re-apply all spots. changed: spots whose area must be refreshed (old and new positions).
  sync(spots, changed) {
    const tiles = new Set();
    for (const s of changed) for (const k of this.tilesOf(this.bbox(s))) tiles.add(k);
    if (!tiles.size) return;
    // close over spots that share tiles, so no spot is applied twice
    for (let grew = true; grew;) {
      grew = false;
      for (const s of spots) {
        const ks = this.tilesOf(this.bbox(s));
        if (ks.some((k) => tiles.has(k))) for (const k of ks) if (!tiles.has(k)) { tiles.add(k); grew = true; }
      }
    }
    for (const k of tiles) this.restoreTile(k);
    let bx0 = Infinity, by0 = Infinity, bx1 = 0, by1 = 0;
    for (const k of tiles) {
      const tx = k % 100000, ty = Math.floor(k / 100000);
      bx0 = Math.min(bx0, tx * TS); by0 = Math.min(by0, ty * TS);
      bx1 = Math.max(bx1, Math.min(this.W, tx * TS + TS)); by1 = Math.max(by1, Math.min(this.H, ty * TS + TS));
    }
    for (const s of spots) {
      const b = this.bbox(s);
      if (b.x1 <= bx0 || b.x0 >= bx1 || b.y1 <= by0 || b.y0 >= by1) continue;
      for (const k of this.tilesOf(b)) this.saveTile(k);
      this.applySpot(s);
    }
    this.engine.uploadRegion(bx0, by0, bx1 - bx0, by1 - by0, true);
  }

  px(x, y, c) {
    x = Math.max(0, Math.min(this.W - 1, x | 0)); y = Math.max(0, Math.min(this.H - 1, y | 0));
    return this.T[this.cpu[(y * this.W + x) * 3 + c]];
  }

  applySpot(s) {
    const { x, y, r } = s;
    const dx = Math.round(s.sx - x), dy = Math.round(s.sy - y);
    const feather = (s.feather ?? 50) / 100;
    const R = Math.ceil(r) + 1;
    // copy the source patch first (source and target may overlap)
    const size = 2 * R + 1;
    const patch = new Float32Array(size * size * 3);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++)
      for (let c = 0; c < 3; c++) patch[(j * size + i) * 3 + c] = this.px(x - R + i + dx, y - R + j + dy, c);
    // heal: fit a plane to (target - source) along the edge so colors blend in
    let plane = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    if (s.mode !== 'clone') {
      const N = 64, rr = r * 1.08 + 1;
      const rows = [];
      for (let k = 0; k < N; k++) {
        const a = (k / N) * Math.PI * 2, u = Math.cos(a) * rr, v = Math.sin(a) * rr;
        const t = [0, 1, 2].map((c) => this.px(x + u, y + v, c));
        const o = [0, 1, 2].map((c) => this.px(x + u + dx, y + v + dy, c));
        rows.push([u, v, t[0] - o[0], t[1] - o[1], t[2] - o[2]]);
      }
      plane = [0, 1, 2].map((c) => fitPlane(rows, c));
    }
    const T = this.T, cpu = this.cpu, W = this.W;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const X = Math.round(x) + i, Y = Math.round(y) + j;
      if (X < 0 || Y < 0 || X >= W || Y >= this.H) continue;
      const d = Math.hypot(X - x, Y - y);
      if (d > r) continue;
      const a = 1 - smooth(r * (1 - feather), r, d);
      if (a <= 0) continue;
      const pi = ((j + R) * size + (i + R)) * 3;
      const o = (Y * W + X) * 3;
      for (let c = 0; c < 3; c++) {
        const cur = T[cpu[o + c]];
        const p = plane[c];
        const val = Math.max(0, patch[pi + c] + p[0] + p[1] * (X - x) + p[2] * (Y - y));
        cpu[o + c] = toHalf(cur + (val - cur) * a);
      }
    }
  }
}

function smooth(a, b, x) { if (b <= a) return x >= b ? 1 : 0; const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

function fitPlane(rows, c) {
  // least squares d = a + b*u + c*v
  let s = [0, 0, 0, 0, 0, 0], t = [0, 0, 0];
  for (const r of rows) {
    const u = r[0], v = r[1], d = r[2 + c];
    s[0] += 1; s[1] += u; s[2] += v; s[3] += u * u; s[4] += u * v; s[5] += v * v;
    t[0] += d; t[1] += d * u; t[2] += d * v;
  }
  const M = [[s[0], s[1], s[2]], [s[1], s[3], s[4]], [s[2], s[4], s[5]]];
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(M);
  if (Math.abs(D) < 1e-12) return [t[0] / Math.max(1, s[0]), 0, 0];
  const rep = (k) => M.map((row, i) => row.map((v, j) => (j === k ? t[i] : v)));
  return [det(rep(0)) / D, det(rep(1)) / D, det(rep(2)) / D];
}

// Find a good source spot near (x,y) using the small proxy image.
export function autoSource(proxy, W, H, x, y, r) {
  const s = proxy.w / W;
  const px = x * s, py = y * s, pr = Math.max(2, r * s);
  const P = proxy.data, pw = proxy.w, ph = proxy.h;
  const at = (X, Y, c) => { X = Math.max(0, Math.min(pw - 1, X | 0)); Y = Math.max(0, Math.min(ph - 1, Y | 0)); return P[(Y * pw + X) * 3 + c]; };
  // ring around the target describes its surroundings
  const ring = [];
  for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2; ring.push([Math.cos(a) * pr * 1.3, Math.sin(a) * pr * 1.3]); }
  const ref = ring.map(([u, v]) => [0, 1, 2].map((c) => at(px + u, py + v, c)));
  let best = null, bestScore = Infinity;
  for (const dist of [2.2, 3, 4]) for (let k = 0; k < 16; k++) {
    const a = k / 16 * Math.PI * 2;
    const cx = px + Math.cos(a) * pr * dist, cy = py + Math.sin(a) * pr * dist;
    if (cx - pr < 0 || cy - pr < 0 || cx + pr >= pw || cy + pr >= ph) continue;
    let sc = 0;
    ring.forEach(([u, v], i) => { for (let c = 0; c < 3; c++) { const d = at(cx + u, cy + v, c) - ref[i][c]; sc += d * d; } });
    // also prefer smooth interiors (avoid copying other blemishes or stars)
    let inner = 0; const m = [0, 1, 2].map((c) => at(cx, cy, c));
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) for (let c = 0; c < 3; c++) { const d = at(cx + i * pr / 2.5, cy + j * pr / 2.5, c) - m[c]; inner += d * d; }
    sc += inner * 0.5 + dist * 1e-6;
    if (sc < bestScore) { bestScore = sc; best = [cx / s, cy / s]; }
  }
  if (!best) best = [Math.min(W - r - 1, x + r * 2.5), y];
  return best;
}
