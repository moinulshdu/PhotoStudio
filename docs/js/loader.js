// Opens any supported file and returns normalized half-float RGB plus metadata.
import { readExifFromJpeg, readTiffTags, exifDate } from './exif.js';

const RAW_EXT = ['arw', 'srf', 'sr2', 'dng', 'nef', 'nrw', 'cr2', 'cr3', 'crw', 'raf', 'orf', 'rw2', 'pef', 'srw', 'x3f', '3fr', 'iiq', 'rwl', 'raw', 'erf', 'kdc', 'mos', 'mrw'];
let worker = null, nextId = 1;
const pending = new Map();
function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./decode-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const p = pending.get(e.data.id); if (!p) return;
      pending.delete(e.data.id);
      e.data.error ? p.reject(new Error(e.data.error)) : p.resolve(e.data.out);
    };
    worker.onerror = (e) => { for (const p of pending.values()) p.reject(new Error(e.message || 'Decoder crashed')); pending.clear(); worker = null; };
  }
  return worker;
}
function call(msg, transfer) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, ...msg }, transfer || []);
  });
}

export function fileKind(file, head) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (RAW_EXT.includes(ext)) return 'raw';
  if (ext === 'fits' || ext === 'fit' || ext === 'fts') return 'fits';
  if (head[0] === 0x53 && head[1] === 0x49 && head[2] === 0x4d && head[3] === 0x50 && head[4] === 0x4c && head[5] === 0x45) return 'fits';
  if (ext === 'tif' || ext === 'tiff') return 'tiff';
  if (head[0] === 0xff && head[1] === 0xd8) return 'jpeg';
  if (ext === 'heic' || ext === 'heif' || ext === 'hif' || isHeif(head)) return 'heic';
  if (head[0] === 0x89 && head[1] === 0x50) return 'png';
  if ((head[0] === 0x49 && head[1] === 0x49) || (head[0] === 0x4d && head[1] === 0x4d)) return 'tiff';
  return 'image';
}

// ISO media file whose brand is HEIC/HEIF (iPhone photos)
function isHeif(h) {
  if (h.length < 12 || String.fromCharCode(h[4], h[5], h[6], h[7]) !== 'ftyp') return false;
  const brand = String.fromCharCode(h[8], h[9], h[10], h[11]);
  return ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand);
}

export async function openFile(file, opts, progress = () => {}) {
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf, 0, Math.min(16, buf.byteLength));
  const kind = fileKind(file, head);
  let res;
  progress('Decoding ' + file.name + '…');
  if (kind === 'raw') res = await openRaw(buf, opts, progress);
  else if (kind === 'fits') res = await call({ cmd: 'fits', buf, opts }, [buf]);
  else if (kind === 'tiff') {
    const exif = (() => { try { return readTiffTags(new DataView(buf)); } catch { return {}; } })();
    const copy = buf.slice(0);
    try { res = await call({ cmd: 'tiff', buf, opts }, [buf]); res.meta = exif; }
    catch (e) {
      // Camera TIFF-based RAW files with a .tif name, or unsupported variants: try LibRaw
      if (/sensor data|compression/i.test(e.message)) res = await openRaw(copy, opts, progress);
      else throw e;
    }
  } else if (kind === 'heic') {
    // Safari decodes HEIC natively (fast); other browsers use the bundled decoder.
    try { res = await openBitmap(file, buf, opts); }
    catch (e) {
      progress('Decoding HEIC photo…');
      const meta = readExifAnywhere(buf);
      res = await call({ cmd: 'heic', buf, opts }, [buf]);
      res.meta = meta;
    }
  } else res = await openBitmap(file, buf, opts);
  res.kind = kind;
  res.name = file.name;
  res.fileSize = file.size;
  res.lastModified = file.lastModified;
  // Encoding of the stored values: sRGB-encoded (normal photos) or linear (RAW, stacked astro data)
  if (kind === 'raw') res.encoding = 'linear';
  else if (kind === 'jpeg' || kind === 'png' || kind === 'image' || kind === 'heic') res.encoding = 'srgb';
  else if (kind === 'fits') res.encoding = 'linear';
  else res.encoding = guessEncoding(res);
  return res;
}

// 16/32-bit TIFF: stacked astro data is linear and dark; finished photos are sRGB.
function guessEncoding(res) {
  if (res.info && res.info.sampleFormat === 'float') return 'linear';
  if (res.info && res.info.bits <= 8) return 'srgb';
  const p = res.proxy.data; const vals = [];
  for (let i = 0; i < p.length; i += 3 * 7) vals.push(0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2]);
  vals.sort((a, b) => a - b);
  const med = vals[vals.length >> 1] || 0;
  return med < 0.08 ? 'linear' : 'srgb';
}

async function openRaw(buf, opts, progress) {
  if (!self.crossOriginIsolated) throw new Error('RAW support is still starting up. Please reload the page once (pull down to refresh on a phone) and open the file again.');
  const { default: LibRaw } = await import('../vendor/libraw/index.js');
  const raw = new LibRaw();
  try {
    progress('Reading RAW file…');
    await raw.open(new Uint8Array(buf), {
      outputBps: 16, gamm: [1, 1, 0, 0, 0, 0], noAutoBright: true, useCameraWb: true, useCameraMatrix: 1,
      outputColor: 1, userQual: 3, highlight: 0,
    });
    let meta = {};
    try { meta = await raw.metadata(true); } catch (e) { meta = await raw.metadata(false).catch(() => ({})); }
    progress('Developing RAW (this takes a few seconds)…');
    const img = await raw.imageData();
    const pixels = img.data instanceof Uint16Array ? img.data : new Uint16Array(img.data.buffer, img.data.byteOffset, img.data.byteLength >> 1);
    progress('Preparing image…');
    const res = await call({ cmd: 'pixels', w: img.width, h: img.height, channels: img.colors || 3, stride: img.colors || 3, bits: 16, pixels, opts }, [pixels.buffer]);
    res.info = { ...(res.info || {}), format: 'RAW', camera: `${meta.camera_make || ''} ${meta.camera_model || ''}`.trim(), width: img.width, height: img.height, bits: 16 };
    res.meta = {
      Make: meta.camera_make, Model: meta.camera_model, ISO: meta.iso_speed, ExposureTime: meta.shutter,
      FNumber: meta.aperture, FocalLength: meta.focal_len, DateTimeOriginal: exifDate(meta.timestamp),
      LensModel: meta.lens?.Lens || meta.lens?.lens || meta.lens?.makernotes?.Lens || '',
      GPS: meta.gps_data && (meta.gps_data.latitude?.[0] || meta.gps_data.longitude?.[0]) ? gpsFromLibraw(meta.gps_data) : undefined,
    };
    return res;
  } finally { raw.dispose(); }
}
function gpsFromLibraw(g) {
  const dms = (a) => a[0] + a[1] / 60 + a[2] / 3600;
  let lat = dms(g.latitude), lon = dms(g.longitude);
  if (String.fromCharCode(g.latref) === 'S') lat = -lat;
  if (String.fromCharCode(g.longref) === 'W') lon = -lon;
  return { lat, lon };
}

// JPEG / PNG / HEIC (Safari): decode natively, read pixels back through WebGL
// (avoids the iPhone 2D-canvas size limit of 16.7 megapixels).
async function openBitmap(file, buf, opts) {
  const meta = new Uint8Array(buf)[0] === 0xff ? readExifFromJpeg(buf) : readExifAnywhere(buf);
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image', premultiplyAlpha: 'none', colorSpaceConversion: 'default' }); }
  catch (e) { throw new Error('This file type cannot be opened in this browser.'); }
  const w = bmp.width, h = bmp.height;
  const c = document.createElement('canvas'); c.width = 1; c.height = 1;
  const gl = c.getContext('webgl2', { premultipliedAlpha: false });
  if (!gl) throw new Error('WebGL2 is not available.');
  const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  let pixels;
  if (w <= max && h <= max) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    pixels = new Uint8Array(w * h * 4);
    const band = 1024;
    for (let y = 0; y < h; y += band) {
      const n = Math.min(band, h - y);
      gl.readPixels(0, y, w, n, gl.RGBA, gl.UNSIGNED_BYTE, pixels.subarray(y * w * 4, (y + n) * w * 4));
    }
    gl.deleteFramebuffer(fb); gl.deleteTexture(tex);
  } else {
    const { decode } = await import('../vendor/jpeg/jpeg.mjs');
    const d = decode(new Uint8Array(buf), { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 2048, maxResolutionInMP: 400 });
    pixels = d.data;
  }
  bmp.close?.();
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  const res = await call({ cmd: 'pixels', w, h, channels: 3, stride: 4, bits: 8, pixels, opts }, [pixels.buffer]);
  res.info = { ...(res.info || {}), format: file.type || 'image', width: w, height: h, bits: 8 };
  res.meta = meta;
  return res;
}

// Camera details inside HEIC (and other containers): find the "Exif\0\0" block.
function readExifAnywhere(buf) {
  const b = new Uint8Array(buf);
  const n = Math.min(b.length - 10, 4 * 1024 * 1024);
  for (let i = 0; i < n; i++) {
    if (b[i] === 0x45 && b[i + 1] === 0x78 && b[i + 2] === 0x69 && b[i + 3] === 0x66 && b[i + 4] === 0 && b[i + 5] === 0) {
      const t = i + 6;
      if ((b[t] === 0x4d && b[t + 1] === 0x4d) || (b[t] === 0x49 && b[t + 1] === 0x49)) {
        try { return readTiffTags(new DataView(buf, t, Math.min(b.length - t, 1 << 20))); } catch { return {}; }
      }
    }
  }
  return {};
}
