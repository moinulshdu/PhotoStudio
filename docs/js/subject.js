// Subject detection with U²-Net (small, 4.6 MB), run on the device with ONNX Runtime.
let sessionP = null;

function loadOrt() {
  if (self.ort) return Promise.resolve(self.ort);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/ort/ort.wasm.min.js', import.meta.url).href;
    s.onload = () => resolve(self.ort);
    s.onerror = () => reject(new Error('Could not load the AI engine.'));
    document.head.appendChild(s);
  });
}

async function getSession() {
  if (!sessionP) sessionP = (async () => {
    const ort = await loadOrt();
    ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href;
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
    const model = await (await fetch(new URL('../models/u2netp.onnx', import.meta.url))).arrayBuffer();
    return ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  })().catch((e) => { sessionP = null; throw e; });
  return sessionP;
}

// proxy: {w,h,data Float32 RGB raw values}; linear: whether values are linear light.
// Returns Uint8Array mask at (mw x mh).
export async function detectSubject(proxy, linear, mw, mh) {
  const session = await getSession();
  const S = 320;
  const { w, h, data } = proxy;
  // display-ready copy of the proxy
  let k = 1;
  if (linear) {
    const ls = [];
    for (let i = 0; i < data.length; i += 3 * 11) ls.push(Math.max(data[i], data[i + 1], data[i + 2]));
    ls.sort((a, b) => a - b);
    k = 1 / Math.max(1e-4, ls[Math.floor(ls.length * 0.99)] || 1);
  }
  const enc = (v) => { v = Math.min(1, Math.max(0, v * k)); return linear ? (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) : v; };
  const disp = new Float32Array(w * h * 3);
  for (let i = 0; i < disp.length; i++) disp[i] = enc(data[i]);
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  const input = new Float32Array(3 * S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const sx = (x + 0.5) * w / S - 0.5, sy = (y + 0.5) * h / S - 0.5;
    for (let c = 0; c < 3; c++) input[c * S * S + y * S + x] = (bilinear(disp, w, h, 3, c, sx, sy) - mean[c]) / std[c];
  }
  const ort = self.ort;
  const feeds = { [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, S, S]) };
  const out = await session.run(feeds);
  const pred = out[session.outputNames[0]].data;
  let mn = Infinity, mx = -Infinity;
  for (const v of pred) { if (v < mn) mn = v; if (v > mx) mx = v; }
  const pm = new Float32Array(S * S);
  for (let i = 0; i < pm.length; i++) pm[i] = (pred[i] - mn) / Math.max(1e-6, mx - mn);
  // upsample to proxy size and refine edges with a guided filter (follows real edges)
  const gray = new Float32Array(w * h), p = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    gray[i] = 0.299 * disp[i * 3] + 0.587 * disp[i * 3 + 1] + 0.114 * disp[i * 3 + 2];
    p[i] = bilinear(pm, S, S, 1, 0, (x + 0.5) * S / w - 0.5, (y + 0.5) * S / h - 0.5);
  }
  const r = Math.max(2, Math.round(Math.max(w, h) / 160));
  const q = guidedFilter(gray, p, w, h, r, 1e-3);
  const res = new Uint8Array(mw * mh);
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
    let v = bilinear(q, w, h, 1, 0, (x + 0.5) * w / mw - 0.5, (y + 0.5) * h / mh - 0.5);
    v = Math.min(1, Math.max(0, (v - 0.25) / 0.5));
    res[y * mw + x] = Math.round(v * 255);
  }
  return res;
}

function bilinear(a, w, h, ch, c, x, y) {
  x = Math.max(0, Math.min(w - 1, x)); y = Math.max(0, Math.min(h - 1, y));
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  const g = (X, Y) => a[(Y * w + X) * ch + c];
  return (g(x0, y0) * (1 - fx) + g(x1, y0) * fx) * (1 - fy) + (g(x0, y1) * (1 - fx) + g(x1, y1) * fx) * fy;
}

function boxFilter(a, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let s = 0; const o = y * w;
    for (let x = -r; x <= r; x++) s += a[o + Math.max(0, Math.min(w - 1, x))];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = s / (2 * r + 1);
      s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.max(0, Math.min(h - 1, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / (2 * r + 1);
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

function guidedFilter(I, p, w, h, r, eps) {
  const n = w * h;
  const II = new Float32Array(n), Ip = new Float32Array(n);
  for (let i = 0; i < n; i++) { II[i] = I[i] * I[i]; Ip[i] = I[i] * p[i]; }
  const mI = boxFilter(I, w, h, r), mp = boxFilter(p, w, h, r), mII = boxFilter(II, w, h, r), mIp = boxFilter(Ip, w, h, r);
  const a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const varI = mII[i] - mI[i] * mI[i], cov = mIp[i] - mI[i] * mp[i];
    a[i] = cov / (varI + eps); b[i] = mp[i] - a[i] * mI[i];
  }
  const ma = boxFilter(a, w, h, r), mb = boxFilter(b, w, h, r);
  const q = new Float32Array(n);
  for (let i = 0; i < n; i++) q[i] = ma[i] * I[i] + mb[i];
  return q;
}
