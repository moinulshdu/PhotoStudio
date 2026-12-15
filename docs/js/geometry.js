// Crop / rotate / straighten / flip / perspective / lens distortion.
// Must match outToSrc() in shaders.js exactly.

export function computeGeometry(g, lens, W, H) {
  const k = ((g.rot90 % 4) + 4) % 4;
  const frameW = k % 2 ? H : W, frameH = k % 2 ? W : H;
  const a = (g.angle || 0) * Math.PI / 180;
  const ca = Math.cos(a), sa = Math.sin(a);
  // zoom so that the straightened image still fills the frame (no empty corners)
  const r = Math.max(frameW / frameH, frameH / frameW);
  const s = Math.abs(ca) + Math.abs(sa) * r;
  const persp = [(g.vPersp || 0) / 100 * 0.35, (g.hPersp || 0) / 100 * 0.35];
  const crop = g.crop || { x: 0, y: 0, w: 1, h: 1 };
  const dist = -(lens?.distortion || 0) / 100 * 0.2;
  const outW = Math.max(1, Math.round(crop.w * frameW)), outH = Math.max(1, Math.round(crop.h * frameH));
  const G = {
    W, H, k, frameW, frameH, crop, flip: [g.flipH ? -1 : 1, g.flipV ? -1 : 1],
    rotS: [ca, sa, 1 / s], persp, dist, outW, outH, s,
  };
  // perspective and distortion can also expose empty corners: zoom in until the frame edge maps inside the photo
  if (persp[0] || persp[1] || dist) {
    for (let it = 0; it < 8; it++) {
      let m = 0;
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        for (const [fx, fy] of [[t, 0], [t, 1], [0, t], [1, t]]) {
          const [u, v] = frameToSrc(G, fx, fy);
          m = Math.max(m, Math.abs(u - 0.5) / 0.5, Math.abs(v - 0.5) / 0.5);
        }
      }
      if (m <= 1.0005) break;
      G.rotS[2] /= m * 1.002; G.s *= m * 1.002;
    }
  }
  return G;
}

// frame-normalized (0..1 over the uncropped frame) -> source uv
export function frameToSrc(G, fx, fy) {
  let px = (fx - 0.5) * G.frameW * G.flip[0], py = (fy - 0.5) * G.frameH * G.flip[1];
  const [c, s, inv] = G.rotS;
  let x = (c * px + s * py) * inv, y = (-s * px + c * py) * inv;
  let qx = x / (0.5 * G.frameW), qy = y / (0.5 * G.frameH);
  const den = Math.max(1 + G.persp[0] * qy + G.persp[1] * qx, 0.05);
  qx /= den; qy /= den;
  x = qx * 0.5 * G.frameW; y = qy * 0.5 * G.frameH;
  let sx, sy;
  if (G.k === 0) { sx = x; sy = y; } else if (G.k === 1) { sx = y; sy = -x; } else if (G.k === 2) { sx = -x; sy = -y; } else { sx = -y; sy = x; }
  let u = sx / G.W + 0.5, v = sy / G.H + 0.5;
  if (G.dist) {
    const hd = 0.5 * Math.hypot(G.W, G.H);
    const nx = (u - 0.5) * G.W / hd, ny = (v - 0.5) * G.H / hd;
    const r2 = nx * nx + ny * ny;
    const comp = 1 / (1 + Math.max(G.dist, 0));
    const f = (1 + G.dist * r2) * comp;
    u = 0.5 + nx * f * hd / G.W; v = 0.5 + ny * f * hd / G.H;
  }
  return [u, v];
}

export function outToSrc(G, u, v) {
  return frameToSrc(G, G.crop.x + u * G.crop.w, G.crop.y + v * G.crop.h);
}

// Inverse by Newton iteration (geometry is smooth); returns frame-normalized coords.
export function srcToFrame(G, su, sv) {
  // initial guess: undo rot90/flip only
  let fx = 0.5, fy = 0.5;
  {
    const sx = (su - 0.5) * G.W, sy = (sv - 0.5) * G.H;
    let x, y;
    if (G.k === 0) { x = sx; y = sy; } else if (G.k === 1) { x = -sy; y = sx; } else if (G.k === 2) { x = -sx; y = -sy; } else { x = sy; y = -sx; }
    fx = x / G.frameW * G.flip[0] + 0.5; fy = y / G.frameH * G.flip[1] + 0.5;
  }
  for (let it = 0; it < 12; it++) {
    const [u, v] = frameToSrc(G, fx, fy);
    const ex = u - su, ey = v - sv;
    if (Math.abs(ex) + Math.abs(ey) < 1e-9) break;
    const h = 1e-4;
    const [ux, vx] = frameToSrc(G, fx + h, fy);
    const [uy, vy] = frameToSrc(G, fx, fy + h);
    const a = (ux - u) / h, b = (uy - u) / h, c = (vx - v) / h, d = (vy - v) / h;
    const det = a * d - b * c;
    if (Math.abs(det) < 1e-12) break;
    fx -= (d * ex - b * ey) / det;
    fy -= (-c * ex + a * ey) / det;
  }
  return [fx, fy];
}
export function srcToOut(G, su, sv) {
  const [fx, fy] = srcToFrame(G, su, sv);
  return [(fx - G.crop.x) / G.crop.w, (fy - G.crop.y) / G.crop.h];
}
