// Statistics-driven tools: gradient removal, background neutralization,
// auto-stretch, iPhone-style Auto, histograms.

const lumOf = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function median(a) { if (!a.length) return 0; const s = Float64Array.from(a).sort(); return s[s.length >> 1]; }
function mad(a, m) { return median(a.map((v) => Math.abs(v - m))); }

// Split an RGBA float image into cells; return per-cell channel medians.
function cells(img, w, h, nx) {
  const ny = Math.max(6, Math.round(nx * h / w));
  const out = [];
  for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) {
    const x0 = Math.floor(cx * w / nx), x1 = Math.floor((cx + 1) * w / nx);
    const y0 = Math.floor(cy * h / ny), y1 = Math.floor((cy + 1) * h / ny);
    const R = [], G = [], B = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 4; R.push(img[i]); G.push(img[i + 1]); B.push(img[i + 2]);
    }
    const r = median(R), g = median(G), b = median(B);
    out.push({ u: (cx + 0.5) / nx, v: (cy + 0.5) / ny, r, g, b, l: lumOf(r, g, b) });
  }
  return out;
}

const TERMS = [(x, y) => 1, (x) => x, (x, y) => y, (x) => x * x, (x, y) => x * y, (x, y) => y * y,
  (x) => x * x * x, (x, y) => x * x * y, (x, y) => x * y * y, (x, y) => y * y * y];
const NT = { 1: 3, 2: 6, 3: 10 };

function lsq(pts, key, nt) {
  const A = Array.from({ length: nt }, () => new Float64Array(nt)), bv = new Float64Array(nt);
  for (const p of pts) {
    const x = p.u * 2 - 1, y = p.v * 2 - 1;
    const t = TERMS.slice(0, nt).map((f) => f(x, y));
    for (let i = 0; i < nt; i++) { bv[i] += t[i] * p[key]; for (let j = 0; j < nt; j++) A[i][j] += t[i] * t[j]; }
  }
  for (let i = 0; i < nt; i++) A[i][i] += 1e-6;
  // Gaussian elimination
  for (let i = 0; i < nt; i++) {
    let piv = i; for (let k = i + 1; k < nt; k++) if (Math.abs(A[k][i]) > Math.abs(A[piv][i])) piv = k;
    [A[i], A[piv]] = [A[piv], A[i]]; [bv[i], bv[piv]] = [bv[piv], bv[i]];
    for (let k = i + 1; k < nt; k++) { const f = A[k][i] / A[i][i]; for (let j = i; j < nt; j++) A[k][j] -= f * A[i][j]; bv[k] -= f * bv[i]; }
  }
  const x = new Float64Array(nt);
  for (let i = nt - 1; i >= 0; i--) { let s = bv[i]; for (let j = i + 1; j < nt; j++) s -= A[i][j] * x[j]; x[i] = s / A[i][i]; }
  return Array.from(x);
}
const evalPoly = (c, u, v) => { const x = u * 2 - 1, y = v * 2 - 1; let s = 0; for (let i = 0; i < c.length; i++) s += c[i] * TERMS[i](x, y); return s; };

// img: linear RGBA float (stage 4, source space). Returns {coef[30], ped[3], used, total}
export function fitGradient(img, w, h, degree = 2) {
  const nt = NT[degree] || 6;
  const all = cells(img, w, h, 24);
  let keep = all.slice();
  // first: drop the brightest cells (stars, nebula, Milky Way core)
  const lm = median(all.map((c) => c.l)), ls = 1.4826 * mad(all.map((c) => c.l), lm) || 1e-6;
  keep = keep.filter((c) => c.l < lm + 2.5 * ls);
  let cl = null;
  for (let it = 0; it < 4; it++) {
    cl = lsq(keep, 'l', nt);
    const res = keep.map((c) => c.l - evalPoly(cl, c.u, c.v));
    const rm = median(res), rs = 1.4826 * mad(res, rm) || 1e-6;
    const nk = keep.filter((c, i) => res[i] < rm + 2 * rs && res[i] > rm - 3 * rs);
    if (nk.length < nt * 3 || nk.length === keep.length) break;
    keep = nk;
  }
  const coef = new Array(30).fill(0), ped = [0, 0, 0];
  ['r', 'g', 'b'].forEach((k, ch) => {
    const c = lsq(keep, k, nt);
    for (let i = 0; i < nt; i++) coef[ch * 10 + i] = c[i];
    // pedestal: keep the darkest model level so the sky does not go black
    let mn = Infinity; for (const p of all) mn = Math.min(mn, evalPoly(c, p.u, p.v));
    ped[ch] = Math.max(0, mn);
  });
  return { coef, ped, used: keep.length, total: all.length };
}

// img: linear RGBA float after gradient removal (stage 5). Returns per-channel offsets.
export function neutralizeBackground(img, w, h) {
  const all = cells(img, w, h, 24).sort((a, b) => a.l - b.l);
  const dark = all.slice(0, Math.max(5, Math.floor(all.length * 0.3)));
  const bg = ['r', 'g', 'b'].map((k) => median(dark.map((c) => c[k])));
  const target = Math.min(...bg);
  return bg.map((v) => v - target);
}

// Channel stats of a float RGBA image
function channelStats(img) {
  const n = img.length / 4, step = Math.max(1, Math.floor(n / 120000));
  const ch = [[], [], [], []];
  for (let i = 0; i < n; i += step) {
    const r = img[i * 4], g = img[i * 4 + 1], b = img[i * 4 + 2];
    ch[0].push(r); ch[1].push(g); ch[2].push(b); ch[3].push(lumOf(r, g, b));
  }
  return ch.map((a) => { const m = median(a); return { med: m, mad: 1.4826 * mad(a, m) }; });
}

// img: perceptual RGBA float before stretch (stage 1). Mutates settings.astro.stretch / settings.levels.
export function autoStretch(img, s, { target = 0.2, clip = -2.8, linked = true } = {}) {
  const stats = channelStats(img);
  const st = s.astro.stretch;
  const lvDef = () => ({ lo: 0, hi: 1, gamma: 1, olo: 0, ohi: 1 });
  s.levels = { m: lvDef(), r: lvDef(), g: lvDef(), b: lvDef() };
  const blackOf = (q) => Math.max(0, Math.min(q.med * 0.98, q.med + clip * q.mad));
  if (!linked || st.mode === 'none' || st.mode === 'levels') {
    if (st.mode === 'none') st.mode = 'levels';
    const keys = linked ? [['m', 3]] : [['r', 0], ['g', 1], ['b', 2]];
    for (const [k, ci] of keys) {
      const q = stats[ci], bk = blackOf(q);
      const mn = Math.min(0.999, Math.max(1e-5, (q.med - bk) / (1 - bk)));
      s.levels[k].lo = round4(bk);
      s.levels[k].gamma = round3(Math.min(10, Math.max(0.1, Math.log(mn) / Math.log(target))));
    }
    if (!linked) st.mode = 'levels';
    return;
  }
  const q = stats[3];
  const bk = blackOf(q);
  const mn = Math.min(0.999, Math.max(1e-5, (q.med - bk) / (1 - bk)));
  if (st.mode === 'arcsinh') {
    st.black = round4(bk);
    let lo = 1e-3, hi = 5000;
    const f = (b) => Math.asinh(b * mn) / Math.asinh(b);
    if (f(hi) < target) { st.beta = 3000; return; }
    for (let i = 0; i < 60; i++) { const m = Math.sqrt(lo * hi); if (f(m) < target) lo = m; else hi = m; }
    st.beta = Math.min(3000, Math.round(Math.sqrt(lo * hi)));
  } else if (st.mode === 'ghs') {
    st.gBlack = round4(bk);
    st.SP = round4(Math.min(0.5, mn * 0.9));
    const b = st.b;
    const T = (x, D) => {
      if (Math.abs(b + 1) < 1e-3) return Math.log(1 + D * x);
      if (Math.abs(b) < 1e-3) return 1 - Math.exp(-D * x);
      if (b > 0) return 1 - Math.pow(1 + b * D * x, -1 / b);
      return (1 - Math.pow(Math.max(1 - b * D * x, 1e-9), (b + 1) / b)) / (D * (b + 1));
    };
    const Q = (x, D) => x >= st.SP ? T(x - st.SP, D) : -T(st.SP - x, D);
    const F = (x, D) => (Q(x, D) - Q(0, D)) / (Q(1, D) - Q(0, D));
    let lo = 0.001, hi = 12;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (F(mn, Math.exp(m) - 1) < target) lo = m; else hi = m; }
    st.D = round3((lo + hi) / 2);
  }
}
const round3 = (v) => Math.round(v * 1000) / 1000;
const round4 = (v) => Math.round(v * 10000) / 10000;

// iPhone-style Auto. img: Uint8 RGBA of the photo with no light/color edits.
export function computeAuto(img) {
  const n = img.length / 4;
  const L = new Float32Array(n);
  let rs = 0, gs = 0, bs = 0, cnt = 0;
  for (let i = 0; i < n; i++) {
    const r = img[i * 4] / 255, g = img[i * 4 + 1] / 255, b = img[i * 4 + 2] / 255;
    const l = lumOf(r, g, b); L[i] = l;
    if (l > 0.15 && l < 0.85) { rs += r; gs += g; bs += b; cnt++; }
  }
  const S = Float32Array.from(L).sort();
  const P = (p) => S[Math.min(n - 1, Math.floor(p * n))];
  const lin = (v) => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  const p01 = P(0.005), p25 = P(0.25), p50 = P(0.5), p75 = P(0.75), p99 = P(0.99);
  const out = {};
  out.exposure = Math.max(-1.5, Math.min(1.5, Math.log2(lin(0.45) / lin(Math.max(p50, 0.01))) * 0.6));
  out.exposure = Math.round(out.exposure * 100) / 100;
  let hiFrac = 0, loFrac = 0; for (let i = 0; i < n; i++) { if (L[i] > 0.97) hiFrac++; if (L[i] < 0.12) loFrac++; }
  hiFrac /= n; loFrac /= n;
  out.highlights = -Math.round(Math.min(60, hiFrac * 500 + (p99 > 0.9 ? 15 : 0) + (out.exposure > 0 ? out.exposure * 20 : 0)));
  out.shadows = Math.round(Math.min(45, loFrac * 120));
  out.blackPoint = p01 > 0.05 ? Math.round(Math.min(30, (p01 - 0.02) * 250)) : 0;
  const iqr = p75 - p25;
  out.contrast = iqr < 0.3 ? Math.round(Math.min(20, (0.3 - iqr) * 80)) : 0;
  out.brilliance = 12;
  out.vibrance = 15;
  if (cnt > 100) {
    const r = rs / cnt, g = gs / cnt, b = bs / cnt;
    out.temp = Math.round(Math.max(-20, Math.min(20, -Math.log2(r / Math.max(b, 1e-3)) * 25)));
    out.tint = Math.round(Math.max(-15, Math.min(15, Math.log2(g / Math.max((r + b) / 2, 1e-3)) * 25)));
  }
  return out;
}

// Histogram (256 bins) of Uint8 RGBA or float RGBA
export function histogram(img, isFloat) {
  const R = new Uint32Array(256), G = new Uint32Array(256), B = new Uint32Array(256), Lh = new Uint32Array(256);
  const n = img.length / 4;
  const q = (v) => Math.max(0, Math.min(255, isFloat ? Math.round(v * 255) : v));
  for (let i = 0; i < n; i++) {
    const r = q(img[i * 4]), g = q(img[i * 4 + 1]), b = q(img[i * 4 + 2]);
    R[r]++; G[g]++; B[b]++; Lh[Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)]++;
  }
  return { R, G, B, L: Lh, n };
}
