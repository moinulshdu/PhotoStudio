// Particle analysis engine (TEM / STEM / SEM), run in a worker so the app stays responsive.
// Follows ImageJ's definitions: auto-threshold methods (AutoThresholder), traced perimeter,
// Feret, area-preserving ellipse, circularity, roundness, solidity, EDM watershed.
let G = null;            // { W, H, gray: Float32Array (file values, 0..1) }
const C = {};            // stage cache

self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.cmd === 'load') {
      G = { W: m.W, H: m.H, gray: m.gray };
      for (const k of Object.keys(C)) delete C[k];
      self.postMessage({ id: m.id, ok: true });
    } else if (m.cmd === 'run') {
      if (!G) throw new Error('No image loaded');
      const r = run(m.p);
      self.postMessage({ id: m.id, ok: true, r }, r.transfer);
      delete r.transfer;
    } else if (m.cmd === 'fft') {
      const r = fftRegion(m.x0, m.y0, m.N);
      self.postMessage({ id: m.id, ok: true, r }, [r.img.buffer, r.mag.buffer]);
    } else if (m.cmd === 'profile') {
      const r = profile(m.a, m.b, m.width || 1);
      self.postMessage({ id: m.id, ok: true, r });
    } else if (m.cmd === 'scalebar') {
      self.postMessage({ id: m.id, ok: true, r: snapScaleBar(m.a, m.b) });
    }
  } catch (err) {
    self.postMessage({ id: m.id, ok: false, error: String(err && err.message || err) });
  }
};
const progress = (msg) => self.postMessage({ progress: msg });

// ---------------------------------------------------------------- pipeline
// AG = the analysis grid: the image inside the analysis region, after any downsampling.
// All binary and measurement steps work on it; results are converted back to full-image pixels.
let AG = null;
function run(p) {
  const k1 = JSON.stringify([p.polarity, p.roi, p.steps]);
  if (C.k1 !== k1) { progress('Preparing image…'); C.prep = prepare(p); C.k1 = k1; C.k2 = C.k3 = C.k4 = null; }
  const P = C.prep; AG = P.ag;
  const k2 = k1 + JSON.stringify(p.thr);
  if (C.k2 !== k2) { progress('Thresholding…'); C.thr = threshold(p, P); C.k2 = k2; C.k3 = C.k4 = null; }
  const k3 = k2 + JSON.stringify(p.ops);
  if (C.k3 !== k3) { progress('Cleaning up…'); C.bin = binaryOps(C.thr.bin, p.ops); C.k3 = k3; C.k4 = null; }
  const k4 = k3 + JSON.stringify([p.edits.adds, p.edits.cuts, p.minPx]);
  if (C.k4 !== k4) { progress('Measuring particles…'); C.meas = toFull(measureAll(applyEdits(C.bin, p.edits, P), p.minPx), P); C.k4 = k4; }
  // preview of the prepared image, optionally after a chosen step
  let PV = P;
  if (p.viewStep != null && p.viewStep >= 0 && p.viewStep < (p.steps || []).length - 1) {
    const key = k1 + '|' + p.viewStep;
    if (C.kv !== key) { C.pv = prepare(p, p.viewStep); C.kv = key; }
    PV = C.pv;
  }
  const prev = previews(PV, C.thr.bin, p.previewMax || 1600, P);
  const M = C.meas;
  return {
    W: G.W, H: G.H, dark: P.dark, mn: P.mn, mx: P.mx, hist: P.hist, level: C.thr.level, method: C.thr.method,
    roi: [P.ox, P.oy, P.rw, P.rh], scale: P.s, aw: P.ag.W, ah: P.ag.H, area: P.rw * P.rh,
    n: M.rows.length, rows: M.rows, verts: M.verts, offs: M.offs,
    pw: prev.w, ph: prev.h, procPrev: prev.proc, mw: prev.mw, mh: prev.mh, maskPrev: prev.mask, pvW: PV.ag.W, pvH: PV.ag.H, pvS: PV.s,
    transfer: [prev.proc.buffer, prev.mask.buffer],
  };
}
// measurement rows are in analysis pixels; convert to full-image pixels
function toFull(M, P) {
  const s = P.s, ox = P.ox, oy = P.oy;
  if (s === 1 && !ox && !oy) return M;
  for (const q of M.rows) {
    q[0] *= s * s; q[14] *= s * s;
    for (const i of [1, 2, 3, 5, 6, 12, 13]) q[i] *= s;
    q[8] = ox + q[8] * s; q[9] = oy + q[9] * s; q[10] = ox + q[10] * s; q[11] = oy + q[11] * s;
  }
  const v = new Float32Array(M.verts.length);
  for (let i = 0; i < v.length; i += 2) { v[i] = ox + M.verts[i] * s; v[i + 1] = oy + M.verts[i + 1] * s; }
  M.verts = v;
  return M;
}

// ---------------------------------------------------------------- preparation (step list)
function prepare(p, upto = Infinity) {
  // 1) analysis region
  let ox = 0, oy = 0, rw = G.W, rh = G.H;
  if (p.roi && p.roi.w >= 8 && p.roi.h >= 8) {
    ox = Math.max(0, Math.min(G.W - 8, Math.round(p.roi.x))); oy = Math.max(0, Math.min(G.H - 8, Math.round(p.roi.y)));
    rw = Math.max(8, Math.min(G.W - ox, Math.round(p.roi.w))); rh = Math.max(8, Math.min(G.H - oy, Math.round(p.roi.h)));
  }
  let W = rw, H = rh;
  let orig = new Float32Array(W * H);
  for (let y = 0; y < H; y++) orig.set(G.gray.subarray((oy + y) * G.W + ox, (oy + y) * G.W + ox + W), y * W);
  let a = new Float32Array(orig);
  const dark = p.polarity === 'dark' ? true : p.polarity === 'bright' ? false : autoDark(orig);
  if (dark) for (let i = 0; i < a.length; i++) a[i] = 1 - a[i];
  let s = 1;            // full-image pixels per analysis pixel
  const steps = (p.steps || []).filter((st, i) => st.on !== false && i <= upto);
  for (const st of steps) {
    if (st.type === 'gauss' && st.sigma > 0) gaussian(a, W, H, st.sigma);
    else if (st.type === 'median') median(a, W, H, Math.min(2, Math.max(1, Math.round(st.r || 1))));
    else if (st.type === 'bg' && st.radius > 0) subtractBackground(a, W, H, st.radius);
    else if (st.type === 'clahe') { normalize(a); clahe(a, W, H, st.block || 127, st.slope || 3); }
    else if (st.type === 'invert') { let mx = -Infinity, mn = Infinity; for (const v of a) { if (v > mx) mx = v; if (v < mn) mn = v; } for (let i = 0; i < a.length; i++) a[i] = mx + mn - a[i]; }
    else if (st.type === 'contrast') autoContrast(a, st.clicks || 1);
    else if (st.type === 'bandpass') { progress('FFT bandpass filter…'); bandpass(a, W, H, st.large ?? 40, st.small ?? 3, st.autoscale !== false, st.saturate !== false); }
    else if (st.type === 'downsample' && st.factor > 0 && st.factor < 1) {
      const nw = Math.max(8, Math.round(W * st.factor)), nh = Math.max(8, Math.round(H * st.factor));
      a = resizeArea(a, W, H, nw, nh); orig = resizeArea(orig, W, H, nw, nh);
      s *= W / nw; W = nw; H = nh;
    }
  }
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < a.length; i++) { const v = a[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
  if (!(mx > mn)) mx = mn + 1e-6;
  const hist = new Float64Array(256), k = 256 / (mx - mn);
  for (let i = 0; i < a.length; i++) hist[Math.min(255, Math.max(0, ((a[i] - mn) * k) | 0))]++;
  return { a, mn, mx, hist: Array.from(hist), dark, ag: { W, H, gray: orig }, s, ox, oy, rw, rh };
}
function normalize(a) {
  let mn = Infinity, mx = -Infinity; for (const v of a) { if (v < mn) mn = v; if (v > mx) mx = v; }
  const k = 1 / Math.max(1e-12, mx - mn); for (let i = 0; i < a.length; i++) a[i] = (a[i] - mn) * k;
}
// Area-averaging resize (ImageJ "Scale" with "Average when downsizing").
function resizeArea(a, W, H, nw, nh) {
  const out = new Float32Array(nw * nh), fx = W / nw, fy = H / nh;
  for (let y = 0; y < nh; y++) {
    const y0 = y * fy, y1 = y0 + fy;
    for (let x = 0; x < nw; x++) {
      const x0 = x * fx, x1 = x0 + fx; let sum = 0, wt = 0;
      for (let yy = Math.floor(y0); yy < Math.ceil(y1); yy++) {
        const wy = Math.min(y1, yy + 1) - Math.max(y0, yy); if (wy <= 0 || yy >= H) continue;
        for (let xx = Math.floor(x0); xx < Math.ceil(x1); xx++) {
          const wx = Math.min(x1, xx + 1) - Math.max(x0, xx); if (wx <= 0 || xx >= W) continue;
          sum += a[yy * W + xx] * wx * wy; wt += wx * wy;
        }
      }
      out[y * nw + x] = sum / wt;
    }
  }
  return out;
}
// ImageJ Brightness & Contrast › Auto, pressed `clicks` times, then Apply:
// each click halves the count threshold, so more of the histogram ends are clipped.
function autoContrast(a, clicks) {
  let mn = Infinity, mx = -Infinity; for (const v of a) { if (v < mn) mn = v; if (v > mx) mx = v; }
  const bins = 256, h = new Float64Array(bins), bw = (mx - mn) / bins || 1e-12;
  for (const v of a) h[Math.min(bins - 1, ((v - mn) / bw) | 0)]++;
  const n = a.length, limit = n / 10;
  const autoT = 5000 / Math.pow(2, Math.max(0, clicks - 1)), thr = n / autoT;
  let i = -1, found = false, c;
  do { i++; c = h[i]; if (c > limit) c = 0; found = c > thr; } while (!found && i < 255);
  const hmin = i;
  i = 256;
  do { i--; c = h[i]; if (c > limit) c = 0; found = c > thr; } while (!found && i > 0);
  const hmax = i;
  if (hmax < hmin) return;
  const lo = mn + hmin * bw, hi = mn + (hmax + 1) * bw, k = 1 / Math.max(1e-12, hi - lo);
  for (let j = 0; j < a.length; j++) a[j] = Math.min(1, Math.max(0, (a[j] - lo) * k));
}
// ImageJ Process › FFT › Bandpass Filter: mirror-pad to a power of 2 (≥ 1.5× the image), multiply the
// spectrum by Gaussian factors that remove structures larger than `large` px and smaller than `small` px,
// transform back; optional autoscale with 1 % saturation.
function bandpass(a, W, H, large, small, autoscale, saturate) {
  let N = 2; while (N < 1.5 * Math.max(W, H)) N *= 2;
  const re = new Float64Array(N * N), im = new Float64Array(N * N);
  const offX = Math.floor((N - W) / 2), offY = Math.floor((N - H) / 2);
  const mir = (v, n) => { const p = 2 * n; v = ((v % p) + p) % p; return v < n ? v : p - 1 - v; };
  for (let y = 0; y < N; y++) { const sy = mir(y - offY, H); for (let x = 0; x < N; x++) re[y * N + x] = a[sy * W + mir(x - offX, W)]; }
  fft2(re, im, N);
  const fl = 2 * large / N, fs = 2 * small / N, sl = fl * fl, ss = fs * fs;
  for (let y = 0; y < N; y++) {
    const fy = y <= N / 2 ? y : N - y;
    const ryl = Math.exp(-fy * fy * sl), rys = Math.exp(-fy * fy * ss);
    for (let x = 0; x < N; x++) {
      const fxx = x <= N / 2 ? x : N - x;
      const f = (1 - ryl * Math.exp(-fxx * fxx * sl)) * rys * Math.exp(-fxx * fxx * ss);
      re[y * N + x] *= f; im[y * N + x] *= f;
    }
  }
  // inverse FFT via conjugation
  for (let i = 0; i < im.length; i++) im[i] = -im[i];
  fft2(re, im, N);
  const k = 1 / (N * N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) a[y * W + x] = re[(y + offY) * N + x + offX] * k;
  if (autoscale) {
    let lo, hi;
    if (saturate) { const t = a.slice().sort(); lo = t[Math.floor(t.length * 0.005)]; hi = t[Math.min(t.length - 1, Math.floor(t.length * 0.995))]; }
    else { lo = Infinity; hi = -Infinity; for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; } }
    const kk = 1 / Math.max(1e-12, hi - lo);
    for (let i = 0; i < a.length; i++) a[i] = Math.min(1, Math.max(0, (a[i] - lo) * kk));
  }
}
// Particles are usually the minority phase: if most pixels are bright, the particles are dark.
function autoDark(gray) {
  const h = new Float64Array(256);
  let mn = Infinity, mx = -Infinity;
  const step = Math.max(1, Math.floor(gray.length / 2e6));
  for (let i = 0; i < gray.length; i += step) { const v = gray[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
  const k = 256 / Math.max(1e-9, mx - mn);
  let n = 0;
  for (let i = 0; i < gray.length; i += step) { h[Math.min(255, ((gray[i] - mn) * k) | 0)]++; n++; }
  const t = otsu(h);
  let above = 0; for (let i = t + 1; i < 256; i++) above += h[i];
  return above > n / 2;
}

// Rolling-ball background (paraboloid form, exact and separable): background = opening of the
// image by a paraboloid of curvature 1/radius on an 8-bit intensity scale, as in ImageJ.
function subtractBackground(a, W, H, radius) {
  // like ImageJ: work on a shrunken copy for large radii (the background is smooth), then interpolate
  const f = radius <= 10 ? 1 : radius <= 30 ? 2 : radius <= 100 ? 4 : 8;
  const w = Math.ceil(W / f), h = Math.ceil(H / f);
  const sm = new Float32Array(w * h).fill(Infinity);
  for (let y = 0; y < H; y++) { const yo = ((y / f) | 0) * w; for (let x = 0; x < W; x++) { const i = yo + ((x / f) | 0); if (a[y * W + x] < sm[i]) sm[i] = a[y * W + x]; } }
  const s = 1 / (2 * (radius / f) * 255);
  parabolaErode(sm, w, h, s);
  for (let i = 0; i < sm.length; i++) sm[i] = -sm[i];
  parabolaErode(sm, w, h, s);
  for (let i = 0; i < sm.length; i++) sm[i] = -sm[i];
  let mn = Infinity;
  for (let y = 0; y < H; y++) {
    let fy = (y + 0.5) / f - 0.5; const y0 = Math.max(0, Math.min(h - 1, Math.floor(fy))), y1 = Math.min(h - 1, y0 + 1); fy = Math.max(0, Math.min(1, fy - y0));
    for (let x = 0; x < W; x++) {
      let fx = (x + 0.5) / f - 0.5; const x0 = Math.max(0, Math.min(w - 1, Math.floor(fx))), x1 = Math.min(w - 1, x0 + 1); fx = Math.max(0, Math.min(1, fx - x0));
      const bg = (sm[y0 * w + x0] * (1 - fx) + sm[y0 * w + x1] * fx) * (1 - fy) + (sm[y1 * w + x0] * (1 - fx) + sm[y1 * w + x1] * fx) * fy;
      const v = a[y * W + x] - (f === 1 ? bg : Math.min(bg, a[y * W + x]));
      a[y * W + x] = v; if (v < mn) mn = v;
    }
  }
  for (let i = 0; i < a.length; i++) a[i] -= mn;
}
// e(x) = min_q f(q) + s*(x-q)^2 along rows then columns (Felzenszwalb lower envelope).
function parabolaErode(a, W, H, s) {
  const n = Math.max(W, H);
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) f[x] = a[y * W + x] / s;
    dt1(f, W, d, v, z);
    for (let x = 0; x < W; x++) a[y * W + x] = d[x] * s;
  }
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) f[y] = a[y * W + x] / s;
    dt1(f, H, d, v, z);
    for (let y = 0; y < H; y++) a[y * W + x] = d[y] * s;
  }
}
function dt1(f, n, d, v, z) {
  let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let sv;
    for (;;) {
      const r = v[k];
      sv = ((f[q] + q * q) - (f[r] + r * r)) / (2 * q - 2 * r);
      if (sv <= z[k] && k > 0) k--; else break;
    }
    if (sv <= z[k]) { v[0] = q; z[0] = -Infinity; z[1] = Infinity; k = 0; continue; }
    k++; v[k] = q; z[k] = sv; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const r = v[k]; d[q] = (q - r) * (q - r) + f[r]; }
}
function gaussian(a, W, H, sigma) {
  const r = Math.max(1, Math.ceil(sigma * 3));
  const k = new Float32Array(2 * r + 1); let s = 0;
  for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-i * i / (2 * sigma * sigma)); s += k[i + r]; }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  const n = Math.max(W, H), line = new Float32Array(n + 2 * r), K = k.length;
  const pass = (len, get, set) => {
    for (let i = 0; i < len; i++) line[i + r] = get(i);
    for (let i = 0; i < r; i++) { line[i] = line[r]; line[len + r + i] = line[len + r - 1]; }
    for (let i = 0; i < len; i++) { let acc = 0; for (let j = 0; j < K; j++) acc += line[i + j] * k[j]; set(i, acc); }
  };
  for (let y = 0; y < H; y++) { const o = y * W; pass(W, (i) => a[o + i], (i, v) => { a[o + i] = v; }); }
  // vertical pass row by row (cache friendly)
  const src = new Float32Array(a), acc = new Float32Array(W);
  for (let y = 0; y < H; y++) {
    acc.fill(0);
    for (let j = 0; j < K; j++) {
      const yy = Math.min(H - 1, Math.max(0, y + j - r)) * W, kj = k[j];
      for (let x = 0; x < W; x++) acc[x] += src[yy + x] * kj;
    }
    a.set(acc, y * W);
  }
}
function median(a, W, H, r) {
  const src = new Float32Array(a), win = new Float32Array((2 * r + 1) ** 2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let n = 0;
    for (let j = -r; j <= r; j++) { const yy = Math.min(H - 1, Math.max(0, y + j)) * W; for (let i = -r; i <= r; i++) win[n++] = src[yy + Math.min(W - 1, Math.max(0, x + i))]; }
    a[y * W + x] = select(win, n, n >> 1);
  }
}
function select(arr, n, k) {
  let l = 0, r = n - 1;
  while (l < r) {
    const piv = arr[(l + r) >> 1]; let i = l, j = r;
    while (i <= j) { while (arr[i] < piv) i++; while (arr[j] > piv) j--; if (i <= j) { const t = arr[i]; arr[i] = arr[j]; arr[j] = t; i++; j--; } }
    if (k <= j) r = j; else if (k >= i) l = i; else break;
  }
  return arr[k];
}
// CLAHE (contrast-limited adaptive histogram equalization), tiles of about `block` pixels.
function clahe(a, W, H, block, slope) {
  const nx = Math.max(1, Math.round(W / block)), ny = Math.max(1, Math.round(H / block));
  const tw = W / nx, th = H / ny, B = 256;
  const maps = new Float32Array(nx * ny * B);
  const h = new Float64Array(B);
  for (let ty = 0; ty < ny; ty++) for (let tx = 0; tx < nx; tx++) {
    h.fill(0);
    const x0 = Math.floor(tx * tw), x1 = Math.floor((tx + 1) * tw), y0 = Math.floor(ty * th), y1 = Math.floor((ty + 1) * th);
    let n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { h[Math.min(B - 1, (a[y * W + x] * B) | 0)]++; n++; }
    const limit = Math.max(1, slope * n / B);
    let excess = 0;
    for (let i = 0; i < B; i++) if (h[i] > limit) { excess += h[i] - limit; h[i] = limit; }
    const add = excess / B;
    let c = 0; const o = (ty * nx + tx) * B;
    for (let i = 0; i < B; i++) { c += h[i] + add; maps[o + i] = c / Math.max(1, n); }
  }
  for (let y = 0; y < H; y++) {
    let fy = (y + 0.5) / th - 0.5; const ty0 = Math.max(0, Math.min(ny - 1, Math.floor(fy))), ty1 = Math.min(ny - 1, ty0 + 1);
    fy = Math.max(0, Math.min(1, fy - ty0));
    for (let x = 0; x < W; x++) {
      let fx = (x + 0.5) / tw - 0.5; const tx0 = Math.max(0, Math.min(nx - 1, Math.floor(fx))), tx1 = Math.min(nx - 1, tx0 + 1);
      fx = Math.max(0, Math.min(1, fx - tx0));
      const b = Math.min(B - 1, (a[y * W + x] * B) | 0);
      const v00 = maps[(ty0 * nx + tx0) * B + b], v01 = maps[(ty0 * nx + tx1) * B + b], v10 = maps[(ty1 * nx + tx0) * B + b], v11 = maps[(ty1 * nx + tx1) * B + b];
      a[y * W + x] = (v00 * (1 - fx) + v01 * fx) * (1 - fy) + (v10 * (1 - fx) + v11 * fx) * fy;
    }
  }
}

// ---------------------------------------------------------------- thresholding
function threshold(p, P) {
  const { W, H } = AG, a = P.a, N = W * H;
  const bin = new Uint8Array(N);
  const t = p.thr;
  if (t.local && t.local.on) {
    localThreshold(a, W, H, P.mn, P.mx, t.local, bin);
    return { bin, level: null, method: 'Local ' + t.local.method };
  }
  let level, method = t.method || 'Default';
  if (method === 'Manual') level = t.level;
  else {
    // For dark particles, run the method on the original (un-inverted) histogram, exactly as ImageJ
    // does for dark objects on a bright background, then convert the level back.
    const h = P.dark ? P.hist.slice().reverse() : P.hist.slice();
    let lv = autoLevel(method, h);
    if (!(lv >= 0)) { lv = autoLevel('Default', P.dark ? P.hist.slice().reverse() : P.hist.slice()); method += ' (failed → Default)'; }
    level = P.dark ? 254 - lv : lv;
  }
  const thr = P.mn + (level + 1) / 256 * (P.mx - P.mn);
  for (let i = 0; i < N; i++) bin[i] = a[i] >= thr ? 1 : 0;
  return { bin, level, method };
}
function autoLevel(m, h) {
  switch (m) {
    case 'Default': return ijDefault(h);
    case 'Otsu': return otsu(h);
    case 'Huang': return huang(h);
    case 'Intermodes': return intermodes(h);
    case 'IsoData': return isoData(h);
    case 'Li': return li(h);
    case 'MaxEntropy': return maxEntropy(h);
    case 'Mean': return meanT(h);
    case 'Minimum': return minimumT(h);
    case 'Triangle': return triangle(h);
    case 'Yen': return yen(h);
  }
  return ijDefault(h);
}
function ijDefault(data) {
  const maxV = data.length - 1;
  const c0 = data[0], cM = data[maxV];
  data[0] = 0; data[maxV] = 0;
  let min = 0; while (data[min] === 0 && min < maxV) min++;
  let max = maxV; while (data[max] === 0 && max > 0) max--;
  if (min >= max) { data[0] = c0; data[maxV] = cM; return data.length >> 1; }
  let mi = min, result;
  do {
    let s1 = 0, s2 = 0, s3 = 0, s4 = 0;
    for (let i = min; i <= mi; i++) { s1 += i * data[i]; s2 += data[i]; }
    for (let i = mi + 1; i <= max; i++) { s3 += i * data[i]; s4 += data[i]; }
    result = (s1 / s2 + s3 / s4) / 2;
    mi++;
  } while (mi + 1 <= result && mi < max - 1);
  data[0] = c0; data[maxV] = cM;
  return Math.round(result);
}
function otsu(data) {
  const L = data.length; let N = 0, S = 0;
  for (let k = 0; k < L; k++) { S += k * data[k]; N += data[k]; }
  let Sk = 0, N1 = data[0], best = 0, kStar = 0;
  for (let k = 1; k < L - 1; k++) {
    Sk += k * data[k]; N1 += data[k];
    const den = N1 * (N - N1);
    const bcv = den !== 0 ? ((N1 / N) * S - Sk) ** 2 / den : 0;
    if (bcv >= best) { best = bcv; kStar = k; }
  }
  return kStar;
}
function huang(data) {
  let first = 0; while (first < data.length && data[first] === 0) first++;
  let last = data.length - 1; while (last > first && data[last] === 0) last--;
  if (first === last) return first;
  const S = new Float64Array(last + 1), Wt = new Float64Array(last + 1);
  S[first] = data[first]; Wt[first] = first * data[first];
  for (let i = first + 1; i <= last; i++) { S[i] = S[i - 1] + data[i]; Wt[i] = Wt[i - 1] + i * data[i]; }
  const Cc = last - first, Smu = new Float64Array(last + 1 - first);
  for (let i = 1; i < Smu.length; i++) { const mu = 1 / (1 + i / Cc); Smu[i] = -mu * Math.log(mu) - (1 - mu) * Math.log(1 - mu); }
  let best = 0, bestE = Infinity;
  for (let t = first; t <= last; t++) {
    let ent = 0, mu = Math.round(Wt[t] / S[t]);
    for (let i = first; i <= t; i++) ent += Smu[Math.abs(i - mu)] * data[i];
    if (S[last] - S[t] > 0) { mu = Math.round((Wt[last] - Wt[t]) / (S[last] - S[t])); for (let i = t + 1; i <= last; i++) ent += Smu[Math.abs(i - mu)] * data[i]; }
    if (bestE > ent) { bestE = ent; best = t; }
  }
  return best;
}
function bimodal(y) { let modes = 0; for (let k = 1; k < y.length - 1; k++) if (y[k - 1] < y[k] && y[k + 1] < y[k]) { modes++; if (modes > 2) return false; } return modes === 2; }
function smoothUntilBimodal(data) {
  const h = Float64Array.from(data); let iter = 0;
  while (!bimodal(h)) {
    let prev = 0, cur = 0, next = h[0];
    for (let i = 0; i < h.length - 1; i++) { prev = cur; cur = next; next = h[i + 1]; h[i] = (prev + cur + next) / 3; }
    h[h.length - 1] = (cur + next) / 3;
    if (++iter > 10000) return null;
  }
  return h;
}
function intermodes(data) {
  const h = smoothUntilBimodal(data); if (!h) return -1;
  let tt = 0; for (let i = 1; i < h.length - 1; i++) if (h[i - 1] < h[i] && h[i + 1] < h[i]) tt += i;
  return Math.floor(tt / 2);
}
function minimumT(data) {
  const h = smoothUntilBimodal(data); if (!h) return -1;
  for (let i = 1; i < h.length - 1; i++) if (h[i - 1] > h[i] && h[i + 1] >= h[i]) return i;
  return -1;
}
function isoData(data) {
  let g = 0;
  for (let i = 1; i < data.length; i++) if (data[i] > 0) { g = i + 1; break; }
  for (;;) {
    let l = 0, totl = 0, h = 0, toth = 0;
    for (let i = 0; i < g + 1; i++) { totl += data[i]; l += data[i] * i; }
    for (let i = g + 1; i < data.length; i++) { toth += data[i]; h += data[i] * i; }
    if (totl > 0 && toth > 0) { l = Math.trunc(l / totl); h = Math.trunc(h / toth); if (g === Math.round((l + h) / 2)) break; }
    g++;
    if (g > data.length - 2) return -1;
  }
  return g;
}
function li(data) {
  let n = 0, m = 0; for (let i = 0; i < data.length; i++) { n += data[i]; m += i * data[i]; }
  let newT = m / n, oldT, thr = 0;
  let guard = 0;
  do {
    oldT = newT; thr = Math.trunc(oldT + 0.5);
    let sb = 0, nb = 0, so = 0, no = 0;
    for (let i = 0; i <= thr; i++) { sb += i * data[i]; nb += data[i]; }
    for (let i = thr + 1; i < data.length; i++) { so += i * data[i]; no += data[i]; }
    const mb = nb === 0 ? 0 : sb / nb, mo = no === 0 ? 0 : so / no;
    const temp = (mb - mo) / (Math.log(mb) - Math.log(mo));
    newT = temp < -2.220446049250313e-16 ? Math.trunc(temp - 0.5) : Math.trunc(temp + 0.5);
    if (!isFinite(newT)) return -1;
  } while (Math.abs(newT - oldT) > 0.5 && ++guard < 1000);
  return thr;
}
function maxEntropy(data) {
  let tot = 0; for (const v of data) tot += v;
  const L = data.length, nh = new Float64Array(L), P1 = new Float64Array(L), P2 = new Float64Array(L);
  for (let i = 0; i < L; i++) nh[i] = data[i] / tot;
  P1[0] = nh[0]; P2[0] = 1 - P1[0];
  for (let i = 1; i < L; i++) { P1[i] = P1[i - 1] + nh[i]; P2[i] = 1 - P1[i]; }
  const eps = 2.220446049250313e-16;
  let first = 0; for (let i = 0; i < L; i++) if (Math.abs(P1[i]) >= eps) { first = i; break; }
  let last = L - 1; for (let i = L - 1; i >= first; i--) if (Math.abs(P2[i]) >= eps) { last = i; break; }
  let thr = -1, maxE = -Infinity;
  for (let it = first; it <= last; it++) {
    let eb = 0; for (let i = 0; i <= it; i++) if (data[i] !== 0) { const q = nh[i] / P1[it]; eb -= q * Math.log(q); }
    let eo = 0; for (let i = it + 1; i < L; i++) if (data[i] !== 0) { const q = nh[i] / P2[it]; eo -= q * Math.log(q); }
    if (maxE < eb + eo) { maxE = eb + eo; thr = it; }
  }
  return thr;
}
function meanT(data) { let n = 0, s = 0; for (let i = 0; i < data.length; i++) { n += data[i]; s += i * data[i]; } return Math.floor(s / n); }
function triangle(data0) {
  const data = Array.from(data0), L = data.length;
  let min = 0, dmax = 0, max = 0, min2 = 0;
  for (let i = 0; i < L; i++) if (data[i] > 0) { min = i; break; }
  if (min > 0) min--;
  for (let i = L - 1; i > 0; i--) if (data[i] > 0) { min2 = i; break; }
  if (min2 < L - 1) min2++;
  for (let i = 0; i < L; i++) if (data[i] > dmax) { max = i; dmax = data[i]; }
  let inverted = false;
  if ((max - min) < (min2 - max)) { inverted = true; data.reverse(); min = L - 1 - min2; max = L - 1 - max; }
  if (min === max) return inverted ? L - 1 - min : min;
  let nx = data[max], ny = min - max, d = Math.hypot(nx, ny); nx /= d; ny /= d; d = nx * min + ny * data[min];
  let split = min, sd = 0;
  for (let i = min + 1; i <= max; i++) { const nd = nx * i + ny * data[i] - d; if (nd > sd) { split = i; sd = nd; } }
  split--;
  return inverted ? L - 1 - split : split;
}
function yen(data) {
  let tot = 0; for (const v of data) tot += v;
  const L = data.length, nh = new Float64Array(L), P1 = new Float64Array(L), P1s = new Float64Array(L), P2s = new Float64Array(L);
  for (let i = 0; i < L; i++) nh[i] = data[i] / tot;
  P1[0] = nh[0]; for (let i = 1; i < L; i++) P1[i] = P1[i - 1] + nh[i];
  P1s[0] = nh[0] * nh[0]; for (let i = 1; i < L; i++) P1s[i] = P1s[i - 1] + nh[i] * nh[i];
  P2s[L - 1] = 0; for (let i = L - 2; i >= 0; i--) P2s[i] = P2s[i + 1] + nh[i + 1] * nh[i + 1];
  let thr = -1, maxC = -Infinity;
  for (let it = 0; it < L; it++) {
    const c = -1 * ((P1s[it] * P2s[it]) > 0 ? Math.log(P1s[it] * P2s[it]) : 0) + 2 * ((P1[it] * (1 - P1[it])) > 0 ? Math.log(P1[it] * (1 - P1[it])) : 0);
    if (c > maxC) { maxC = c; thr = it; }
  }
  return thr;
}
// Local (adaptive) methods as in ImageJ "Auto Local Threshold", on the 0..1 normalized image.
function localThreshold(a, W, H, mn, mx, o, bin) {
  const N = W * H, k = 1 / (mx - mn), r = Math.max(1, Math.round(o.radius || 15));
  const v = new Float32Array(N); for (let i = 0; i < N; i++) v[i] = (a[i] - mn) * k;
  const m = o.method || 'Phansalkar';
  if (m === 'Bernsen') {
    const lo = new Float32Array(v), hi = new Float32Array(v);
    minMaxFilter(lo, W, H, r, false); minMaxFilter(hi, W, H, r, true);
    const ct = o.contrast ?? 15 / 255;
    for (let i = 0; i < N; i++) { const mid = (lo[i] + hi[i]) / 2; bin[i] = (hi[i] - lo[i] < ct) ? (mid >= 0.5 ? 1 : 0) : (v[i] >= mid ? 1 : 0); }
    return;
  }
  const mean = new Float32Array(v), sq = new Float32Array(N);
  for (let i = 0; i < N; i++) sq[i] = v[i] * v[i];
  boxMean(mean, W, H, r); boxMean(sq, W, H, r);
  const Kp = o.k;
  for (let i = 0; i < N; i++) {
    const mu = mean[i], sd = Math.sqrt(Math.max(0, sq[i] - mu * mu));
    let t;
    if (m === 'Mean') t = mu - (o.c ?? 0);
    else if (m === 'Niblack') t = mu + (Kp ?? 0.2) * sd - (o.c ?? 0);
    else if (m === 'Sauvola') t = mu * (1 + (Kp ?? 0.5) * (sd / 0.5 - 1));
    else t = mu * (1 + 2 * Math.exp(-10 * mu) + (Kp ?? 0.25) * (sd / 0.5 - 1)); // Phansalkar
    bin[i] = v[i] > t ? 1 : 0;
  }
}
function boxMean(a, W, H, r) {
  const line = new Float64Array(Math.max(W, H));
  for (let y = 0; y < H; y++) {
    const o = y * W; for (let x = 0; x < W; x++) line[x] = a[o + x];
    let s = 0; for (let x = -r - 1; x < r; x++) s += line[Math.min(W - 1, Math.max(0, x))];
    for (let x = 0; x < W; x++) { s += line[Math.min(W - 1, x + r)] - line[Math.max(0, x - r - 1)]; a[o + x] = s / (2 * r + 1); }
  }
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) line[y] = a[y * W + x];
    let s = 0; for (let y = -r - 1; y < r; y++) s += line[Math.min(H - 1, Math.max(0, y))];
    for (let y = 0; y < H; y++) { s += line[Math.min(H - 1, y + r)] - line[Math.max(0, y - r - 1)]; a[y * W + x] = s / (2 * r + 1); }
  }
}
function minMaxFilter(a, W, H, r, isMax) {
  const n = Math.max(W, H), line = new Float32Array(n), out = new Float32Array(n), dq = new Int32Array(n);
  const better = isMax ? (p, q) => p >= q : (p, q) => p <= q;
  const pass = (len) => {
    let h = 0, t = 0;
    for (let i = 0; i < len + r; i++) {
      if (i < len) { while (t > h && better(line[i], line[dq[t - 1]])) t--; dq[t++] = i; }
      const c = i - r;
      if (c >= 0) { while (dq[h] < c - r) h++; out[c] = line[dq[h]]; }
    }
  };
  for (let y = 0; y < H; y++) { for (let x = 0; x < W; x++) line[x] = a[y * W + x]; pass(W); for (let x = 0; x < W; x++) a[y * W + x] = out[x]; }
  for (let x = 0; x < W; x++) { for (let y = 0; y < H; y++) line[y] = a[y * W + x]; pass(H); for (let y = 0; y < H; y++) a[y * W + x] = out[y]; }
}

// ---------------------------------------------------------------- binary operations
function binaryOps(src, o) {
  const { W, H } = AG;
  let b = new Uint8Array(src);
  for (let i = 0; i < (o.close || 0); i++) { morph(b, W, H, true); morph(b, W, H, false); }
  if (o.fillHoles) fillHoles(b, W, H);
  for (let i = 0; i < (o.open || 0); i++) { morph(b, W, H, false); morph(b, W, H, true); }
  for (let i = 0; i < (o.erode || 0); i++) morph(b, W, H, false);
  for (let i = 0; i < (o.dilate || 0); i++) morph(b, W, H, true);
  if (o.watershed) { progress('Separating touching particles…'); watershed(b, W, H, o.wsTol ?? 0.5); }
  return b;
}
// 3x3 dilation (true) or erosion (false); pixels outside the image copy the nearest edge pixel.
function morph(b, W, H, dil) {
  const t = new Uint8Array(b.length);
  for (let y = 0; y < H; y++) {
    const o = y * W;
    for (let x = 0; x < W; x++) {
      const l = b[o + (x > 0 ? x - 1 : x)], c = b[o + x], r = b[o + (x < W - 1 ? x + 1 : x)];
      t[o + x] = dil ? (l | c | r) : (l & c & r);
    }
  }
  for (let y = 0; y < H; y++) {
    const u = (y > 0 ? y - 1 : y) * W, o = y * W, d = (y < H - 1 ? y + 1 : y) * W;
    for (let x = 0; x < W; x++) b[o + x] = dil ? (t[u + x] | t[o + x] | t[d + x]) : (t[u + x] & t[o + x] & t[d + x]);
  }
}
// Fill holes inside particles. Unlike a plain fill, a "hole" larger than maxFrac of the region is left
// alone: a closed frame or scale-bar box around the image must not turn everything into one particle.
function fillHoles(b, W, H, maxFrac = 0.005) {
  const N = W * H, seen = new Uint8Array(N), st = new Int32Array(N);
  let sp = 0;
  const push = (i) => { if (!b[i] && !seen[i]) { seen[i] = 1; st[sp++] = i; } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (sp) {
    const i = st[--sp], x = i % W, y = (i / W) | 0;
    if (x > 0) push(i - 1); if (x < W - 1) push(i + 1); if (y > 0) push(i - W); if (y < H - 1) push(i + W);
  }
  const maxHole = Math.max(16, N * maxFrac);
  for (let s0 = 0; s0 < N; s0++) {
    if (b[s0] || seen[s0]) continue;
    // one enclosed background region (4-connected)
    let n = 0, top = 0; seen[s0] = 2; st[n++] = s0;
    while (top < n) {
      const i = st[top++], x = i % W, y = (i / W) | 0;
      const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
      for (const q of nb) if (q >= 0 && !b[q] && !seen[q]) { seen[q] = 2; st[n++] = q; }
    }
    if (n <= maxHole) for (let k = 0; k < n; k++) b[st[k]] = 1;
  }
}
// Exact Euclidean distance map (to the nearest background pixel).
function edm(b, W, H) {
  const INF = 1e20, n = Math.max(W, H);
  const d2 = new Float32Array(W * H);
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) f[y] = b[y * W + x] ? INF : 0;
    dt1(f, H, d, v, z);
    for (let y = 0; y < H; y++) d2[y * W + x] = d[y];
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) f[x] = d2[y * W + x];
    dt1(f, W, d, v, z);
    for (let x = 0; x < W; x++) d2[y * W + x] = b[y * W + x] ? Math.sqrt(Math.min(d[x], 1e12)) : 0;
  }
  return d2;
}
// EDM watershed, like ImageJ: (1) find the peaks of the distance map that rise at least `tol`
// pixels above the saddle joining them to a higher peak (ImageJ uses 0.5); (2) grow every peak
// downhill level by level (priority flooding, FIFO within a level so fronts stay balanced);
// (3) where two particles meet, remove the pixels of one side so they are separate (8-connected).
function watershed(b, W, H, tol) {
  const N = W * H, E = edm(b, W, H);
  let maxK = 0, nFg = 0;
  const key = new Uint16Array(N);
  for (let i = 0; i < N; i++) if (b[i]) { const k = Math.min(65535, Math.round(E[i] * 16)); key[i] = k; if (k > maxK) maxK = k; nFg++; }
  const cnt = new Int32Array(maxK + 2);
  for (let i = 0; i < N; i++) if (b[i]) cnt[maxK - key[i] + 1]++;
  for (let k = 1; k < cnt.length; k++) cnt[k] += cnt[k - 1];
  const order = new Int32Array(nFg);
  for (let i = 0; i < N; i++) if (b[i]) order[cnt[maxK - key[i]]++] = i;
  // (1) significant peaks: union-find over descending levels
  const par = new Int32Array(N).fill(-1), pk = new Float32Array(N), top = new Int32Array(N);
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  const roots = new Int32Array(8);
  for (let k = 0; k < nFg; k++) {
    const p = order[k], x = p % W, y = (p / W) | 0, v = E[p];
    par[p] = p; pk[p] = v; top[p] = p;
    let nr = 0;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy; if (yy < 0 || yy >= H) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const xx = x + dx; if (xx < 0 || xx >= W) continue;
        const q = yy * W + xx; if (par[q] < 0) continue;
        const r = find(q);
        let dup = false; for (let j = 0; j < nr; j++) if (roots[j] === r) { dup = true; break; }
        if (!dup) roots[nr++] = r;
      }
    }
    if (!nr) continue;
    let main = roots[0];
    for (let j = 1; j < nr; j++) if (pk[roots[j]] > pk[main]) main = roots[j];
    par[p] = main;
    for (let j = 0; j < nr; j++) { const r = roots[j]; if (r !== main && pk[r] - v < tol) par[r] = main; }
  }
  // (2) priority flood from the peak pixel of every surviving component
  const lab = new Int32Array(N), head = new Int32Array(maxK + 1).fill(-1), tail = new Int32Array(maxK + 1).fill(-1);
  const next = par; // reuse memory
  const queued = new Uint8Array(N);
  let nl = 0, cur = maxK;
  const peaks = [];
  for (let k = 0; k < nFg; k++) { const p = order[k]; if (par[p] === p) peaks.push(top[p]); }
  next.fill(-1);
  const push = (i, k) => { if (k > cur) k = cur; queued[i] = 1; if (tail[k] < 0) head[k] = i; else next[tail[k]] = i; tail[k] = i; };
  for (const p of peaks) { lab[p] = ++nl; push(p, key[p]); }
  while (cur >= 0) {
    const i = head[cur];
    if (i < 0) { cur--; continue; }
    head[cur] = next[i]; if (head[cur] < 0) tail[cur] = -1;
    const x = i % W, y = (i / W) | 0;
    if (!lab[i]) {
      let best = -1, bl = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy; if (yy < 0 || yy >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx; if (xx < 0 || xx >= W || (!dx && !dy)) continue;
          const q = yy * W + xx; if (lab[q] > 0 && E[q] > best) { best = E[q]; bl = lab[q]; }
        }
      }
      lab[i] = bl;
    }
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy; if (yy < 0 || yy >= H) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx; if (xx < 0 || xx >= W || (!dx && !dy)) continue;
        const q = yy * W + xx; if (b[q] && !queued[q]) push(q, key[q]);
      }
    }
  }
  // (3) separation lines
  const cut = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x; if (!b[p]) continue;
    const a = lab[p]; let line = false;
    for (let dy = -1; dy <= 1 && !line; dy++) {
      const yy = y + dy; if (yy < 0 || yy >= H) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx; if (xx < 0 || xx >= W) continue;
        const q = yy * W + xx;
        if (b[q] && lab[q] !== a && lab[q] < a) { line = true; break; }
      }
    }
    if (line) cut.push(p);
  }
  for (const p of cut) b[p] = 0;
}

// ---------------------------------------------------------------- manual edits
function applyEdits(bin, ed, P) {
  if (!ed || (!ed.adds?.length && !ed.cuts?.length)) return bin;
  const { W, H } = AG, b = new Uint8Array(bin);
  // edits are stored in full-image pixels; convert to the analysis grid
  const conv = (arr) => arr.map((v, i) => (i % 2 ? v - P.oy : v - P.ox) / P.s);
  for (const poly of ed.adds || []) fillPoly(b, W, H, conv(poly));
  for (const line0 of ed.cuts || []) {
    const line = conv(line0);
    for (let i = 0; i + 3 < line.length; i += 2) {
      const x0 = line[i], y0 = line[i + 1], x1 = line[i + 2], y1 = line[i + 3];
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
      for (let s = 0; s <= n; s++) {
        const x = x0 + (x1 - x0) * s / n, y = y0 + (y1 - y0) * s / n;
        for (let yy = Math.floor(y - 1); yy <= Math.ceil(y + 1); yy++) for (let xx = Math.floor(x - 1); xx <= Math.ceil(x + 1); xx++)
          if (xx >= 0 && yy >= 0 && xx < W && yy < H && (xx + 0.5 - x) ** 2 + (yy + 0.5 - y) ** 2 <= 1.25) b[yy * W + xx] = 0;
      }
    }
  }
  return b;
}
function fillPoly(b, W, H, pts) {
  const n = pts.length / 2; if (n < 3) return;
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) { y0 = Math.min(y0, pts[i * 2 + 1]); y1 = Math.max(y1, pts[i * 2 + 1]); }
  const xs = [];
  for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(H - 1, Math.ceil(y1)); y++) {
    const yc = y + 0.5; xs.length = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ya = pts[i * 2 + 1], yb = pts[j * 2 + 1];
      if ((ya > yc) !== (yb > yc)) xs.push(pts[i * 2] + (yc - ya) / (yb - ya) * (pts[j * 2] - pts[i * 2]));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2)
      for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(W - 1, Math.floor(xs[k + 1] - 0.5)); x++) b[y * W + x] = 1;
  }
}

// ---------------------------------------------------------------- labeling and measurement
// Row layout of one particle (all in pixels): see COLS below.
const COLS = ['area', 'perim', 'feret', 'minFeret', 'feretAngle', 'major', 'minor', 'angle', 'cx', 'cy', 'bx', 'by', 'bw', 'bh', 'hullArea', 'mean', 'min', 'max', 'sd', 'edge'];
function measureAll(b, minPx) {
  const { W, H, gray } = AG, N = W * H;
  const lab = new Int32Array(N), st = new Int32Array(N);
  const rows = [], vlist = [], offs = [0];
  let id = 0;
  minPx = Math.max(1, minPx || 1);
  for (let s = 0; s < N; s++) {
    if (!b[s] || lab[s]) continue;
    // flood fill (8-connected), remembering pixels so specks can be dropped
    let sp = 0, top = 0; const L = ++id; lab[s] = L; st[sp++] = s;
    while (top < sp) {
      const i = st[top++], x = i % W, y = (i / W) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy; if (yy < 0 || yy >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx; if (xx < 0 || xx >= W) continue;
          const q = yy * W + xx; if (b[q] && !lab[q]) { lab[q] = L; st[sp++] = q; }
        }
      }
    }
    if (sp < minPx) { for (let k = 0; k < sp; k++) lab[st[k]] = -1; id--; continue; }
    // moments and gray statistics
    let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, gs = 0, gq = 0, gmn = Infinity, gmx = -Infinity;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let k = 0; k < sp; k++) {
      const i = st[k], x = i % W, y = (i / W) | 0;
      sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
      const g = gray[i]; gs += g; gq += g * g; if (g < gmn) gmn = g; if (g > gmx) gmx = g;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    const n = sp, mx = sx / n, my = sy / n;
    // outline (crack following, 8-connected), vertices at pixel corners where the direction changes
    const sx0 = s % W, sy0 = (s / W) | 0;
    const verts = trace(lab, W, H, L, sx0, sy0);
    const perim = tracedPerimeter(verts);
    const hull = convexHull(verts);
    const hullArea = polyArea(hull);
    const fr = feret(hull);
    // ellipse with the same second moments, scaled to the same area (ImageJ EllipseFitter)
    const u20 = sxx / n - mx * mx + 1 / 12, u02 = syy / n - my * my + 1 / 12, u11 = sxy / n - mx * my;
    const tr = u20 + u02, det = u20 * u02 - u11 * u11, disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
    const l1 = tr / 2 + disc, l2 = Math.max(1e-12, tr / 2 - disc);
    let major = 4 * Math.sqrt(l1), minor = 4 * Math.sqrt(l2);
    const k = Math.sqrt(n / (Math.PI * major * minor / 4)); major *= k; minor *= k;
    let ang = Math.abs(u11) < 1e-12 && Math.abs(u20 - u02) < 1e-12 ? 0 : 0.5 * Math.atan2(-2 * u11, u20 - u02) * 180 / Math.PI;
    if (ang < 0) ang += 180;
    const mean = gs / n, sd = n > 1 ? Math.sqrt(Math.max(0, (gq - gs * gs / n) / (n - 1))) : 0;
    const edge = (x0 === 0 || y0 === 0 || x1 === W - 1 || y1 === H - 1) ? 1 : 0;
    rows.push([n, perim, fr.max, fr.min, fr.angle, major, minor, ang, mx + 0.5, my + 0.5, x0, y0, x1 - x0 + 1, y1 - y0 + 1, hullArea, mean, gmn, gmx, sd, edge]);
    for (const v of verts) vlist.push(v);
    offs.push(vlist.length);
  }
  return { rows, verts: Int32Array.from(vlist), offs: Int32Array.from(offs), cols: COLS };
}
const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
function trace(lab, W, H, L, sx, sy) {
  const fg = (x, y) => x >= 0 && y >= 0 && x < W && y < H && lab[y * W + x] === L;
  // pixels ahead-left / ahead-right of corner (x,y) for heading d (0 right, 1 down, 2 left, 3 up)
  const pl = (x, y, d) => d === 0 ? fg(x, y - 1) : d === 1 ? fg(x, y) : d === 2 ? fg(x - 1, y) : fg(x - 1, y - 1);
  const pr = (x, y, d) => d === 0 ? fg(x, y) : d === 1 ? fg(x - 1, y) : d === 2 ? fg(x - 1, y - 1) : fg(x, y - 1);
  const out = [];
  let x = sx, y = sy, d = 3, guard = 0;
  do {
    let nd;
    if (pl(x, y, d)) nd = (d + 3) & 3; else if (pr(x, y, d)) nd = d; else nd = (d + 1) & 3;
    if (nd !== d) out.push(x, y);
    d = nd; x += DX[d]; y += DY[d];
    if (++guard > 8 * W * H + 16) break;
  } while (x !== sx || y !== sy);
  return out;
}
// ImageJ PolygonRoi.getTracedPerimeter
function tracedPerimeter(v) {
  const n = v.length / 2; if (n < 2) return 0;
  let sdx = 0, sdy = 0, nc = 0;
  let dx1 = v[0] - v[(n - 1) * 2], dy1 = v[1] - v[(n - 1) * 2 + 1];
  let side1 = Math.abs(dx1) + Math.abs(dy1), corner = false;
  for (let i = 0; i < n; i++) {
    const nx = (i + 1) % n;
    const dx2 = v[nx * 2] - v[i * 2], dy2 = v[nx * 2 + 1] - v[i * 2 + 1];
    sdx += Math.abs(dx1); sdy += Math.abs(dy1);
    const side2 = Math.abs(dx2) + Math.abs(dy2);
    if (side1 > 1 || !corner) { corner = true; nc++; } else corner = false;
    dx1 = dx2; dy1 = dy2; side1 = side2;
  }
  return sdx + sdy - nc * (2 - Math.SQRT2);
}
function convexHull(v) {
  const n = v.length / 2, P = [];
  for (let i = 0; i < n; i++) P.push([v[i * 2], v[i * 2 + 1]]);
  P.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (P.length < 3) return P;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  lo.pop(); up.pop();
  return lo.concat(up);
}
function polyArea(h) { let a = 0; for (let i = 0, j = h.length - 1; i < h.length; j = i++) a += (h[j][0] + h[i][0]) * (h[j][1] - h[i][1]); return Math.abs(a / 2); }
function feret(h) {
  let max = 0, angle = 0;
  for (let i = 0; i < h.length; i++) for (let j = i + 1; j < h.length; j++) {
    const dx = h[j][0] - h[i][0], dy = h[j][1] - h[i][1], d = dx * dx + dy * dy;
    if (d > max) { max = d; let a = Math.atan2(-(dy), dx) * 180 / Math.PI; if (a < 0) a += 180; if (a >= 180) a -= 180; angle = a; }
  }
  // minimum caliper width over the hull edges
  let min = Infinity;
  if (h.length < 3) min = h.length === 2 ? 0 : 0;
  for (let i = 0; i < h.length && h.length >= 3; i++) {
    const a = h[i], b = h[(i + 1) % h.length];
    const ex = b[0] - a[0], ey = b[1] - a[1], L = Math.hypot(ex, ey); if (!L) continue;
    let w = 0; for (const q of h) w = Math.max(w, Math.abs((q[0] - a[0]) * ey - (q[1] - a[1]) * ex) / L);
    if (w < min) min = w;
  }
  return { max: Math.sqrt(max), min: isFinite(min) ? min : 0, angle };
}

// ---------------------------------------------------------------- previews
// downsampled previews: the prepared image (PV, maybe after a chosen step) and the threshold mask (P)
function previews(PV, bin, maxDim, P) {
  const one = (src, W, H, conv) => {
    const f = Math.max(1, Math.ceil(Math.max(W, H) / maxDim));
    const w = Math.ceil(W / f), h = Math.ceil(H / f), out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sum = 0, n = 0;
      for (let yy = y * f; yy < Math.min(H, y * f + f); yy++) for (let xx = x * f; xx < Math.min(W, x * f + f); xx++) { sum += src[yy * W + xx]; n++; }
      out[y * w + x] = conv(sum / n);
    }
    return { w, h, out };
  };
  const k = 255 / (PV.mx - PV.mn);
  const pr = one(PV.a, PV.ag.W, PV.ag.H, (v) => Math.max(0, Math.min(255, (v - PV.mn) * k)));
  const mk = one(bin, P.ag.W, P.ag.H, (v) => Math.round(v * 255));
  return { w: pr.w, h: pr.h, proc: pr.out, mw: mk.w, mh: mk.h, mask: mk.out };
}

// ---------------------------------------------------------------- HRTEM: FFT, line profile
function fftRegion(x0, y0, N) {
  const { W, gray } = G;
  const re = new Float64Array(N * N), im = new Float64Array(N * N);
  let mean = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) mean += gray[(y0 + y) * W + x0 + x];
  mean /= N * N;
  for (let y = 0; y < N; y++) {
    const wy = 0.5 - 0.5 * Math.cos(2 * Math.PI * (y + 0.5) / N);
    for (let x = 0; x < N; x++) {
      const wx = 0.5 - 0.5 * Math.cos(2 * Math.PI * (x + 0.5) / N);
      re[y * N + x] = (gray[(y0 + y) * W + x0 + x] - mean) * wx * wy;
    }
  }
  fft2(re, im, N);
  const mag = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const sx = (x + N / 2) % N, sy = (y + N / 2) % N, i = sy * N + sx;
    mag[y * N + x] = Math.log(1 + Math.hypot(re[i], im[i]));
  }
  // strongest spots (local maxima away from the centre), one of each symmetric pair
  const c = N / 2, peaks = [];
  for (let y = 2; y < N - 2; y++) for (let x = 2; x < N - 2; x++) {
    const r = Math.hypot(x - c, y - c); if (r < Math.max(4, N / 64)) continue;
    if (y > c || (y === c && x < c)) continue;
    const v = mag[y * N + x]; let isMax = true;
    for (let j = -2; j <= 2 && isMax; j++) for (let i = -2; i <= 2; i++) if ((i || j) && mag[(y + j) * N + x + i] > v) { isMax = false; break; }
    if (isMax) peaks.push({ x, y, v, r });
  }
  // significance: compare with the median at the same radius
  const radial = new Float64Array(Math.ceil(N * 0.75)), rc = new Float64Array(radial.length);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const r = Math.round(Math.hypot(x - c, y - c)); if (r < radial.length) { radial[r] += mag[y * N + x]; rc[r]++; } }
  for (const p of peaks) { const r = Math.round(p.r); p.s = p.v - radial[r] / Math.max(1, rc[r]); }
  // sub-pixel position: intensity-weighted centroid of the 3×3 neighbourhood above its minimum
  for (const p of peaks) {
    let mn = Infinity; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) mn = Math.min(mn, mag[(p.y + j) * N + p.x + i]);
    let sw = 0, sx = 0, sy = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const w = mag[(p.y + j) * N + p.x + i] - mn; sw += w; sx += w * i; sy += w * j; }
    if (sw > 0) { p.x += sx / sw; p.y += sy / sw; p.r = Math.hypot(p.x - c, p.y - c); }
  }
  peaks.sort((a, b) => b.s - a.s);
  let mn = Infinity, mx = -Infinity; for (const v of mag) { if (v < mn) mn = v; if (v > mx) mx = v; }
  const img = new Uint8Array(N * N);
  // display: clip the brightest 0.1% so faint spots show
  const hist = new Float64Array(1024); for (const v of mag) hist[Math.min(1023, ((v - mn) / (mx - mn + 1e-12) * 1023) | 0)]++;
  let acc = 0, hi = 1023; for (let i = 1023; i >= 0; i--) { acc += hist[i]; if (acc > N * N * 0.001) { hi = i; break; } }
  const top = mn + (hi / 1023) * (mx - mn), bot = mn + (top - mn) * 0.35;
  for (let i = 0; i < N * N; i++) img[i] = Math.max(0, Math.min(255, (mag[i] - bot) / (top - bot) * 255));
  return { N, img, mag, peaks: peaks.slice(0, 12).map((p) => ({ x: p.x, y: p.y, r: p.r, s: p.s })) };
}
function fft2(re, im, N) {
  const rr = new Float64Array(N), ii = new Float64Array(N);
  for (let y = 0; y < N; y++) { for (let x = 0; x < N; x++) { rr[x] = re[y * N + x]; ii[x] = im[y * N + x]; } fft1(rr, ii); for (let x = 0; x < N; x++) { re[y * N + x] = rr[x]; im[y * N + x] = ii[x]; } }
  for (let x = 0; x < N; x++) { for (let y = 0; y < N; y++) { rr[y] = re[y * N + x]; ii[y] = im[y * N + x]; } fft1(rr, ii); for (let y = 0; y < N; y++) { re[y * N + x] = rr[y]; im[y * N + x] = ii[y]; } }
}
function fft1(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const ur = re[i + j], ui = im[i + j];
        const vr = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci, vi = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr;
        re[i + j] = ur + vr; im[i + j] = ui + vi; re[i + j + len / 2] = ur - vr; im[i + j + len / 2] = ui - vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
function sample(x, y) {
  const { W, H, gray } = G;
  x -= 0.5; y -= 0.5;
  const x0 = Math.max(0, Math.min(W - 1, Math.floor(x))), y0 = Math.max(0, Math.min(H - 1, Math.floor(y)));
  const x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1), fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0));
  return (gray[y0 * W + x0] * (1 - fx) + gray[y0 * W + x1] * fx) * (1 - fy) + (gray[y1 * W + x0] * (1 - fx) + gray[y1 * W + x1] * fx) * fy;
}
function profile(a, b, width) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(2, Math.round(L) + 1);
  const ux = (b[0] - a[0]) / Math.max(1e-9, L), uy = (b[1] - a[1]) / Math.max(1e-9, L), px = -uy, py = ux;
  const v = new Float64Array(n), hw = (Math.max(1, Math.round(width)) - 1) / 2;
  for (let i = 0; i < n; i++) {
    const t = L * i / (n - 1); let s = 0, c = 0;
    for (let w = -hw; w <= hw + 1e-9; w += 1) { s += sample(a[0] + ux * t + px * w, a[1] + uy * t + py * w); c++; }
    v[i] = s / c;
  }
  // dominant period (fringe spacing) from the 1-D spectrum of the detrended profile
  const m = 1 << Math.ceil(Math.log2(n * 2)), re = new Float64Array(m), im = new Float64Array(m);
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sx += i; sy += v[i]; sxx += i * i; sxy += i * v[i]; }
  const sl = (n * sxy - sx * sy) / Math.max(1e-12, n * sxx - sx * sx), ic = (sy - sl * sx) / n;
  for (let i = 0; i < n; i++) re[i] = (v[i] - (ic + sl * i)) * (0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / n));
  fft1(re, im);
  let best = 0, bk = 0;
  const step = L / (n - 1);
  for (let k = 2; k < m / 2; k++) { const p = re[k] * re[k] + im[k] * im[k]; if (p > best && m / k * step < L / 1.5) { best = p; bk = k; } }
  let period = null;
  if (bk) {
    const pw = (k) => re[k] * re[k] + im[k] * im[k];
    const y0 = Math.sqrt(pw(bk - 1)), y1 = Math.sqrt(pw(bk)), y2 = Math.sqrt(pw(bk + 1));
    const off = (y0 - y2) / (2 * (y0 - 2 * y1 + y2) || 1);
    period = m / (bk + Math.max(-0.5, Math.min(0.5, off))) * step;
  }
  return { v: Array.from(v), length: L, period };
}
// Snap a line drawn along a scale bar to the ends of the bar (a straight uniform run of pixels).
function snapScaleBar(a, b) {
  const { W, H, gray } = G;
  const horiz = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 10) return null;
  let best = null;
  for (let off = -3; off <= 3; off++) {
    if (horiz) {
      const y = Math.round((a[1] + b[1]) / 2 - 0.5) + off; if (y < 0 || y >= H) continue;
      const xa = Math.round(Math.min(a[0], b[0])), xb = Math.round(Math.max(a[0], b[0]));
      const mid = []; for (let x = Math.round(xa + (xb - xa) * 0.3); x <= Math.round(xa + (xb - xa) * 0.7); x++) if (x >= 0 && x < W) mid.push(gray[y * W + x]);
      if (mid.length < 3) continue;
      mid.sort((p, q) => p - q); const ref = mid[mid.length >> 1];
      let lo = Infinity, hi = -Infinity; for (const v of mid) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      if (hi - lo > 0.08) continue;
      const tol = 0.12;
      let x0 = Math.round((xa + xb) / 2), x1 = x0;
      while (x0 > 0 && Math.abs(gray[y * W + x0 - 1] - ref) < tol) x0--;
      while (x1 < W - 1 && Math.abs(gray[y * W + x1 + 1] - ref) < tol) x1++;
      const L = x1 - x0 + 1;
      if (Math.abs(L - len) / len < 0.2 && (!best || L > best.L)) best = { a: [x0, y + 0.5], b: [x1 + 1, y + 0.5], L };
    } else {
      const x = Math.round((a[0] + b[0]) / 2 - 0.5) + off; if (x < 0 || x >= W) continue;
      const ya = Math.round(Math.min(a[1], b[1])), yb = Math.round(Math.max(a[1], b[1]));
      const mid = []; for (let y = Math.round(ya + (yb - ya) * 0.3); y <= Math.round(ya + (yb - ya) * 0.7); y++) if (y >= 0 && y < H) mid.push(gray[y * W + x]);
      if (mid.length < 3) continue;
      mid.sort((p, q) => p - q); const ref = mid[mid.length >> 1];
      let lo = Infinity, hi = -Infinity; for (const v of mid) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      if (hi - lo > 0.08) continue;
      let y0 = Math.round((ya + yb) / 2), y1 = y0;
      while (y0 > 0 && Math.abs(gray[(y0 - 1) * W + x] - ref) < 0.12) y0--;
      while (y1 < H - 1 && Math.abs(gray[(y1 + 1) * W + x] - ref) < 0.12) y1++;
      const L = y1 - y0 + 1;
      if (Math.abs(L - len) / len < 0.2 && (!best || L > best.L)) best = { a: [x + 0.5, y0], b: [x + 0.5, y1 + 1], L };
    }
  }
  return best;
}
