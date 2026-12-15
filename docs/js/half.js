// Half-float (16-bit) helpers. Photo Studio keeps images as half floats:
// enough precision for 16/32-bit astro data, half the memory of 32-bit floats.
const baseTable = new Uint16Array(512);
const shiftTable = new Uint8Array(512);
for (let i = 0; i < 256; i++) {
  const e = i - 127;
  if (e < -24) {
    baseTable[i] = 0; baseTable[i | 256] = 0x8000; shiftTable[i] = 24; shiftTable[i | 256] = 24;
  } else if (e < -14) {
    baseTable[i] = 0x0400 >> (-e - 14); baseTable[i | 256] = (0x0400 >> (-e - 14)) | 0x8000;
    shiftTable[i] = -e - 1; shiftTable[i | 256] = -e - 1;
  } else if (e <= 15) {
    baseTable[i] = (e + 15) << 10; baseTable[i | 256] = ((e + 15) << 10) | 0x8000;
    shiftTable[i] = 13; shiftTable[i | 256] = 13;
  } else if (e < 128) {
    baseTable[i] = 0x7C00; baseTable[i | 256] = 0xFC00; shiftTable[i] = 24; shiftTable[i | 256] = 24;
  } else {
    baseTable[i] = 0x7C00; baseTable[i | 256] = 0xFC00; shiftTable[i] = 13; shiftTable[i | 256] = 13;
  }
}
const _f = new Float32Array(1);
const _u = new Uint32Array(_f.buffer);

export function toHalf(v) {
  _f[0] = v;
  const b = _u[0];
  const e = (b >>> 23) & 0x1ff;
  return baseTable[e] + ((b & 0x7fffff) >>> shiftTable[e]);
}

let _table = null;
export function halfTable() {
  if (_table) return _table;
  _table = new Float32Array(65536);
  for (let h = 0; h < 65536; h++) {
    const s = (h & 0x8000) ? -1 : 1;
    const e = (h >> 10) & 0x1f;
    const m = h & 0x3ff;
    let v;
    if (e === 0) v = m * Math.pow(2, -24);
    else if (e === 31) v = m ? NaN : Infinity;
    else v = (1 + m / 1024) * Math.pow(2, e - 15);
    _table[h] = s * v;
  }
  return _table;
}

export function fromHalf(h) { return halfTable()[h]; }
