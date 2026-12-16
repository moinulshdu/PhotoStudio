// WebGL2 renderer: owns the GPU copies of the photo and draws every edit live.
import { VS, FS_MAIN, FS_MASK, FS_DOWN, FS_BLUR } from './shaders.js';
import { toHalf } from './half.js';
import { cmapBytes } from './cmaps.js';

export const MAX_MASKS = 8;
export const MASK_RES = 2048;

export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false, alpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This browser does not support WebGL2, which Photo Studio needs. Please update your browser (Safari on iOS 15 or newer, or a current Chrome/Edge/Firefox).');
    this.gl = gl;
    this.floatRT = !!gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('EXT_color_buffer_half_float');
    gl.getExtension('OES_texture_float_linear');
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.rtFormat = this.floatRT ? gl.RGBA16F : gl.RGBA8;
    this.rtType = this.floatRT ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    this.vao = gl.createVertexArray();
    this.progMain = this.program(FS_MAIN);
    this.progMask = this.program(FS_MASK);
    this.progDown = this.program(FS_DOWN);
    this.progBlur = this.program(FS_BLUR);
    this.lut = this.makeTex2D(1024, 1, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, null, gl.LINEAR);
    this.cmap = this.makeTex2D(256, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.LINEAR);
    this.setCmap('viridis');
    this.setLut(null);
    this.dummyArr = this.makeArray(1, 1, 1);
    this.src = null;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; this.onLost?.(); });
  }

  // ---------------------------------------------------------------- helpers
  program(fs) {
    const gl = this.gl;
    const compile = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader error: ' + gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Program link error: ' + gl.getProgramInfoLog(p));
    p.locs = new Map();
    return p;
  }
  loc(p, name) {
    if (!p.locs.has(name)) p.locs.set(name, this.gl.getUniformLocation(p, name));
    return p.locs.get(name);
  }
  setUniforms(p, list) {
    const gl = this.gl;
    for (const [name, type, v] of list) {
      const l = this.loc(p, name); if (l === null) continue;
      switch (type) {
        case '1f': gl.uniform1f(l, v); break;
        case '2f': gl.uniform2f(l, v[0], v[1]); break;
        case '3f': gl.uniform3f(l, v[0], v[1], v[2]); break;
        case '4f': gl.uniform4f(l, v[0], v[1], v[2], v[3]); break;
        case '1i': gl.uniform1i(l, v); break;
        case '1fv': gl.uniform1fv(l, v); break;
        case '3fv': gl.uniform3fv(l, v); break;
        case '4fv': gl.uniform4fv(l, v); break;
        case '1iv': gl.uniform1iv(l, v); break;
      }
    }
  }
  makeTex2D(w, h, internal, format, type, data, filter) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    t.w = w; t.h = h;
    return t;
  }
  makeRT(w, h) { return this.makeTex2D(w, h, this.rtFormat, this.gl.RGBA, this.rtType, null, this.gl.LINEAR); }
  makeArray(w, h, layers) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R8, w, h, layers);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    t.w = w; t.h = h; t.layers = layers;
    return t;
  }
  fbo(tex, layer) {
    const gl = this.gl;
    if (!this._fb) this._fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._fb);
    if (layer !== undefined) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, 0, layer);
    else gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return this._fb;
  }
  drawTri() { const gl = this.gl; gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3); }

  // ---------------------------------------------------------------- source image
  setSource(img) {
    const gl = this.gl;
    this.dispose();
    const { w, h } = img;
    this.W = w; this.H = h; this.cpu = img.data;
    const levels = Math.floor(Math.log2(Math.max(w, h))) + 1;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA16F, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    t.w = w; t.h = h;
    this.src = t;
    this.uploadRegion(0, 0, w, h, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    // blur pyramid for local tools (definition, clarity, local tone)
    const sz = (L) => { const s = Math.min(1, L / Math.max(w, h)); return [Math.max(2, Math.round(w * s)), Math.max(2, Math.round(h * s))]; };
    this.blurs = [[1536, 2.0], [512, 2.5], [160, 2.5]].map(([L, sigma]) => {
      const [bw, bh] = sz(L);
      return { w: bw, h: bh, sigma, tex: this.makeRT(bw, bh), tmp: this.makeRT(bw, bh) };
    });
    this.computeBlurs();
    // mask textures
    const ms = Math.min(1, MASK_RES / Math.max(w, h));
    this.MRw = Math.max(1, Math.round(w * ms)); this.MRh = Math.max(1, Math.round(h * ms));
    this.masks = this.makeArray(this.MRw, this.MRh, MAX_MASKS);
    this.bits = null;
    this.lost = false;
  }
  dispose() {
    const gl = this.gl;
    if (this.src) gl.deleteTexture(this.src);
    if (this.blurs) for (const b of this.blurs) { gl.deleteTexture(b.tex); gl.deleteTexture(b.tmp); }
    if (this.masks) gl.deleteTexture(this.masks);
    if (this.bits) gl.deleteTexture(this.bits);
    this.src = null; this.blurs = null; this.masks = null; this.bits = null;
  }
  // Upload a region of the CPU half-float RGB copy (used at load and after healing)
  uploadRegion(x0, y0, rw, rh, regen = true) {
    const gl = this.gl, W = this.W, cpu = this.cpu;
    gl.bindTexture(gl.TEXTURE_2D, this.src);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const band = Math.max(1, Math.floor(4194304 / Math.max(1, rw)));
    const buf = new Uint16Array(rw * Math.min(band, rh) * 4);
    for (let y = y0; y < y0 + rh; y += band) {
      const n = Math.min(band, y0 + rh - y);
      let o = 0;
      for (let yy = y; yy < y + n; yy++) {
        let i = (yy * W + x0) * 3;
        for (let x = 0; x < rw; x++) { buf[o++] = cpu[i++]; buf[o++] = cpu[i++]; buf[o++] = cpu[i++]; buf[o++] = 0x3c00; }
      }
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y, rw, n, gl.RGBA, gl.HALF_FLOAT, buf.subarray(0, rw * n * 4));
    }
    if (regen) { gl.generateMipmap(gl.TEXTURE_2D); this.computeBlurs(); }
  }
  computeBlurs() {
    const gl = this.gl;
    gl.disable(gl.BLEND);
    for (const b of this.blurs) {
      gl.useProgram(this.progDown);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.src);
      this.setUniforms(this.progDown, [['uSrc', '1i', 0], ['uDst', '2f', [b.w, b.h]], ['uL', '1f', Math.max(0, Math.log2(this.W / b.w) - 0.5)]]);
      this.fbo(b.tmp); gl.viewport(0, 0, b.w, b.h); this.drawTri();
      gl.useProgram(this.progBlur);
      gl.bindTexture(gl.TEXTURE_2D, b.tmp);
      this.setUniforms(this.progBlur, [['uTex', '1i', 0], ['uDst', '2f', [b.w, b.h]], ['uDir', '2f', [1, 0]], ['uSigma', '1f', b.sigma]]);
      this.fbo(b.tex); this.drawTri();
      gl.bindTexture(gl.TEXTURE_2D, b.tex);
      this.setUniforms(this.progBlur, [['uDir', '2f', [0, 1]]]);
      this.fbo(b.tmp); this.drawTri();
      // swap so .tex holds the final result
      const t = b.tex; b.tex = b.tmp; b.tmp = t;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // ---------------------------------------------------------------- LUT / colormap
  setLut(curves) {
    const gl = this.gl;
    const data = new Uint16Array(1024 * 4);
    const fns = curves ? ['r', 'g', 'b', 'master'].map((k) => monotoneCurve(curves[k])) : null;
    for (let i = 0; i < 1024; i++) {
      const x = i / 1023;
      for (let c = 0; c < 4; c++) data[i * 4 + c] = toHalf(fns ? fns[c](x) : x);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.lut);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1024, 1, gl.RGBA, gl.HALF_FLOAT, data);
  }
  setCmap(name) {
    if (this._cmapName === name) return;
    this._cmapName = name;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.cmap);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, cmapBytes(name === 'none' ? 'viridis' : name));
  }

  // ---------------------------------------------------------------- masks
  ensureBits() {
    if (!this.bits) this.bits = this.makeArray(this.MRw, this.MRh, MAX_MASKS * 3);
    return this.bits;
  }
  // layer: 0 = brush add, 1 = brush subtract, 2 = subject
  uploadBits(slot, layer, data, rect) {
    const gl = this.gl;
    this.ensureBits();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.bits);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const W = this.MRw;
    if (!rect) {
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, slot * 3 + layer, this.MRw, this.MRh, 1, gl.RED, gl.UNSIGNED_BYTE, data);
    } else {
      const { x, y, w, h } = rect;
      const sub = new Uint8Array(w * h);
      for (let r = 0; r < h; r++) sub.set(data.subarray((y + r) * W + x, (y + r) * W + x + w), r * w);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, x, y, slot * 3 + layer, w, h, 1, gl.RED, gl.UNSIGNED_BYTE, sub);
    }
  }
  renderMask(slot, maskU, globalU, hasBits) {
    const gl = this.gl;
    gl.useProgram(this.progMask);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.src);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.bits || this.dummyArr);
    this.setUniforms(this.progMask, globalU);
    this.setUniforms(this.progMask, maskU);
    this.setUniforms(this.progMask, [['uSrc', '1i', 0], ['uBits', '1i', 7], ['uSrcSize', '2f', [this.W, this.H]], ['uMR', '2f', [this.MRw, this.MRh]],
      ['uMaskIdx', '1i', slot], ['uHasBits', '1f', hasBits && this.bits ? 1 : 0], ['uMRlod', '1f', Math.max(0, Math.log2(this.W / this.MRw))]]);
    this.fbo(this.masks, slot);
    gl.viewport(0, 0, this.MRw, this.MRh);
    this.drawTri();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
  }

  // ---------------------------------------------------------------- main render
  // view: {w, h (target px), offX, offY, scale (target px per output px), outW, outH, invS, sourceMode, stage, overlay, overlayCol, clip, channel, bg}
  bindMain(U, view) {
    const gl = this.gl, p = this.progMain;
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.src);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.blurs[0].tex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.blurs[1].tex);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.blurs[2].tex);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.masks);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.lut);
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, this.cmap);
    gl.activeTexture(gl.TEXTURE0);
    this.setUniforms(p, U);
    const srcPerPx = (view.invS || 1) / view.scale * (view.srcPerOut || 1);
    const lod = Math.max(0, Math.log2(srcPerPx));
    const step = Math.pow(2, lod);
    this.setUniforms(p, [
      ['uSrc', '1i', 0], ['uBlur0', '1i', 1], ['uBlur1', '1i', 2], ['uBlur2', '1i', 3], ['uMasks', '1i', 4], ['uLut', '1i', 5], ['uCmap', '1i', 6],
      ['uSrcSize', '2f', [this.W, this.H]], ['uCanvas', '2f', [view.w, view.h]], ['uViewOff', '2f', [view.offX, view.offY]],
      ['uViewScale', '1f', view.scale], ['uOutSize', '2f', [view.outW, view.outH]], ['uSourceMode', '1f', view.sourceMode ? 1 : 0],
      ['uLod', '1f', lod], ['uTexel', '2f', [step / this.W, step / this.H]], ['uPixelated', '1f', view.pixelated && srcPerPx < 1 ? 1 : 0], ['uStage', '1i', view.stage || 0], ['uGradView', '1f', view.gradView || 1],
      ['uOverlay', '1i', view.overlay ?? -1], ['uOverlayCol', '4f', view.overlayCol || [1, 0.2, 0.3, 0.55]],
      ['uClip', '1f', view.clip ? 1 : 0], ['uChannel', '1i', view.channel || 0], ['uBg', '3f', view.bg || [0.11, 0.11, 0.12]],
    ]);
  }
  draw(U, view) {
    const gl = this.gl;
    if (!this.src || this.lost) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, view.w, view.h);
    this.bindMain(U, view);
    this.drawTri();
  }
  readScreenPixel(x, y) {
    const gl = this.gl; const px = new Uint8Array(4);
    gl.readPixels(x, this.canvas.height - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return px;
  }
  // Render into an offscreen target and read back (rows top-down).
  // float=true -> Float32Array RGBA (needs EXT_color_buffer_float), else Uint8Array RGBA
  renderToArray(U, view, float) {
    const gl = this.gl;
    const w = view.w, h = view.h;
    const key = (float ? 'f' : 'b') + w + 'x' + h;
    if (!this._rt || this._rt.key !== key) {
      if (this._rt) gl.deleteTexture(this._rt.tex);
      const tex = float && this.floatRT ? this.makeTex2D(w, h, gl.RGBA32F, gl.RGBA, gl.FLOAT, null, gl.NEAREST)
        : this.makeTex2D(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST);
      this._rt = { key, tex };
    }
    this.fbo(this._rt.tex);
    gl.viewport(0, 0, w, h);
    this.bindMain(U, view);
    this.drawTri();
    let out;
    if (float && this.floatRT) { out = new Float32Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, out); }
    else { out = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // flip rows to top-down
    const row = w * 4, tmp = new out.constructor(row);
    for (let y = 0; y < h >> 1; y++) {
      const a = y * row, b = (h - 1 - y) * row;
      tmp.set(out.subarray(a, a + row)); out.copyWithin(a, b, b + row); out.set(tmp, b);
    }
    return out;
  }
}

// Monotone cubic (Fritsch–Carlson) through curve points [[x,y],...]
export function monotoneCurve(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0]);
  const n = p.length;
  if (n < 2) return (x) => x;
  const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
  const d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / Math.max(1e-6, xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0; while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h;
    const t2 = t * t, t3 = t2 * t;
    const y = (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
    return Math.min(1, Math.max(0, y));
  };
}
