// GLSL for Photo Studio's editing pipeline. Every edit is computed live on the GPU
// from the untouched original, so nothing is ever baked in except Heal spots.

export const VS = `#version 300 es
void main(){
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
`;

// Uniforms + functions shared by the main pass and the mask pass.
const COMMON = `
uniform sampler2D uSrc;
uniform vec2 uSrcSize;
uniform float uSrcSRGB;
uniform float uIsRaw;
uniform float uRawEV;
uniform float uVigCorr;
uniform float uGradOn;
uniform float uGrad[30];
uniform vec3 uGradPed;
uniform float uGradStr;
uniform vec3 uNeutral;
uniform int uStMode;
uniform vec4 uSt;
uniform float uStPreserve;
uniform vec4 uLv[4];
uniform vec4 uLvHi;
uniform float uLvOn;
uniform vec4 uP0, uP1, uP2, uP3;

float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 srgbToLin(vec3 c){ c = max(c, 0.0); return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 linToSrgb(vec3 c){ c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 srcLin(vec3 c){ return uSrcSRGB > 0.5 ? srgbToLin(c) : c; }

float gradModel(int ch, vec2 suv){
  float x = suv.x * 2.0 - 1.0, y = suv.y * 2.0 - 1.0; int o = ch * 10;
  return uGrad[o] + uGrad[o+1]*x + uGrad[o+2]*y + uGrad[o+3]*x*x + uGrad[o+4]*x*y + uGrad[o+5]*y*y
       + uGrad[o+6]*x*x*x + uGrad[o+7]*x*x*y + uGrad[o+8]*x*y*y + uGrad[o+9]*y*y*y;
}

vec3 linA(vec3 c, vec2 suv){
  if (uVigCorr != 0.0) {
    float asp = uSrcSize.x / uSrcSize.y;
    vec2 d = (suv - 0.5) * vec2(asp, 1.0);
    float r2 = dot(d, d) / (0.25 * (asp * asp + 1.0));
    c *= 1.0 + uVigCorr * r2 * (1.0 + 0.5 * r2);
  }
  if (uGradOn > 0.5) {
    vec3 m = vec3(gradModel(0, suv), gradModel(1, suv), gradModel(2, suv));
    c -= (m - uGradPed) * uGradStr;
  }
  c -= uNeutral;
  return c;
}

vec3 wbMul(float temp, float tint){
  vec3 m = vec3(exp2(temp * 0.55), exp2(-tint * 0.35), exp2(-temp * 0.55));
  return m / lum(m);
}

vec3 rawBase(vec3 e){
  // gentle film-like contrast and a soft highlight shoulder, like a camera JPEG
  vec3 x = clamp(e, 0.0, 1.0);
  vec3 lo = 0.5 * pow(2.0 * x, vec3(1.12));
  vec3 hi = 1.0 - 0.5 * pow(max(2.0 - 2.0 * x, 0.0), vec3(1.12));
  vec3 s = mix(lo, hi, step(0.5, x));
  s += max(e - 1.0, 0.0);
  vec3 sh = 0.86 + 0.14 * (1.0 - exp(-(s - 0.86) / 0.14));
  return mix(s, sh, step(0.86, s));
}

vec3 toPerc(vec3 c, vec4 P0, vec4 P1){
  c *= wbMul(P1.z, P1.w) * exp2(P0.x + uRawEV);
  vec3 e = linToSrgb(c);
  if (uIsRaw > 0.5) e = rawBase(e);
  return e;
}

float ghsT(float x, float D, float b){
  if (abs(b + 1.0) < 1e-3) return log(1.0 + D * x);
  if (abs(b) < 1e-3) return 1.0 - exp(-D * x);
  if (b > 0.0) return 1.0 - pow(1.0 + b * D * x, -1.0 / b);
  return (1.0 - pow(max(1.0 - b * D * x, 1e-9), (b + 1.0) / b)) / (D * (b + 1.0));
}
float ghsQ(float x, float D, float b, float SP){ return x >= SP ? ghsT(x - SP, D, b) : -ghsT(SP - x, D, b); }

float stretch1(float x){
  if (uStMode == 1) {
    float bk = uSt.y; x = max(x - bk, 0.0) / max(1.0 - bk, 1e-4);
    float b = uSt.x; return b < 1e-3 ? x : asinh(b * x) / asinh(b);
  }
  float D = uSt.x, b = uSt.y, SP = uSt.z, bk = uSt.w;
  x = max(x - bk, 0.0) / max(1.0 - bk, 1e-4);
  if (D < 1e-4) return x;
  float q0 = ghsQ(0.0, D, b, SP), q1 = ghsQ(1.0, D, b, SP);
  return (ghsQ(x, D, b, SP) - q0) / max(q1 - q0, 1e-6);
}
vec3 applyStretch(vec3 e){
  if (uStMode == 0) return e;
  if (uStPreserve > 0.5) {
    float m = max(max(e.r, e.g), e.b);
    if (m <= 1e-7) return vec3(0.0);
    return max(e, 0.0) * (stretch1(m) / m);
  }
  return vec3(stretch1(e.r), stretch1(e.g), stretch1(e.b));
}
float lv(float x, vec4 L, float hi){
  x = (x - L.x) / max(L.y - L.x, 1e-6);
  x = x > 0.0 ? pow(x, L.z) : x;
  return L.w + x * (hi - L.w);
}
vec3 applyLevels(vec3 e){
  if (uLvOn < 0.5) return e;
  e = vec3(lv(e.r, uLv[0], uLvHi.x), lv(e.g, uLv[0], uLvHi.x), lv(e.b, uLv[0], uLvHi.x));
  return vec3(lv(e.r, uLv[1], uLvHi.y), lv(e.g, uLv[2], uLvHi.z), lv(e.b, uLv[3], uLvHi.w));
}
vec3 preTone(vec3 c, vec2 suv, vec4 P0, vec4 P1){
  return applyLevels(applyStretch(toPerc(linA(c, suv), P0, P1)));
}
`;

export const FS_MAIN = HEAD + COMMON + `
uniform vec2 uCanvas;
uniform vec2 uViewOff;
uniform float uViewScale;
uniform vec2 uOutSize;
uniform float uSourceMode;
uniform vec4 uCrop;
uniform vec2 uFrame;
uniform vec2 uFlip;
uniform vec3 uRotS;
uniform vec2 uPersp;
uniform float uRot90;
uniform float uDist;
uniform vec2 uCA;
uniform float uLod;
uniform vec2 uTexel;
uniform float uPixelated;
// Display sampling. Zoomed out: 4×4 supersampling from a finer mip level, which keeps fine detail
// (noise, lattice, small particles) as sharp as a high-quality downscale instead of a soft mip blend.
// Zoomed in with "sharp pixels": nearest-pixel display, like ImageJ.
vec4 srcFetch(vec2 uv, float L) {
  if (uPixelated > 0.5 && L < 0.01) { vec2 sz = vec2(textureSize(uSrc, 0)); return texelFetch(uSrc, ivec2(clamp(floor(uv * sz), vec2(0.0), sz - 1.0)), 0); }
  if (L < 0.5) return textureLod(uSrc, uv, L);
  float lf = max(0.0, L - 2.0);
  vec2 d = uTexel / 4.0;
  vec4 a = vec4(0.0);
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) a += textureLod(uSrc, uv + (vec2(float(i), float(j)) - 1.5) * d, lf);
  return a / 16.0;
}
uniform sampler2D uBlur0;
uniform sampler2D uBlur1;
uniform sampler2D uBlur2;
uniform sampler2DArray uMasks;
uniform int uMaskCount;
uniform vec4 uMaskAdj[32];
uniform float uMaskStar[8];
uniform int uOverlay;
uniform vec4 uOverlayCol;
uniform float uBrightness, uBlackPoint, uColorNoise, uHot, uStar, uScnr, uDefringe, uAirlight;
uniform vec2 uGrain;
uniform vec2 uVig;
uniform vec3 uHsl[8];
uniform float uHslOn;
uniform vec4 uGrSh, uGrMid, uGrHi;
uniform vec2 uGrBal;
uniform float uGrOn;
uniform sampler2D uLut;
uniform float uLutOn;
uniform int uFilter;
uniform float uFilterStr;
uniform sampler2D uCmap;
uniform float uCmapOn;
uniform int uChannel;
uniform float uClip;
uniform vec3 uBg;
uniform float uNeed;
uniform vec4 uFlags;
uniform int uStage;
uniform float uGradView;
out vec4 outColor;

vec2 outToSrc(vec2 ouv){
  vec2 f = uCrop.xy + ouv * uCrop.zw;
  vec2 P = (f - 0.5) * uFrame;
  P *= uFlip;
  P = vec2(uRotS.x * P.x + uRotS.y * P.y, -uRotS.y * P.x + uRotS.x * P.y) * uRotS.z;
  vec2 Q = P / (0.5 * uFrame);
  float den = 1.0 + uPersp.x * Q.y + uPersp.y * Q.x;
  Q = Q / max(den, 0.05);
  P = Q * 0.5 * uFrame;
  vec2 S; int k = int(uRot90 + 0.5);
  if (k == 0) S = P; else if (k == 1) S = vec2(P.y, -P.x); else if (k == 2) S = -P; else S = vec2(-P.y, P.x);
  vec2 suv = S / uSrcSize + 0.5;
  if (uDist != 0.0) {
    float hd = 0.5 * length(uSrcSize);
    vec2 n = (suv - 0.5) * uSrcSize / hd;
    float r2 = dot(n, n);
    float comp = 1.0 / (1.0 + max(uDist, 0.0));
    suv = 0.5 + n * (1.0 + uDist * r2) * comp * hd / uSrcSize;
  }
  return suv;
}

vec3 rgb2hsv(vec3 c){
  vec4 K = vec4(0.0, -1.0/3.0, 2.0/3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
vec3 hsv2rgb(vec3 c){
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0/3.0, 1.0/3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
float sC(float x, float k){ x = clamp(x, 0.0, 1.0); return x < 0.5 ? 0.5 * pow(2.0 * x, k) : 1.0 - 0.5 * pow(2.0 - 2.0 * x, k); }
vec3 sCurve3(vec3 c, float amt){ float k = exp2(amt); return vec3(sC(c.r, k), sC(c.g, k), sC(c.b, k)); }
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }

void main(){
  vec2 fc = vec2(gl_FragCoord.x, uCanvas.y - gl_FragCoord.y);
  vec2 op = (fc - uViewOff) / uViewScale;
  if (op.x < 0.0 || op.y < 0.0 || op.x > uOutSize.x || op.y > uOutSize.y) { outColor = vec4(uBg, 1.0); return; }
  vec2 ouv = op / uOutSize;
  vec2 suv = uSourceMode > 0.5 ? ouv : outToSrc(ouv);
  if (suv.x < 0.0 || suv.y < 0.0 || suv.x > 1.0 || suv.y > 1.0) { outColor = vec4(uBg * 0.5, 1.0); return; }
  if (uStage == 6) { vec3 gm = vec3(gradModel(0, suv), gradModel(1, suv), gradModel(2, suv)); outColor = vec4(linToSrgb(max(gm, 0.0) * uGradView), 1.0); return; }

  vec2 tx = uTexel; float L0 = uLod;
  vec3 n[25];
  vec3 c = srcLin(srcFetch(suv, L0).rgb);
  if (uCA.x != 1.0 || uCA.y != 1.0) {
    c.r = srcLin(srcFetch(0.5 + (suv - 0.5) * uCA.x, L0).rgb).r;
    c.b = srcLin(srcFetch(0.5 + (suv - 0.5) * uCA.y, L0).rgb).b;
  }
  bool need = uNeed > 0.5;
  vec3 g5 = c;
  float starness = 0.0;
  if (need) {
    for (int j = 0; j < 5; j++) for (int i = 0; i < 5; i++)
      n[j * 5 + i] = srcLin(textureLod(uSrc, suv + vec2(float(i - 2), float(j - 2)) * tx, L0).rgb);
    n[12] = c;
    if (uHot > 0.0) {
      vec3 mx = vec3(0.0), mean = vec3(0.0);
      int nb[8] = int[8](6, 7, 8, 11, 13, 16, 17, 18);
      for (int k = 0; k < 8; k++) { mx = max(mx, n[nb[k]]); mean += n[nb[k]]; }
      mean /= 8.0;
      float thr = mix(2.6, 1.15, uHot);
      vec3 hot = step(mx * thr + 0.002, c);
      c = mix(c, mean, hot); n[12] = c;
    }
    float yc = lum(c), ymin = 1e9;
    for (int k = 0; k < 25; k++) ymin = min(ymin, lum(n[k]));
    float rel = (yc - ymin) / (ymin + 0.01);
    starness = smoothstep(0.6, 2.0, rel) * smoothstep(0.003, 0.02, yc - ymin);
    if (uStar > 0.0) {
      vec3 mn3 = c, mn5;
      int nb[8] = int[8](6, 7, 8, 11, 13, 16, 17, 18);
      for (int k = 0; k < 8; k++) mn3 = min(mn3, n[nb[k]]);
      mn5 = mn3;
      for (int k = 0; k < 25; k++) mn5 = min(mn5, n[k]);
      vec3 er = mix(mn3, mn5, clamp(uStar * 2.0 - 1.0, 0.0, 1.0));
      c = mix(c, er, starness * min(uStar * 2.0, 1.0));
    }
  }

  // local adjustments (masks) add to the global values per pixel
  vec4 P0 = uP0, P1 = uP1, P2 = uP2, P3 = uP3;
  float ovw = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= uMaskCount) break;
    float w = texture(uMasks, vec3(suv, float(i))).r;
    float sm = uMaskStar[i];
    if (sm > 0.5) w *= (sm < 1.5 ? starness : 1.0 - starness);
    P0 += w * uMaskAdj[i * 4]; P1 += w * uMaskAdj[i * 4 + 1]; P2 += w * uMaskAdj[i * 4 + 2]; P3 += w * uMaskAdj[i * 4 + 3];
    if (i == uOverlay) ovw = w;
  }

  float edge = 0.0;
  if (need) {
    vec3 acc = vec3(0.0), bacc = vec3(0.0); float ws = 0.0, bws = 0.0;
    float ycs = sqrt(max(lum(c), 0.0));
    float nr = clamp(P3.y, 0.0, 1.0);
    float sr = 0.004 + 0.07 * nr;
    float ymx = 0.0, ymn = 1e9;
    for (int j = 0; j < 5; j++) for (int i = 0; i < 5; i++) {
      int k = j * 5 + i;
      float d2 = float((i - 2) * (i - 2) + (j - 2) * (j - 2));
      float wg = exp(-d2 / 2.0);
      acc += n[k] * wg; ws += wg;
      float yk = sqrt(max(lum(n[k]), 0.0));
      if (d2 <= 2.0) { ymx = max(ymx, yk); ymn = min(ymn, yk); }
      float wr = exp(-(yk - ycs) * (yk - ycs) / (2.0 * sr * sr));
      float wb = exp(-d2 / 4.5) * wr; bacc += n[k] * wb; bws += wb;
    }
    g5 = acc / ws;
    edge = smoothstep(0.04, 0.16, ymx - ymn);
    if (nr > 0.0) c = mix(c, bacc / bws, nr);
  }
  if (uColorNoise > 0.0) {
    vec3 cl = srcLin(textureLod(uSrc, suv, L0 + 1.5).rgb);
    if (uColorNoise > 0.5) cl = mix(cl, srcLin(textureLod(uSrc, suv, L0 + 2.5).rgb), uColorNoise * 2.0 - 1.0);
    float yl = lum(cl);
    vec3 cc = yl > 1e-6 ? cl * (lum(c) / yl) : c;
    c = mix(c, cc, min(uColorNoise * 1.5, 1.0));
  }

  if (uStage == 4) { outColor = vec4(c, 1.0); return; }
  vec3 la = linA(c, suv);
  if (uStage == 5) { outColor = vec4(la, 1.0); return; }
  vec3 e = toPerc(la, P0, P1);
  if (uStage == 1) { outColor = vec4(e, 1.0); return; }
  e = applyStretch(e);
  if (uStage == 2) { outColor = vec4(e, 1.0); return; }
  e = applyLevels(e);
  if (uStage == 3) { outColor = vec4(e, 1.0); return; }

  float Y0 = lum(e);
  if (uScnr > 0.0) e.g = mix(e.g, min(e.g, 0.5 * (e.r + e.b)), uScnr);

  vec3 b2 = vec3(Y0);
  if (uFlags.w > 0.5) b2 = preTone(srcLin(texture(uBlur2, suv).rgb), suv, P0, P1);
  if (P2.z != 0.0 && uFlags.w > 0.5) {
    float dark = clamp(min(min(b2.r, b2.g), b2.b), 0.0, 1.0);
    float A = uAirlight;
    if (P2.z > 0.0) {
      float t = max(1.0 - 0.9 * P2.z * dark / A, 0.2);
      e = (e - A) / t + A;
      float yy = lum(e); e = yy + (e - yy) * (1.0 + 0.25 * P2.z);
    } else {
      e = mix(e, vec3(A), min(-P2.z * 0.5, 0.85));
    }
  }

  float Y = lum(e), Yn = Y;
  float Lm = mix(Y, lum(b2), uFlags.w > 0.5 ? 0.65 : 0.0);
  if (P0.w != 0.0) { float w = 1.0 - smoothstep(0.0, 0.6, Lm); Yn *= exp2(P0.w * 1.5 * w * w); }
  if (P0.z != 0.0) { float w = smoothstep(0.3, 1.0, Lm); Yn *= exp2(P0.z * 1.2 * w * w); }
  if (P1.x != 0.0) Yn *= 1.0 + P1.x * 0.35 * smoothstep(0.45, 1.0, Yn);
  if (P1.y != 0.0) Yn += P1.y * 0.1 * (1.0 - smoothstep(0.0, 0.4, Yn));
  if (uBlackPoint != 0.0) { float bp = uBlackPoint * 0.1; Yn = (Yn - bp) / (1.0 - bp); }
  if (uBrightness != 0.0) {
    float g = exp2(-uBrightness * 0.9);
    Yn = Yn <= 0.0 ? Yn : (Yn < 1.0 ? pow(Yn, g) : 1.0 + (Yn - 1.0) * g);
  }
  if (P0.y != 0.0) { float y = clamp(Yn, 0.0, 1.0); Yn += sC(y, exp2(P0.y * 1.1)) - y; }
  float mid = clamp(4.0 * Y0 * (1.0 - Y0), 0.0, 1.0);
  if (uFlags.x > 0.5) { vec3 b1 = preTone(srcLin(texture(uBlur1, suv).rgb), suv, P0, P1); Yn += P2.y * 0.9 * (Y0 - lum(b1)) * mid; }
  if (uFlags.y > 0.5) { vec3 b0 = preTone(srcLin(texture(uBlur0, suv).rgb), suv, P0, P1); Yn += P3.w * 0.8 * (Y0 - lum(b0)) * mid; }
  if (uFlags.z > 0.5) {
    float t1 = lum(preTone(srcLin(textureLod(uSrc, suv, L0 + 1.0).rgb), suv, P0, P1));
    float t2 = lum(preTone(srcLin(textureLod(uSrc, suv, L0 + 2.5).rgb), suv, P0, P1));
    Yn += P2.w * 1.3 * (t1 - t2) * mid;
  }
  if (need && P3.x != 0.0) {
    float hd = Y0 - lum(preTone(g5, suv, P0, P1));
    hd *= smoothstep(0.001, 0.005, abs(hd));
    Yn += P3.x * 1.8 * hd;
  }
  e = Y > 1e-4 ? e * (Yn / Y) : e + (Yn - Y);

  // color
  float Yc = lum(e);
  vec3 dc = e - Yc;
  if (P3.z != 0.0 || P2.x != 0.0) {
    vec3 hsv = rgb2hsv(clamp(e, 0.0, 1.0));
    float skin = 1.0 - 0.5 * smoothstep(0.0, 0.05, hsv.x) * (1.0 - smoothstep(0.08, 0.14, hsv.x));
    float v = P3.z > 0.0 ? P3.z * (1.0 - hsv.y) * skin : P3.z;
    dc *= max(0.0, (1.0 + v) * (1.0 + P2.x));
    e = Yc + dc;
  }
  if (uHslOn > 0.5) {
    vec3 hsv = rgb2hsv(clamp(e, 0.0, 1.0));
    float h = hsv.x * 360.0;
    float C[9] = float[9](0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 270.0, 300.0, 360.0);
    vec3 adj = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      if (h >= C[i] && h <= C[i + 1]) {
        float t = (h - C[i]) / (C[i + 1] - C[i]);
        t = t * t * (3.0 - 2.0 * t);
        adj = mix(uHsl[i], uHsl[(i + 1) % 8], t);
      }
    }
    float sw = smoothstep(0.02, 0.2, hsv.y);
    hsv.x = fract(hsv.x + adj.x * (30.0 / 360.0) * sw + 1.0);
    hsv.y = clamp(hsv.y * (1.0 + adj.y), 0.0, 1.0);
    vec3 nc = hsv2rgb(hsv);
    nc *= 1.0 + adj.z * 0.6 * hsv.y;
    e = mix(e, nc + max(e - 1.0, 0.0), 1.0);
  }
  if (uGrOn > 0.5) {
    float y = clamp(lum(e), 0.0, 1.0);
    float pivot = 0.5 + uGrBal.y * 0.25, bw = 0.12 + 0.35 * uGrBal.x;
    float wsh = 1.0 - smoothstep(pivot - bw, pivot, y);
    float whi = smoothstep(pivot, pivot + bw, y);
    float wmid = clamp(1.0 - wsh - whi, 0.0, 1.0) + 0.0;
    wmid = max(wmid, (1.0 - abs(y - pivot) / (bw + 0.25)) * 0.6);
    e += uGrSh.rgb * wsh + uGrMid.rgb * wmid + uGrHi.rgb * whi;
    e *= 1.0 + 0.5 * (uGrSh.a * wsh + uGrMid.a * wmid + uGrHi.a * whi);
  }
  if (uDefringe > 0.0 && need) {
    vec3 hsv = rgb2hsv(clamp(e, 0.0, 1.0));
    float h = hsv.x * 360.0;
    float purple = smoothstep(250.0, 275.0, h) * (1.0 - smoothstep(320.0, 345.0, h));
    float green = smoothstep(75.0, 95.0, h) * (1.0 - smoothstep(150.0, 170.0, h));
    float w = uDefringe * edge * max(purple, green) * smoothstep(0.1, 0.3, hsv.y);
    e = mix(e, vec3(lum(e)), clamp(w, 0.0, 1.0));
  }
  if (uLutOn > 0.5) {
    vec3 x = clamp(e, 0.0, 1.0), over = e - x;
    float s = 1023.0 / 1024.0, o = 0.5 / 1024.0;
    vec3 m = vec3(texture(uLut, vec2(x.r * s + o, 0.5)).a, texture(uLut, vec2(x.g * s + o, 0.5)).a, texture(uLut, vec2(x.b * s + o, 0.5)).a);
    m = clamp(m, 0.0, 1.0);
    e = vec3(texture(uLut, vec2(m.r * s + o, 0.5)).r, texture(uLut, vec2(m.g * s + o, 0.5)).g, texture(uLut, vec2(m.b * s + o, 0.5)).b) + over;
  }
  if (uFilter > 0) {
    float y = lum(e); vec3 f = e;
    if (uFilter <= 3) {
      f = y + (e - y) * 1.35; f = sCurve3(f, 0.22);
      if (uFilter == 2) f *= vec3(1.07, 1.0, 0.9);
      if (uFilter == 3) f *= vec3(0.92, 1.0, 1.08);
    } else if (uFilter <= 6) {
      f = y + (e - y) * 0.75; f = sCurve3(f * 0.97, 0.5);
      if (uFilter == 5) f *= vec3(1.07, 1.0, 0.9);
      if (uFilter == 6) f *= vec3(0.92, 1.0, 1.08);
    } else if (uFilter == 7) {
      f = vec3(y);
    } else if (uFilter == 8) {
      float t = sC(y, 1.15) * 0.9 + 0.06; f = vec3(t) * vec3(0.98, 1.0, 1.03);
    } else {
      float t = sC(y, 1.9); t = smoothstep(0.05, 0.95, t); f = vec3(t);
    }
    e = mix(e, f, uFilterStr);
  }
  if (uVig.x != 0.0) {
    vec2 d = (ouv - 0.5) * 2.0;
    float r = length(d) * 0.7071;
    float f = smoothstep(uVig.y * 0.9, 1.05, r);
    e = uVig.x < 0.0 ? e * (1.0 + uVig.x * f) : mix(e, vec3(1.0), uVig.x * f * 0.8);
  }
  if (uGrain.x > 0.0) {
    vec2 gp = floor(suv * uSrcSize / max(uGrain.y, 1.0));
    float nz = hash(gp) + hash(gp + 17.31) - 1.0;
    float y = clamp(lum(e), 0.0, 1.0);
    e += nz * uGrain.x * 0.16 * (0.35 + 2.6 * y * (1.0 - y));
  }
  e = clamp(e, 0.0, 1.0);
  if (uCmapOn > 0.5) e = texture(uCmap, vec2(lum(e) * 255.0 / 256.0 + 0.5 / 256.0, 0.5)).rgb;
  if (uChannel == 1) e = vec3(e.r); else if (uChannel == 2) e = vec3(e.g); else if (uChannel == 3) e = vec3(e.b); else if (uChannel == 4) e = vec3(lum(e));
  if (uOverlay >= 0) e = mix(e, uOverlayCol.rgb, ovw * uOverlayCol.a);
  if (uClip > 0.5) {
    if (max(max(e.r, e.g), e.b) >= 0.999) e = vec3(1.0, 0.1, 0.1);
    else if (max(max(e.r, e.g), e.b) <= 0.001) e = vec3(0.15, 0.35, 1.0);
  }
  outColor = vec4(e, 1.0);
}
`;

// Renders one mask's weight map (source space) into a layer of the mask array.
export const FS_MASK = HEAD + COMMON + `
uniform vec2 uMR;
uniform int uCompN;
uniform int uCType[6];
uniform int uCMode[6];
uniform float uCInv[6];
uniform vec4 uCA_[6];
uniform vec4 uCB_[6];
uniform sampler2DArray uBits;
uniform int uMaskIdx;
uniform float uMaskInv;
uniform float uHasBits;
uniform float uMRlod;
out vec4 outColor;
void main(){
  vec2 suv = gl_FragCoord.xy / uMR;
  float m = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= uCompN) break;
    int t = uCType[i]; float w = 0.0;
    vec4 A = uCA_[i], B = uCB_[i];
    if (t == 1) {
      vec2 d = (A.zw - A.xy) * uSrcSize;
      float tt = dot((suv - A.xy) * uSrcSize, d) / max(dot(d, d), 1e-6);
      w = 1.0 - smoothstep(0.0, 1.0, tt);
    } else if (t == 2) {
      vec2 p = (suv - A.xy) * uSrcSize;
      float ca = cos(B.x), sa = sin(B.x);
      vec2 q = vec2(ca * p.x + sa * p.y, -sa * p.x + ca * p.y) / max(A.zw, vec2(1.0));
      float d = length(q);
      float f = max(B.y, 0.01);
      w = 1.0 - smoothstep(1.0 - f, 1.0, d);
    } else if (t == 3) {
      w = uHasBits > 0.5 ? texture(uBits, vec3(suv, float(uMaskIdx * 3 + 2))).r : 0.0;
    } else if (t == 4) {
      vec3 e = preTone(srcLin(textureLod(uSrc, suv, uMRlod).rgb), suv, uP0, uP1);
      float L = clamp(lum(e), 0.0, 1.0);
      float f = max(A.z, 0.005);
      w = smoothstep(A.x - f, A.x, L) * (1.0 - smoothstep(A.y, A.y + f, L));
    } else if (t == 5) {
      vec3 e = clamp(preTone(srcLin(textureLod(uSrc, suv, uMRlod).rgb), suv, uP0, uP1), 0.0, 1.0);
      vec3 tg = A.rgb;
      float le = max(lum(e), 0.02), lt = max(lum(tg), 0.02);
      vec2 ce = vec2(e.r - e.g, 0.5 * (e.r + e.g) - e.b) / le;
      vec2 ct = vec2(tg.r - tg.g, 0.5 * (tg.r + tg.g) - tg.b) / lt;
      float dist = length(ce - ct) + 0.6 * abs(le - lt);
      float tol = max(B.x, 0.02);
      w = 1.0 - smoothstep(tol * 0.5, tol, dist);
    } else if (t == 6) {
      w = 1.0;
    }
    if (uCInv[i] > 0.5) w = 1.0 - w;
    int md = uCMode[i];
    if (i == 0 || md == 0) m = max(m, w); else if (md == 1) m = m * (1.0 - w); else m = m * w;
  }
  if (uHasBits > 0.5) {
    float add = texture(uBits, vec3(suv, float(uMaskIdx * 3))).r;
    float sub = texture(uBits, vec3(suv, float(uMaskIdx * 3 + 1))).r;
    m = max(m, add) * (1.0 - sub);
  }
  if (uMaskInv > 0.5) m = 1.0 - m;
  outColor = vec4(m, 0.0, 0.0, 1.0);
}
`;

// Downsample (with mipmaps) then separable Gaussian blur for local-contrast tools.
export const FS_DOWN = HEAD + `
uniform sampler2D uSrc; uniform vec2 uDst; uniform float uL;
out vec4 outColor;
void main(){
  vec2 uv = gl_FragCoord.xy / uDst;
  vec2 o = 0.35 / uDst;
  vec4 s = textureLod(uSrc, uv + vec2(-o.x, -o.y), uL) + textureLod(uSrc, uv + vec2(o.x, -o.y), uL)
         + textureLod(uSrc, uv + vec2(-o.x, o.y), uL) + textureLod(uSrc, uv + vec2(o.x, o.y), uL);
  outColor = s * 0.25;
}`;

export const FS_BLUR = HEAD + `
uniform sampler2D uTex; uniform vec2 uDst; uniform vec2 uDir; uniform float uSigma;
out vec4 outColor;
void main(){
  vec2 uv = gl_FragCoord.xy / uDst;
  vec4 acc = vec4(0.0); float ws = 0.0;
  for (int i = -6; i <= 6; i++) {
    float w = exp(-float(i * i) / (2.0 * uSigma * uSigma));
    acc += texture(uTex, uv + uDir * float(i) / uDst) * w; ws += w;
  }
  outColor = acc / ws;
}`;
