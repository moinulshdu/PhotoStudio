// Minimal EXIF reader (JPEG/TIFF) and writer (for exported JPEGs).
const TAGS = {
  0x010f: 'Make', 0x0110: 'Model', 0x0112: 'Orientation', 0x0131: 'Software', 0x0132: 'DateTime',
  0x013b: 'Artist', 0x8298: 'Copyright', 0x829a: 'ExposureTime', 0x829d: 'FNumber', 0x8827: 'ISO',
  0x9003: 'DateTimeOriginal', 0x920a: 'FocalLength', 0xa434: 'LensModel', 0x8769: 'ExifIFD', 0x8825: 'GPSIFD',
};

export function readExifFromJpeg(buf) {
  const b = new Uint8Array(buf);
  if (b[0] !== 0xff || b[1] !== 0xd8) return {};
  let p = 2;
  while (p + 4 < b.length) {
    if (b[p] !== 0xff) break;
    const marker = b[p + 1];
    const len = (b[p + 2] << 8) | b[p + 3];
    if (marker === 0xe1 && b[p + 4] === 0x45 && b[p + 5] === 0x78 && b[p + 6] === 0x69 && b[p + 7] === 0x66) {
      return readTiffTags(new DataView(buf, p + 10, len - 8));
    }
    if (marker === 0xda) break;
    p += 2 + len;
  }
  return {};
}

export function readTiffTags(dv) {
  const out = {};
  try {
    const le = dv.getUint16(0) === 0x4949;
    const readIfd = (off, target) => {
      if (off <= 0 || off + 2 > dv.byteLength) return;
      const n = dv.getUint16(off, le);
      for (let i = 0; i < n; i++) {
        const e = off + 2 + i * 12;
        if (e + 12 > dv.byteLength) break;
        const tag = dv.getUint16(e, le), type = dv.getUint16(e + 2, le), count = dv.getUint32(e + 4, le);
        const size = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 }[type] || 1;
        const vo = size * count <= 4 ? e + 8 : dv.getUint32(e + 8, le);
        const val = (k) => {
          const q = vo + k * size;
          if (type === 3) return dv.getUint16(q, le);
          if (type === 4) return dv.getUint32(q, le);
          if (type === 9) return dv.getInt32(q, le);
          if (type === 5) return dv.getUint32(q, le) / (dv.getUint32(q + 4, le) || 1);
          if (type === 10) return dv.getInt32(q, le) / (dv.getInt32(q + 4, le) || 1);
          return dv.getUint8(q);
        };
        if (vo + size * count > dv.byteLength) continue;
        let v;
        if (type === 2) { v = ''; for (let k = 0; k < count; k++) { const c = dv.getUint8(vo + k); if (!c) break; v += String.fromCharCode(c); } v = v.trim(); }
        else if (count === 1) v = val(0);
        else { v = []; for (let k = 0; k < Math.min(count, 16); k++) v.push(val(k)); }
        target[tag] = v;
      }
    };
    const ifd0 = {}; readIfd(dv.getUint32(4, le), ifd0);
    const exif = {}; if (ifd0[0x8769]) readIfd(ifd0[0x8769], exif);
    const gps = {}; if (ifd0[0x8825]) readIfd(ifd0[0x8825], gps);
    for (const [k, v] of Object.entries({ ...ifd0, ...exif })) { const name = TAGS[k]; if (name && !name.endsWith('IFD')) out[name] = v; }
    if (gps[2] && gps[4]) {
      const dms = (a) => Array.isArray(a) ? a[0] + a[1] / 60 + a[2] / 3600 : a;
      let lat = dms(gps[2]), lon = dms(gps[4]);
      if (gps[1] === 'S') lat = -lat; if (gps[3] === 'W') lon = -lon;
      out.GPS = { lat, lon };
    }
  } catch (e) { /* ignore broken EXIF */ }
  return out;
}

// ---- writer -------------------------------------------------------------
// meta: {Make, Model, Software, DateTimeOriginal, ExposureTime, FNumber, ISO, FocalLength, LensModel, GPS:{lat,lon}, width, height}
export function buildExifApp1(meta) {
  const ifd0 = [], exif = [], gps = [];
  const ascii = (s) => ({ type: 2, data: new TextEncoder().encode(String(s) + '\0') });
  const short = (v) => ({ type: 3, data: [v] });
  const long = (v) => ({ type: 4, data: [v] });
  const rat = (arr) => ({ type: 5, data: arr.map(toRational) });
  const now = fmtDate(new Date());
  if (meta.Make) ifd0.push([0x010f, ascii(meta.Make)]);
  if (meta.Model) ifd0.push([0x0110, ascii(meta.Model)]);
  ifd0.push([0x0112, short(1)]);
  ifd0.push([0x0131, ascii(meta.Software || 'Photo Studio')]);
  ifd0.push([0x0132, ascii(now)]);
  if (meta.ExposureTime) exif.push([0x829a, rat([meta.ExposureTime])]);
  if (meta.FNumber) exif.push([0x829d, rat([meta.FNumber])]);
  if (meta.ISO) exif.push([0x8827, short(Math.min(65535, Math.round(meta.ISO)))]);
  if (meta.DateTimeOriginal) exif.push([0x9003, ascii(meta.DateTimeOriginal)]);
  if (meta.FocalLength) exif.push([0x920a, rat([meta.FocalLength])]);
  exif.push([0xa001, short(1)]);
  if (meta.width) exif.push([0xa002, long(meta.width)]);
  if (meta.height) exif.push([0xa003, long(meta.height)]);
  if (meta.LensModel) exif.push([0xa434, ascii(meta.LensModel)]);
  if (meta.GPS && isFinite(meta.GPS.lat) && isFinite(meta.GPS.lon)) {
    const dms = (v) => { v = Math.abs(v); const d = Math.floor(v); const m = Math.floor((v - d) * 60); const s = ((v - d) * 60 - m) * 60; return [d, m, s]; };
    gps.push([0x0000, { type: 1, data: [2, 3, 0, 0] }]);
    gps.push([0x0001, ascii(meta.GPS.lat >= 0 ? 'N' : 'S')]);
    gps.push([0x0002, rat(dms(meta.GPS.lat))]);
    gps.push([0x0003, ascii(meta.GPS.lon >= 0 ? 'E' : 'W')]);
    gps.push([0x0004, rat(dms(meta.GPS.lon))]);
  }
  ifd0.push([0x8769, long(0)]);
  if (gps.length) ifd0.push([0x8825, long(0)]);
  ifd0.sort((a, b) => a[0] - b[0]); exif.sort((a, b) => a[0] - b[0]); gps.sort((a, b) => a[0] - b[0]);

  // layout: header(8) | IFD0 | IFD0 data | EXIF IFD | data | GPS IFD | data
  const parts = [];
  const sizeOf = (e) => ({ 1: 1, 2: 1, 3: 2, 4: 4, 5: 8 }[e.type]) * (e.type === 5 ? e.data.length : e.data.length);
  const ifdSize = (list) => 2 + list.length * 12 + 4 + list.reduce((s, [, e]) => { const n = sizeOf(e); return s + (n > 4 ? n + (n & 1) : 0); }, 0);
  const off0 = 8, offExif = off0 + ifdSize(ifd0), offGps = offExif + ifdSize(exif);
  const total = offGps + (gps.length ? ifdSize(gps) : 0);
  const buf = new ArrayBuffer(total);
  const dv = new DataView(buf);
  dv.setUint16(0, 0x4d4d); dv.setUint16(2, 42); dv.setUint32(4, 8);
  for (const e of ifd0) { if (e[0] === 0x8769) e[1].data = [offExif]; if (e[0] === 0x8825) e[1].data = [offGps]; }
  const writeIfd = (list, off) => {
    dv.setUint16(off, list.length);
    let dataOff = off + 2 + list.length * 12 + 4;
    list.forEach(([tag, e], i) => {
      const p = off + 2 + i * 12;
      dv.setUint16(p, tag); dv.setUint16(p + 2, e.type);
      const count = e.type === 5 ? e.data.length : e.data.length;
      dv.setUint32(p + 4, count);
      const n = sizeOf(e);
      const target = n > 4 ? dataOff : p + 8;
      if (n > 4) { dv.setUint32(p + 8, dataOff); dataOff += n + (n & 1); }
      e.data.forEach((v, k) => {
        if (e.type === 1 || e.type === 2) dv.setUint8(target + k, v);
        else if (e.type === 3) dv.setUint16(target + k * 2, v);
        else if (e.type === 4) dv.setUint32(target + k * 4, v);
        else if (e.type === 5) { dv.setUint32(target + k * 8, v[0]); dv.setUint32(target + k * 8 + 4, v[1]); }
      });
    });
    dv.setUint32(off + 2 + list.length * 12, 0);
  };
  writeIfd(ifd0, off0); writeIfd(exif, offExif); if (gps.length) writeIfd(gps, offGps);
  const head = new Uint8Array([0xff, 0xe1, 0, 0, 0x45, 0x78, 0x69, 0x66, 0, 0]);
  const len = total + 8;
  head[2] = len >> 8; head[3] = len & 255;
  const out = new Uint8Array(head.length + total);
  out.set(head); out.set(new Uint8Array(buf), head.length);
  return out;
}

function toRational(v) {
  if (v === 0) return [0, 1];
  if (v < 1) { const den = Math.round(1 / v); if (Math.abs(1 / den - v) / v < 0.01) return [1, den]; }
  let den = 1; while (Math.abs(Math.round(v * den) - v * den) > 1e-6 && den < 100000) den *= 10;
  return [Math.round(v * den), den];
}
function fmtDate(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}:${p(d.getMonth() + 1)}:${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
export function exifDate(d) { return d instanceof Date && !isNaN(d) ? fmtDate(d) : ''; }

// Insert APP1 after SOI (and after JFIF APP0 if present)
export function insertApp1(jpegBytes, app1) {
  let p = 2;
  if (jpegBytes[2] === 0xff && jpegBytes[3] === 0xe0) p = 4 + ((jpegBytes[4] << 8) | jpegBytes[5]);
  const out = new Uint8Array(jpegBytes.length + app1.length);
  out.set(jpegBytes.subarray(0, p)); out.set(app1, p); out.set(jpegBytes.subarray(p), p + app1.length);
  return out;
}
