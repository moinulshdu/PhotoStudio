// Full-resolution export, rendered in tiles so any size works on a phone.
import { buildExifApp1, insertApp1 } from './exif.js';

const sleep = () => new Promise((r) => setTimeout(r, 0));

export function outputSize(G, longEdge) {
  let w = G.outW, h = G.outH;
  if (longEdge && Math.max(w, h) > longEdge) { const k = longEdge / Math.max(w, h); w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k)); }
  return [w, h];
}

// opts: {format:'jpeg'|'tiff16'|'png', quality (1-100), longEdge, meta, keepMeta, keepGps, overlays:[{data:Uint8ClampedArray RGBA, x, y, w, h}]}
export async function exportImage(engine, U, G, opts, progress = () => {}) {
  const [W, H] = outputSize(G, opts.longEdge);
  const scale = W / G.outW;
  const float = opts.format === 'tiff16' && engine.floatRT;
  const tileW = Math.min(W, 2048), band = Math.min(H, 256);
  const view = { outW: G.outW, outH: G.outH, scale, invS: G.rotS[2] };
  let jpegBuf = null, strips = [], stripCounts = [], tiffOffset = 8, bandCv = null;
  if (opts.format !== 'tiff16') jpegBuf = new Uint8Array(W * H * 4);
  for (let y0 = 0; y0 < H; y0 += band) {
    const bh = Math.min(band, H - y0);
    const bandBuf = float ? new Float32Array(W * bh * 4) : new Uint8Array(W * bh * 4);
    for (let x0 = 0; x0 < W; x0 += tileW) {
      const tw = Math.min(tileW, W - x0);
      const px = engine.renderToArray(U, { ...view, w: tw, h: bh, offX: -x0, offY: -y0 }, float);
      for (let r = 0; r < bh; r++) bandBuf.set(px.subarray(r * tw * 4, (r + 1) * tw * 4), (r * W + x0) * 4);
    }
    if (opts.bandDraw) {
      if (!bandCv || bandCv.width !== W || bandCv.height !== bh) { bandCv = document.createElement('canvas'); bandCv.width = W; bandCv.height = bh; }
      const g = bandCv.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, bh);
      g.save(); g.translate(0, -y0); opts.bandDraw(g, W, H); g.restore();
      composite(bandBuf, W, y0, bh, { data: g.getImageData(0, 0, W, bh).data, x: 0, y: y0, w: W, h: bh }, float);
    }
    if (opts.overlays) for (const ov of opts.overlays) composite(bandBuf, W, y0, bh, ov, float);
    if (jpegBuf) jpegBuf.set(bandBuf, y0 * W * 4);
    else {
      const strip = toU16Strip(bandBuf, W, bh, float);
      const comp = await deflate(strip);
      strips.push(comp); stripCounts.push(comp.length);
    }
    progress(Math.min(0.95, (y0 + bh) / H * (jpegBuf ? 0.6 : 0.95)));
    await sleep();
  }
  if (opts.format === 'png') {
    progress(0.7);
    const blob = await pngBlob(jpegBuf, W, H);
    progress(1);
    return { blob, w: W, h: H, ext: 'png', type: 'image/png' };
  }
  if (jpegBuf) {
    progress(0.65);
    let bytes = await encodeJpeg(jpegBuf, W, H, opts.quality || 92);
    const meta = opts.keepMeta ? { ...(opts.meta || {}) } : {};
    if (!opts.keepGps) delete meta.GPS;
    meta.width = W; meta.height = H;
    bytes = insertApp1(bytes, buildExifApp1(meta));
    progress(1);
    return { blob: new Blob([bytes], { type: 'image/jpeg' }), w: W, h: H, ext: 'jpg', type: 'image/jpeg' };
  }
  // TIFF 16-bit, deflate + horizontal predictor
  const ifd = buildTiffIfd(W, H, band, stripCounts, opts);
  const header = new Uint8Array(8);
  const dvh = new DataView(header.buffer);
  dvh.setUint16(0, 0x4949); dvh.setUint16(2, 42, true);
  const dataLen = stripCounts.reduce((a, b) => a + b, 0);
  dvh.setUint32(4, 8 + dataLen + (dataLen & 1), true);
  progress(1);
  const pad = dataLen & 1 ? [new Uint8Array(1)] : [];
  return { blob: new Blob([header, ...strips, ...pad, ifd(8 + dataLen + (dataLen & 1))], { type: 'image/tiff' }), w: W, h: H, ext: 'tif', type: 'image/tiff' };
}

function composite(buf, W, y0, bh, ov, float) {
  const s = float ? 1 / 255 : 1;
  for (let y = Math.max(y0, ov.y); y < Math.min(y0 + bh, ov.y + ov.h); y++) {
    for (let x = Math.max(0, ov.x); x < Math.min(W, ov.x + ov.w); x++) {
      const o = ((y - ov.y) * ov.w + (x - ov.x)) * 4;
      const a = ov.data[o + 3] / 255; if (!a) continue;
      const d = ((y - y0) * W + x) * 4;
      for (let c = 0; c < 3; c++) buf[d + c] = buf[d + c] * (1 - a) + ov.data[o + c] * s * a;
    }
  }
}

function toU16Strip(buf, W, h, float) {
  const out = new Uint16Array(W * h * 3);
  const k = float ? 65535 : 257;
  for (let y = 0; y < h; y++) {
    let prev = [0, 0, 0];
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, o = (y * W + x) * 3;
      for (let c = 0; c < 3; c++) {
        const v = Math.max(0, Math.min(65535, Math.round(buf[i + c] * k)));
        out[o + c] = (v - prev[c]) & 65535; prev[c] = v;
      }
    }
  }
  return new Uint8Array(out.buffer);
}

async function deflate(bytes) {
  const cs = new CompressionStream('deflate');
  const stream = new Blob([bytes]).stream().pipeThrough(cs);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function buildTiffIfd(W, H, rps, counts, opts) {
  return (ifdOffset) => {
    const meta = opts.keepMeta ? (opts.meta || {}) : {};
    const ascii = (s) => new TextEncoder().encode(String(s) + '\0');
    const entries = [];
    const nStrips = counts.length;
    const offsets = []; let o = 8; for (const c of counts) { offsets.push(o); o += c; }
    entries.push([256, 4, [W]], [257, 4, [H]], [258, 3, [16, 16, 16]], [259, 3, [8]], [262, 3, [2]]);
    if (meta.Make) entries.push([271, 2, ascii(meta.Make)]);
    if (meta.Model) entries.push([272, 2, ascii(meta.Model)]);
    entries.push([273, 4, offsets], [274, 3, [1]], [277, 3, [3]], [278, 4, [rps]], [279, 4, counts], [284, 3, [1]]);
    entries.push([305, 2, ascii('Photo Studio')], [317, 3, [2]], [339, 3, [1, 1, 1]]);
    entries.sort((a, b) => a[0] - b[0]);
    const size = { 2: 1, 3: 2, 4: 4 };
    let extra = 0;
    for (const [, t, v] of entries) { const n = size[t] * v.length; if (n > 4) extra += n + (n & 1); }
    const len = 2 + entries.length * 12 + 4 + extra;
    const buf = new ArrayBuffer(len), dv = new DataView(buf);
    dv.setUint16(0, entries.length, true);
    let dataOff = 2 + entries.length * 12 + 4;
    entries.forEach(([tag, type, v], i) => {
      const p = 2 + i * 12;
      dv.setUint16(p, tag, true); dv.setUint16(p + 2, type, true); dv.setUint32(p + 4, v.length, true);
      const n = size[type] * v.length;
      let target = p + 8;
      if (n > 4) { dv.setUint32(p + 8, ifdOffset + dataOff, true); target = dataOff; dataOff += n + (n & 1); }
      for (let k = 0; k < v.length; k++) {
        if (type === 2) dv.setUint8(target + k, v[k]);
        else if (type === 3) dv.setUint16(target + k * 2, v[k], true);
        else dv.setUint32(target + k * 4, v[k], true);
      }
    });
    dv.setUint32(2 + entries.length * 12, 0, true);
    void nStrips;
    return new Uint8Array(buf);
  };
}

let worker = null, wid = 1; const wp = new Map();
function encodeJpeg(data, width, height, quality) {
  if (!worker) {
    worker = new Worker(new URL('./export-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { const p = wp.get(e.data.id); wp.delete(e.data.id); e.data.error ? p.reject(new Error(e.data.error)) : p.resolve(e.data.bytes); };
  }
  return new Promise((resolve, reject) => {
    const id = wid++; wp.set(id, { resolve, reject });
    worker.postMessage({ id, data, width, height, quality }, [data.buffer]);
  });
}

async function pngBlob(rgba, W, H) {
  // PNG via canvas is limited to ~16 MP on iPhone; larger images are written as JPEG instead.
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer), W, H), 0, 0);
  return new Promise((res) => c.toBlob(res, 'image/png'));
}
