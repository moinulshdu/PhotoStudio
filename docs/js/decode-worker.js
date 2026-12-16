// Decode worker: TIFF (8/16/32-bit int & float, none/LZW/Deflate/PackBits, strips/tiles,
// chunky/planar, predictors), FITS (8/16/32/-32/-64), and conversion of decoded
// 8/16-bit pixel buffers (JPEG, RAW) into normalized half-float RGB.
import { toHalf, halfTable } from './half.js';

self.onmessage = async (ev) => {
  const { id, cmd } = ev.data;
  try {
    let out;
    if (cmd === 'tiff') out = await decodeTiff(ev.data.buf, ev.data.opts);
    else if (cmd === 'fits') out = decodeFits(ev.data.buf, ev.data.opts);
    else if (cmd === 'pixels') out = fromPixels(ev.data);
    else if (cmd === 'heic') out = await decodeHeic(ev.data.buf, ev.data.opts);
    else throw new Error('Unknown command ' + cmd);
    const transfer = [out.data.buffer, out.proxy.data.buffer];
    self.postMessage({ id, out }, transfer);
  } catch (e) {
    self.postMessage({ id, error: (e && e.message) || String(e) });
  }
};

// ---------------------------------------------------------------- common output
// Build half RGB at (possibly reduced) size from a sample getter.
// get(x, y, c) returns a normalized float (0..1 nominal).
function buildOutput(W, H, channels, get, opts, info) {
  const maxDim = opts.maxDim || 16384, maxPix = opts.maxPixels || 1e9;
  let f = 1;
  while (Math.ceil(W / f) > maxDim || Math.ceil(H / f) > maxDim || Math.ceil(W / f) * Math.ceil(H / f) > maxPix) f++;
  const w = Math.ceil(W / f), h = Math.ceil(H / f);
  const data = new Uint16Array(w * h * 3);
  const mono = channels < 3;
  let i = 0;
  if (f === 1) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const r = get(x, y, 0);
      if (mono) { const hv = toHalf(r); data[i++] = hv; data[i++] = hv; data[i++] = hv; }
      else { data[i++] = toHalf(r); data[i++] = toHalf(get(x, y, 1)); data[i++] = toHalf(get(x, y, 2)); }
    }
  } else {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let a = 0, b = 0, c = 0, n = 0;
      for (let yy = y * f; yy < Math.min(H, y * f + f); yy++) for (let xx = x * f; xx < Math.min(W, x * f + f); xx++) {
        a += get(xx, yy, 0); if (!mono) { b += get(xx, yy, 1); c += get(xx, yy, 2); } n++;
      }
      a /= n; b /= n; c /= n;
      if (mono) { b = a; c = a; }
      data[i++] = toHalf(a); data[i++] = toHalf(b); data[i++] = toHalf(c);
    }
  }
  if (f > 1) info.downscaled = f;
  return { w, h, data, proxy: makeProxy(w, h, data), info };
}

// Small float copy (<=1024 px) for CPU work: subject detection, heal source search.
export function makeProxy(w, h, half) {
  const T = halfTable();
  const s = Math.max(1, Math.ceil(Math.max(w, h) / 1024));
  const pw = Math.max(1, Math.floor(w / s)), ph = Math.max(1, Math.floor(h / s));
  const p = new Float32Array(pw * ph * 3);
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let yy = y * s; yy < y * s + s && yy < h; yy++) for (let xx = x * s; xx < x * s + s && xx < w; xx++) {
      const k = (yy * w + xx) * 3; r += T[half[k]]; g += T[half[k + 1]]; b += T[half[k + 2]]; n++;
    }
    const o = (y * pw + x) * 3; p[o] = r / n; p[o + 1] = g / n; p[o + 2] = b / n;
  }
  return { w: pw, h: ph, scale: s, data: p };
}

// ---------------------------------------------------------------- pixels (JPEG/RAW)
function fromPixels({ w, h, channels, stride, bits, pixels, opts }) {
  const max = bits === 16 ? 65535 : 255;
  const inv = 1 / max;
  const st = stride || channels;
  const get = (x, y, c) => pixels[(y * w + x) * st + c] * inv;
  return buildOutput(w, h, channels, get, opts || {}, { bits });
}

// ---------------------------------------------------------------- TIFF
const T = { W: 256, H: 257, BPS: 258, COMP: 259, PHOTO: 262, STRIPOFF: 273, ORIENT: 274, SPP: 277, RPS: 278,
  STRIPCNT: 279, PLANAR: 284, PRED: 317, TW: 322, TH: 323, TILEOFF: 324, TILECNT: 325, EXTRA: 338, SFMT: 339, SUBFILE: 254 };

function readIFDs(dv, le) {
  const ifds = [];
  let off = dv.getUint32(4, le);
  const seen = new Set();
  while (off && off < dv.byteLength && !seen.has(off) && ifds.length < 64) {
    seen.add(off);
    const n = dv.getUint16(off, le);
    const tags = {};
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12;
      const tag = dv.getUint16(e, le), type = dv.getUint16(e + 2, le), count = dv.getUint32(e + 4, le);
      const size = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8 }[type] || 1;
      const total = size * count;
      const vo = total <= 4 ? e + 8 : dv.getUint32(e + 8, le);
      const vals = [];
      if (vo + total > dv.byteLength) continue;
      for (let k = 0; k < Math.min(count, 1 << 20); k++) {
        const p = vo + k * size;
        if (type === 3) vals.push(dv.getUint16(p, le));
        else if (type === 4 || type === 13) vals.push(dv.getUint32(p, le));
        else if (type === 8) vals.push(dv.getInt16(p, le));
        else if (type === 9) vals.push(dv.getInt32(p, le));
        else if (type === 5) vals.push(dv.getUint32(p, le) / (dv.getUint32(p + 4, le) || 1));
        else if (type === 11) vals.push(dv.getFloat32(p, le));
        else if (type === 12) vals.push(dv.getFloat64(p, le));
        else vals.push(dv.getUint8(p));
      }
      tags[tag] = type === 2 ? String.fromCharCode(...vals).replace(/\0+$/, '') : vals;
    }
    ifds.push(tags);
    off = dv.getUint32(off + 2 + n * 12, le);
  }
  return ifds;
}

async function inflate(bytes) {
  const ds = new DecompressionStream('deflate');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function unpackBits(src, expected) {
  const out = new Uint8Array(expected);
  let i = 0, o = 0;
  while (i < src.length && o < expected) {
    const n = (src[i] << 24) >> 24; i++;
    if (n >= 0) { for (let k = 0; k <= n && o < expected; k++) out[o++] = src[i++]; }
    else if (n !== -128) { const v = src[i++]; for (let k = 0; k < 1 - n && o < expected; k++) out[o++] = v; }
  }
  return out;
}

function lzw(src, expected) {
  const out = new Uint8Array(expected);
  const prefix = new Int32Array(4096), suffix = new Uint8Array(4096), first = new Uint8Array(4096), len = new Int32Array(4096);
  for (let i = 0; i < 256; i++) { prefix[i] = -1; suffix[i] = i; first[i] = i; len[i] = 1; }
  let o = 0, bitBuf = 0, bitCnt = 0, p = 0, codeLen = 9, next = 258, old = -1;
  while (o < expected) {
    while (bitCnt < codeLen) {
      if (p >= src.length) return out;
      bitBuf = ((bitBuf << 8) | src[p++]) >>> 0; bitCnt += 8;
    }
    const code = (bitBuf >>> (bitCnt - codeLen)) & ((1 << codeLen) - 1);
    bitCnt -= codeLen; bitBuf &= (1 << bitCnt) - 1;
    if (code === 257) break;
    if (code === 256) { codeLen = 9; next = 258; old = -1; continue; }
    if (old === -1) { out[o++] = suffix[code]; old = code; continue; }
    const firstChar = code < next ? first[code] : first[old];
    if (next < 4096) { prefix[next] = old; suffix[next] = firstChar; first[next] = first[old]; len[next] = len[old] + 1; next++; }
    if (code >= next) break; // corrupt stream
    const L = len[code];
    let pos = o + L - 1;
    for (let k = code; k !== -1; k = prefix[k]) { if (pos < expected) out[pos] = suffix[k]; pos--; }
    o += L;
    old = code;
    if (next >= (1 << codeLen) - 1 && codeLen < 12) codeLen++;
  }
  return out;
}

async function decodeTiff(buf, opts = {}) {
  const dv = new DataView(buf);
  const bo = dv.getUint16(0);
  const le = bo === 0x4949;
  if (bo !== 0x4949 && bo !== 0x4d4d) throw new Error('Not a TIFF file');
  const magic = dv.getUint16(2, le);
  if (magic === 43) throw new Error('BigTIFF files are not supported yet. Save as a regular TIFF from your stacking app.');
  if (magic !== 42) throw new Error('Not a TIFF file');
  const ifds = readIFDs(dv, le);
  if (!ifds.length) throw new Error('TIFF has no images');
  // pick the largest full-resolution image
  let best = null, bestPix = -1;
  for (const t of ifds) {
    const w = t[T.W]?.[0] || 0, h = t[T.H]?.[0] || 0;
    if ((t[T.SUBFILE]?.[0] || 0) & 1) continue;
    if (w * h > bestPix) { best = t; bestPix = w * h; }
  }
  if (!best) best = ifds[0];
  const t = best;
  const W = t[T.W][0], H = t[T.H][0];
  const spp = t[T.SPP]?.[0] || 1;
  const bps = t[T.BPS]?.[0] || 1;
  const comp = t[T.COMP]?.[0] || 1;
  const photo = t[T.PHOTO]?.[0] ?? 1;
  const planar = t[T.PLANAR]?.[0] || 1;
  const pred = t[T.PRED]?.[0] || 1;
  const sfmt = t[T.SFMT]?.[0] || 1;
  if (photo === 32803 || photo === 34892) throw new Error('This TIFF holds undemosaiced sensor data. Open the camera RAW file instead.');
  if (photo === 6 || comp === 6 || comp === 7) throw new Error('JPEG-compressed TIFF is not supported. Save as uncompressed, LZW or ZIP TIFF.');
  if (photo === 3) throw new Error('Palette (indexed color) TIFF is not supported.');
  if (photo === 5) throw new Error('CMYK TIFF is not supported.');
  if (![1, 8, 16, 32, 64].includes(bps)) throw new Error(bps + '-bit TIFF is not supported.');
  if (![1, 5, 8, 32946, 32773].includes(comp)) throw new Error('TIFF compression type ' + comp + ' is not supported.');
  const bytesPer = Math.max(1, bps / 8);
  const tiled = !!t[T.TW];
  const tw = tiled ? t[T.TW][0] : W;
  const th = tiled ? t[T.TH][0] : (t[T.RPS]?.[0] || H);
  const offs = tiled ? t[T.TILEOFF] : t[T.STRIPOFF];
  const cnts = tiled ? t[T.TILECNT] : t[T.STRIPCNT];
  const chunkSpp = planar === 2 ? 1 : spp;
  const rowBytes = Math.ceil(tw * chunkSpp * bps / 8);
  // Full uncompressed sample buffer
  const planes = planar === 2 ? spp : 1;
  const planeStride = W * H * chunkSpp * bytesPer;
  const full = new Uint8Array(planeStride * planes);
  const tilesAcross = Math.ceil(W / tw), tilesDown = Math.ceil(H / th);
  const perPlane = tilesAcross * tilesDown;
  for (let k = 0; k < offs.length; k++) {
    const plane = Math.floor(k / perPlane);
    const idx = k % perPlane;
    const tx = (idx % tilesAcross) * tw, ty = Math.floor(idx / tilesAcross) * th;
    const rows = tiled ? th : Math.min(th, H - ty);
    const expected = rowBytes * rows;
    let raw = new Uint8Array(buf, offs[k], Math.min(cnts ? cnts[k] : expected, buf.byteLength - offs[k]));
    let dec;
    if (comp === 1) dec = raw;
    else if (comp === 5) dec = lzw(raw, expected);
    else if (comp === 8 || comp === 32946) dec = await inflate(raw);
    else dec = unpackBits(raw, expected);
    if (pred === 2) undoHorizontal(dec, rowBytes, rows, tw, chunkSpp, bps, le);
    else if (pred === 3) dec = undoFloatPred(dec, rowBytes, rows, tw, chunkSpp, bytesPer, le);
    // copy rows into full buffer (in file byte order)
    for (let r = 0; r < rows; r++) {
      const yy = ty + r; if (yy >= H) break;
      const n = Math.min(tw, W - tx) * chunkSpp * bytesPer;
      const src = dec.subarray(r * rowBytes, r * rowBytes + n);
      full.set(src, plane * planeStride + (yy * W + tx) * chunkSpp * bytesPer);
    }
  }
  if (bps === 1) throw new Error('1-bit (black & white) TIFF is not supported.');
  const fdv = new DataView(full.buffer);
  // predictor 3 already converted to native little-endian float layout
  const fle = pred === 3 ? true : le;
  let reader;
  if (sfmt === 3) reader = bps === 32 ? (o) => fdv.getFloat32(o, fle) : bps === 64 ? (o) => fdv.getFloat64(o, fle) : (o) => halfAt(fdv, o, fle);
  else if (sfmt === 2) reader = bps === 8 ? (o) => fdv.getInt8(o) : bps === 16 ? (o) => fdv.getInt16(o, fle) : (o) => fdv.getInt32(o, fle);
  else reader = bps === 8 ? (o) => full[o] : bps === 16 ? (o) => fdv.getUint16(o, fle) : (o) => fdv.getUint32(o, fle);
  const colorCh = (photo === 2 && spp >= 3) ? 3 : 1;
  const off = (x, y, c) => planar === 2 ? c * planeStride + (y * W + x) * bytesPer : ((y * W + x) * spp + c) * bytesPer;
  let scale, bias = 0;
  if (sfmt === 3 || (sfmt === 1 && bps === 32) || sfmt === 2) {
    // floats / 32-bit ints / signed: normalize by data range
    let mx = -Infinity, mn = Infinity;
    const step = Math.max(1, Math.floor(W * H / 2e6));
    for (let p = 0; p < W * H; p += step) {
      const x = p % W, y = (p / W) | 0;
      for (let c = 0; c < colorCh; c++) { const v = reader(off(x, y, c)); if (isFinite(v)) { if (v > mx) mx = v; if (v < mn) mn = v; } }
    }
    if (sfmt === 3) { scale = mx > 1.0001 ? 1 / mx : 1; bias = mn < 0 ? 0 : 0; }
    else if (sfmt === 2) { bias = mn < 0 ? -mn : 0; scale = 1 / Math.max(1e-9, mx + bias); }
    else scale = 1 / Math.max(1, mx);
  } else scale = 1 / (Math.pow(2, bps) - 1);
  const inv = photo === 0;
  const get = (x, y, c) => {
    let v = (reader(off(x, y, c)) + bias) * scale;
    if (!(v > 0)) v = 0;
    return inv ? 1 - v : v;
  };
  const info = { format: 'TIFF', bits: bps, sampleFormat: sfmt === 3 ? 'float' : 'integer', channels: colorCh,
    width: W, height: H, compression: comp, orientation: t[T.ORIENT]?.[0] || 1 };
  // text tags and resolution: used to find the pixel size of microscope images
  const texts = [];
  for (const q of ifds) for (const [k, v] of Object.entries(q)) if (typeof v === 'string' && v.length > 2) texts.push(`[tag ${k}]\n` + v.slice(0, 40000));
  info.text = texts.join('\n').slice(0, 120000);
  if (t[282]) info.res = { x: t[282][0], y: t[283]?.[0], unit: t[296]?.[0] ?? 2 };
  return buildOutput(W, H, colorCh, get, opts, info);
}

function halfAt(dv, o, le) {
  const h = dv.getUint16(o, le);
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
  if (e === 0) return s * m * 5.960464477539063e-8;
  if (e === 31) return 0;
  return s * (1 + m / 1024) * Math.pow(2, e - 15);
}

function undoHorizontal(d, rowBytes, rows, w, spp, bps, le) {
  if (bps === 8) {
    for (let r = 0; r < rows; r++) { const o = r * rowBytes; for (let i = spp; i < w * spp; i++) d[o + i] = (d[o + i] + d[o + i - spp]) & 255; }
  } else if (bps === 16) {
    const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    for (let r = 0; r < rows; r++) { const o = r * rowBytes; for (let i = spp; i < w * spp; i++) dv.setUint16(o + i * 2, (dv.getUint16(o + i * 2, le) + dv.getUint16(o + (i - spp) * 2, le)) & 65535, le); }
  } else if (bps === 32) {
    const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    for (let r = 0; r < rows; r++) { const o = r * rowBytes; for (let i = spp; i < w * spp; i++) dv.setUint32(o + i * 4, (dv.getUint32(o + i * 4, le) + dv.getUint32(o + (i - spp) * 4, le)) >>> 0, le); }
  }
}

// Floating point predictor (Adobe TN3): bytes are split into planes and differenced.
function undoFloatPred(d, rowBytes, rows, w, spp, bytesPer, le) {
  const out = new Uint8Array(d.length);
  const n = w * spp;
  for (let r = 0; r < rows; r++) {
    const o = r * rowBytes;
    for (let i = spp; i < rowBytes; i++) d[o + i] = (d[o + i] + d[o + i - spp]) & 255;
    for (let i = 0; i < n; i++) {
      for (let b = 0; b < bytesPer; b++) {
        // planes are stored most-significant byte first; write little-endian
        out[o + i * bytesPer + (bytesPer - 1 - b)] = d[o + b * n + i];
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- FITS
function decodeFits(buf, opts = {}) {
  const bytes = new Uint8Array(buf);
  const hdr = {};
  let pos = 0, done = false;
  while (!done && pos + 2880 <= bytes.length) {
    for (let c = 0; c < 36; c++) {
      const card = String.fromCharCode(...bytes.subarray(pos + c * 80, pos + c * 80 + 80));
      const key = card.slice(0, 8).trim();
      if (key === 'END') { done = true; break; }
      if (card[8] === '=') {
        let v = card.slice(10).split('/')[0].trim();
        if (v.startsWith("'")) v = card.slice(10).match(/'([^']*)'/)?.[1]?.trim() ?? '';
        else if (v === 'T' || v === 'F') v = v === 'T';
        else v = Number(v);
        hdr[key] = v;
      }
    }
    pos += 2880;
  }
  if (!hdr.SIMPLE && hdr.SIMPLE !== false) throw new Error('Not a FITS file');
  const bitpix = hdr.BITPIX, naxis = hdr.NAXIS;
  if (!naxis || naxis < 2) throw new Error('This FITS file has no image in its main section (it may be compressed .fz or a table).');
  const W = hdr.NAXIS1, H = hdr.NAXIS2, D = naxis >= 3 ? (hdr.NAXIS3 || 1) : 1;
  const bz = hdr.BZERO || 0, bs = hdr.BSCALE ?? 1;
  const bpp = Math.abs(bitpix) / 8;
  const dv = new DataView(buf, pos);
  const plane = W * H * bpp;
  if (pos + plane * Math.min(D, 3) > buf.byteLength) throw new Error('FITS file is truncated.');
  const rd = bitpix === 8 ? (o) => dv.getUint8(o) : bitpix === 16 ? (o) => dv.getInt16(o) : bitpix === 32 ? (o) => dv.getInt32(o)
    : bitpix === -32 ? (o) => dv.getFloat32(o) : bitpix === -64 ? (o) => dv.getFloat64(o) : null;
  if (!rd) throw new Error('FITS BITPIX ' + bitpix + ' not supported.');
  const ch = D >= 3 ? 3 : 1;
  const topDown = String(hdr.ROWORDER || '').toUpperCase().includes('TOP');
  const at = (x, y, c) => { const yy = topDown ? y : H - 1 - y; return bz + bs * rd(c * plane + (yy * W + x) * bpp); };
  let mx = -Infinity, mn = Infinity;
  const step = Math.max(1, Math.floor(W * H / 2e6));
  for (let p = 0; p < W * H; p += step) for (let c = 0; c < ch; c++) {
    const v = at(p % W, (p / W) | 0, c); if (isFinite(v)) { if (v > mx) mx = v; if (v < mn) mn = v; }
  }
  let scale;
  if (bitpix === 8) scale = 1 / 255;
  else if (bitpix === 16 && bz === 32768) scale = 1 / 65535;
  else scale = mx > 1.0001 ? 1 / mx : 1;
  const bias = mn < 0 && bitpix !== 16 ? 0 : 0;
  const get = (x, y, c) => { const v = (at(x, y, c) + bias) * scale; return v > 0 ? v : 0; };
  const info = { format: 'FITS', bits: Math.abs(bitpix), sampleFormat: bitpix < 0 ? 'float' : 'integer', channels: ch, width: W, height: H,
    object: hdr.OBJECT || '', telescope: hdr.TELESCOP || '', exposure: hdr.EXPTIME || hdr.EXPOSURE || '' };
  return buildOutput(W, H, ch, get, opts, info);
}

// ---------------------------------------------------------------- HEIC / HEIF (iPhone photos)
// Browsers other than Safari cannot decode HEIC, so Photo Studio carries libheif (WebAssembly).
let heifLib = null;
async function decodeHeic(buf, opts = {}) {
  if (!heifLib) {
    const { default: factory } = await import('../vendor/heif/libheif-bundle.mjs');
    heifLib = factory();
    if (heifLib && typeof heifLib.then === 'function') heifLib = await heifLib;
  }
  const decoder = new heifLib.HeifDecoder();
  const images = decoder.decode(new Uint8Array(buf));
  if (!images || !images.length) throw new Error('This HEIC file contains no readable image.');
  const im = images[0];
  const w = im.get_width(), h = im.get_height();
  const out = await new Promise((resolve, reject) =>
    im.display({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }, (r) => (r ? resolve(r) : reject(new Error('Could not decode this HEIC image.')))));
  for (const i of images) i.free?.();
  const px = out.data;
  const get = (x, y, c) => px[(y * w + x) * 4 + c] / 255;
  return buildOutput(w, h, 3, get, opts, { format: 'HEIC', bits: 8, width: w, height: h });
}
