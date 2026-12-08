// Nephele — the IFS: maps, presets, the chaos game that feeds paint into the fluid, and the uniforms
// the force / feedback shaders read.
//
// A map is edited as  f(q) = V( R(rot) · [[sx, shear], [0, ±sy]] · q + (x, y) )
//   sx = s·√asp, sy = s/√asp, flip negates the second axis, V is a flame-style variation blended by vw.
// Any 2×2 matrix can be written this way (QR decomposition), so raw matrices (Barnsley fern…) import exactly.
//
// World space: the shorter side of the canvas spans [-1, 1]. IFS space → world:  w = (q − c)·zoom + o.

export const VARIATIONS = ['linear', 'sinusoidal', 'spherical', 'swirl', 'horseshoe', 'polar', 'bubble', 'julia', 'gnarl'];
export const MAXMAPS = 8;

const DEG = Math.PI / 180;

export function mapMatrix(m) {
  const sq = Math.sqrt(Math.max(0.01, m.asp));
  const sx = m.s * sq, sy = m.s / sq * (m.flip ? -1 : 1);
  const c = Math.cos(m.rot * DEG), s = Math.sin(m.rot * DEG);
  // R · U,  U = [[sx, k], [0, sy]]
  return [c * sx, c * m.shear - s * sy, s * sx, s * m.shear + c * sy, m.x, m.y];   // a b c d e f
}

// raw affine (x' = a x + b y + e,  y' = c x + d y + f) -> editable parameters
export function fromMatrix(a, b, c, d, e, f, extra) {
  let r11 = Math.hypot(a, c), q1x, q1y;
  if (r11 < 1e-4) { q1x = 1; q1y = 0; r11 = 0.005; } else { q1x = a / r11; q1y = c / r11; }
  const r12 = q1x * b + q1y * d;
  const ux = b - r12 * q1x, uy = d - r12 * q1y;
  // second axis: +perp (rotation) or −perp (reflection)
  const sgn = (ux * -q1y + uy * q1x) >= 0 ? 1 : -1;
  let r22 = Math.hypot(ux, uy);
  if (r22 < 1e-4) r22 = 0.005;
  const sx = r11, sy = r22;
  const s = Math.sqrt(sx * sy), asp = sx / sy;
  return Object.assign({
    x: e, y: f, s, asp, rot: Math.atan2(q1y, q1x) / DEG, shear: r12, flip: sgn < 0,
    w: 1, col: 0.5, v: 'linear', vw: 0,
  }, extra || {});
}

export function defaultMap(i = 0) {
  return { x: Math.cos(i * 2.1) * 0.5, y: Math.sin(i * 2.1) * 0.5, s: 0.5, asp: 1, rot: 0, shear: 0, flip: false, w: 1, col: i * 0.3 % 1, v: 'linear', vw: 0 };
}

// ── variations (same formulas as the GLSL in shaders.js) ──
export function variation(name, x, y) {
  const r2 = Math.max(1e-6, x * x + y * y), r = Math.sqrt(r2);
  switch (name) {
    case 'sinusoidal': return [Math.sin(x), Math.sin(y)];
    case 'spherical': { const k = 1 / Math.max(r2, 0.01); return [x * k, y * k]; }
    case 'swirl': { const sn = Math.sin(r2), cs = Math.cos(r2); return [x * sn - y * cs, x * cs + y * sn]; }
    case 'horseshoe': return [(x - y) * (x + y) / r, 2 * x * y / r];
    case 'polar': return [Math.atan2(x, y) / Math.PI, r - 1];
    case 'bubble': { const k = 4 / (r2 + 4); return [x * k, y * k]; }
    case 'julia': { const t = Math.atan2(x, y) * 0.5, sr = Math.sqrt(r); return [sr * Math.cos(t), sr * Math.sin(t)]; }
    case 'gnarl': return [x - 0.35 * Math.sin(y + Math.max(-4, Math.min(4, Math.tan(3 * y)))), y - 0.35 * Math.sin(x + Math.max(-4, Math.min(4, Math.tan(3 * x))))];
    default: return [x, y];
  }
}

// allocation-free variation for the chaos-game loop (same formulas): result in VX, VY
let VX = 0, VY = 0;
function variationK(k, x, y) {
  const r2 = Math.max(1e-6, x * x + y * y);
  switch (k) {
    case 1: VX = Math.sin(x); VY = Math.sin(y); return;
    case 2: { const q = 1 / Math.max(r2, 0.01); VX = x * q; VY = y * q; return; }
    case 3: { const sn = Math.sin(r2), cs = Math.cos(r2); VX = x * sn - y * cs; VY = x * cs + y * sn; return; }
    case 4: { const r = Math.sqrt(r2); VX = (x - y) * (x + y) / r; VY = 2 * x * y / r; return; }
    case 5: VX = Math.atan2(x, y) / Math.PI; VY = Math.sqrt(r2) - 1; return;
    case 6: { const q = 4 / (r2 + 4); VX = x * q; VY = y * q; return; }
    case 7: { const t = Math.atan2(x, y) * 0.5, sr = Math.pow(r2, 0.25); VX = sr * Math.cos(t); VY = sr * Math.sin(t); return; }
    case 8: VX = x - 0.35 * Math.sin(y + Math.max(-4, Math.min(4, Math.tan(3 * y)))); VY = y - 0.35 * Math.sin(x + Math.max(-4, Math.min(4, Math.tan(3 * x)))); return;
    default: VX = x; VY = y;
  }
}

// the maps at time t (drift). Every sway is zero at t = 0, so the animation starts from exactly the flame
// you built and moves away from it.
export function animate(ifs, t) {
  const amt = ifs.drift || 0, sp = ifs.driftSpeed || 0;
  return ifs.maps.map((m, i) => {
    if (amt <= 0 || t === 0) return Object.assign({}, m);
    const w = t * sp * (0.6 + 0.17 * i), sg = i % 2 ? -1 : 1;
    return Object.assign({}, m, {
      rot: m.rot + sg * amt * 25 * Math.sin(w),
      x: m.x + amt * 0.12 * Math.sin(w * 1.31),
      y: m.y + amt * 0.12 * (1 - Math.cos(w * 0.87)) * sg,
      s: m.s * (1 + amt * 0.06 * Math.sin(w * 0.73)),
    });
  });
}

export function invert(M) {
  const [a, b, c, d, e, f] = M;
  let det = a * d - b * c;
  if (Math.abs(det) < 1e-6) det = det < 0 ? -1e-6 : 1e-6;
  const ia = d / det, ib = -b / det, ic = -c / det, id = a / det;
  return { m: [ia, ib, ic, id, -(ia * e + ib * f), -(ic * e + id * f)], det: Math.abs(det) };
}

// uniforms for the force and feedback shaders
export function uniforms(maps) {
  const n = Math.min(MAXMAPS, maps.length);
  const A = new Float32Array(MAXMAPS * 4), B = new Float32Array(MAXMAPS * 4);
  const IA = new Float32Array(MAXMAPS * 4), IB = new Float32Array(MAXMAPS * 4);
  let wsum = 0;
  for (let i = 0; i < n; i++) wsum += Math.max(0, maps[i].w);
  wsum = wsum || 1;
  for (let i = 0; i < n; i++) {
    const m = maps[i], M = mapMatrix(m), inv = invert(M);
    A.set([M[0], M[1], M[2], M[3]], i * 4);
    B.set([M[4], M[5], m.v === 'linear' ? 0 : m.vw, Math.max(0, VARIATIONS.indexOf(m.v))], i * 4);
    IA.set(inv.m.slice(0, 4), i * 4);
    // mass-conserving push-forward: density at p = Σ p_i ρ(f_i⁻¹ p) / |det f_i|  (|det| clamped so tiny maps don't flare)
    IB.set([inv.m[4], inv.m[5], 1 / Math.max(inv.det, 0.02), Math.max(0, m.w) / wsum], i * 4);
  }
  return { n, A, B, IA, IB };
}

// ── chaos game into a decaying histogram ──
export class Hist {
  constructor(w, h) {
    this.w = w; this.h = h;
    this.cnt = new Float32Array(w * h);
    this.csum = new Float32Array(w * h);
    this.wx = new Float32Array(w * h);
    this.wy = new Float32Array(w * h);
    this.A = new Uint8Array(w * h * 4);
    this.B = new Uint8Array(w * h * 4);
    this.qx = 0.1; this.qy = 0.1; this.c = 0.5;
    this.maxC = 1;
    this.bbox = null;
  }
  clear() { this.cnt.fill(0); this.csum.fill(0); this.wx.fill(0); this.wy.fill(0); this.maxC = 1; }

  // maps: animated maps; view: { c:[x,y], zoom, o:[x,y] }; sym: n-fold; mirror: bool
  // Chaos game into the (coarse) histogram. With `out` (Float32Array, 3 floats a point) it also writes every plotted
  // point as (u, v, colour) for the GPU, which accumulates the full-resolution pour (fluid.js: drawPoints). Returns
  // the number of points written. `rand` defaults to a fast xorshift; tests can pass their own.
  run(maps, ifs, npts, keep, rand, out) {
    const W = this.w, H = this.h, n = maps.length;
    if (!n) return 0;
    const cnt = this.cnt, csum = this.csum, wx = this.wx, wy = this.wy;
    if (keep < 1) for (let i = 0; i < cnt.length; i++) { cnt[i] *= keep; csum[i] *= keep; wx[i] *= keep; wy[i] *= keep; }
    if (!rand) {
      let st = (this.rs = (this.rs || 0x9e3779b9) >>> 0) || 1;
      rand = () => { st ^= st << 13; st >>>= 0; st ^= st >>> 17; st ^= st << 5; st >>>= 0; this.rs = st; return st / 4294967296; };
    }
    const Ms = maps.map(mapMatrix);
    const vi = maps.map(m => m.v === 'linear' ? 0 : m.vw), vk = maps.map(m => Math.max(0, VARIATIONS.indexOf(m.v))), cols = maps.map(m => m.col);
    const cum = new Float64Array(n); let tot = 0;
    for (let i = 0; i < n; i++) { tot += Math.max(0.0001, maps[i].w); cum[i] = tot; }
    const sym = Math.max(1, Math.round(ifs.sym || 1)), mir = !!ifs.mirror;
    const sc = new Float64Array(sym), ss = new Float64Array(sym);
    for (let k = 0; k < sym; k++) { sc[k] = Math.cos(k * 2 * Math.PI / sym); ss[k] = Math.sin(k * 2 * Math.PI / sym); }
    const half = 0.5 * Math.min(W, H);
    const z = ifs.zoom * half, cx = ifs.c[0], cy = ifs.c[1], ox = W * 0.5 + ifs.o[0] * half, oy = H * 0.5 + ifs.o[1] * half;
    const iw = 1 / W, ih = 1 / H;
    const cs = ifs.colorSpeed == null ? 0.5 : ifs.colorSpeed;
    const cap = out ? Math.floor(out.length / 3) : 0;
    let x = this.qx, y = this.qy, c = this.c, j = 0;
    let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
    for (let it = 0; it < npts + 20; it++) {
      const r = rand() * tot;
      let k = 0; while (k < n - 1 && cum[k] < r) k++;
      const M = Ms[k];
      let nx = M[0] * x + M[1] * y + M[4], ny = M[2] * x + M[3] * y + M[5];
      if (vi[k] > 0) { variationK(vk[k], nx, ny); nx += (VX - nx) * vi[k]; ny += (VY - ny) * vi[k]; }
      if (!(nx > -1e4 && nx < 1e4 && ny > -1e4 && ny < 1e4)) { nx = rand() * 2 - 1; ny = rand() * 2 - 1; }
      let wdx = nx - x, wdy = ny - y;
      x = nx; y = ny;
      c += (cols[k] - c) * cs;
      if (it < 20) continue;
      // symmetry (plot-only rotated / mirrored copies about the IFS origin)
      let sx = x, sy = y;
      if (mir && rand() < 0.5) { sx = -sx; wdx = -wdx; }
      if (sym > 1) {
        const q = (rand() * sym) | 0, ca = sc[q], sa = ss[q];
        const tx = sx * ca - sy * sa; sy = sx * sa + sy * ca; sx = tx;
        const tw = wdx * ca - wdy * sa; wdy = wdx * sa + wdy * ca; wdx = tw;
      }
      if (sx < bx0) bx0 = sx; if (sx > bx1) bx1 = sx; if (sy < by0) by0 = sy; if (sy > by1) by1 = sy;
      const px = (sx - cx) * z + ox, py = (sy - cy) * z + oy;
      if (px < 0 || py < 0 || px >= W || py >= H) continue;
      const idx = (py | 0) * W + (px | 0);
      cnt[idx] += 1; csum[idx] += c;
      const wl = 1 / (Math.sqrt(wdx * wdx + wdy * wdy) || 1);
      wx[idx] += wdx * wl; wy[idx] += wdy * wl;
      if (j < cap) { const o = j * 3; out[o] = px * iw; out[o + 1] = py * ih; out[o + 2] = c; j++; }
    }
    this.qx = x; this.qy = y; this.c = c;
    this.bbox = [bx0, by0, bx1, by1];
    return j;
  }


  // The same plotting for points made elsewhere (a JWildfire / Campfire flame: engine/flame-worker.js): pts holds
  // (x, y, colour) in IFS space. Symmetry, mirror and the view apply as in run(); the wind is the step between
  // consecutive points, as in run().
  runPoints(pts, npts, ifs, keep, out) {
    const W = this.w, H = this.h;
    const cnt = this.cnt, csum = this.csum, wx = this.wx, wy = this.wy;
    if (keep < 1) for (let i = 0; i < cnt.length; i++) { cnt[i] *= keep; csum[i] *= keep; wx[i] *= keep; wy[i] *= keep; }
    let st = (this.rs = (this.rs || 0x9e3779b9) >>> 0) || 1;
    const rand = () => { st ^= st << 13; st >>>= 0; st ^= st >>> 17; st ^= st << 5; st >>>= 0; return st / 4294967296; };
    const sym = Math.max(1, Math.round(ifs.sym || 1)), mir = !!ifs.mirror;
    const sc = new Float64Array(sym), ss = new Float64Array(sym);
    for (let k = 0; k < sym; k++) { sc[k] = Math.cos(k * 2 * Math.PI / sym); ss[k] = Math.sin(k * 2 * Math.PI / sym); }
    const half = 0.5 * Math.min(W, H);
    const z = ifs.zoom * half, cx = ifs.c[0], cy = ifs.c[1], ox = W * 0.5 + ifs.o[0] * half, oy = H * 0.5 + ifs.o[1] * half;
    const iw = 1 / W, ih = 1 / H;
    const cap = out ? Math.floor(out.length / 3) : 0;
    let x = pts[0], y = pts[1], j = 0;
    let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
    for (let i = 0; i < npts; i++) {
      const nx = pts[i * 3], ny = pts[i * 3 + 1], c = pts[i * 3 + 2];
      let wdx = nx - x, wdy = ny - y;
      x = nx; y = ny;
      let sx = x, sy = y;
      if (mir && rand() < 0.5) { sx = -sx; wdx = -wdx; }
      if (sym > 1) {
        const q = (rand() * sym) | 0, ca = sc[q], sa = ss[q];
        const tx = sx * ca - sy * sa; sy = sx * sa + sy * ca; sx = tx;
        const tw = wdx * ca - wdy * sa; wdy = wdx * sa + wdy * ca; wdx = tw;
      }
      if (sx < bx0) bx0 = sx; if (sx > bx1) bx1 = sx; if (sy < by0) by0 = sy; if (sy > by1) by1 = sy;
      const px = (sx - cx) * z + ox, py = (sy - cy) * z + oy;
      if (px < 0 || py < 0 || px >= W || py >= H) continue;
      const idx = (py | 0) * W + (px | 0);
      cnt[idx] += 1; csum[idx] += c;
      const wl = 1 / (Math.sqrt(wdx * wdx + wdy * wdy) || 1);
      wx[idx] += wdx * wl; wy[idx] += wdy * wl;
      if (j < cap) { const o = j * 3; out[o] = px * iw; out[o + 1] = py * ih; out[o + 2] = c; j++; }
    }
    this.rs = st;
    this.bbox = [bx0, by0, bx1, by1];
    return j;
  }

  // pack into RGBA8: A = pigment colour (sRGB) + density, B = orbit wind
  pack(lut, contrast = 1) {
    const N = this.w * this.h, cnt = this.cnt, A = this.A, B = this.B;
    let mx = 0;
    for (let i = 0; i < N; i++) if (cnt[i] > mx) mx = cnt[i];
    this.maxC = this.maxC * 0.9 + mx * 0.1;
    const ref = Math.max(1e-3, this.maxC);
    const L = Math.log1p(ref * 4);
    for (let i = 0, j = 0; i < N; i++, j += 4) {
      const n = cnt[i];
      if (n < 1e-3) { A[j] = A[j + 1] = A[j + 2] = A[j + 3] = 0; B[j] = B[j + 1] = 128; B[j + 2] = 0; B[j + 3] = 255; continue; }
      const col = lut[Math.max(0, Math.min(255, Math.round(this.csum[i] / n * 255)))];
      A[j] = col[0] * 255; A[j + 1] = col[1] * 255; A[j + 2] = col[2] * 255;
      const d = Math.min(1, Math.log1p(n * 4) / L);
      A[j + 3] = Math.pow(d, contrast) * 255;
      B[j] = 128 + 127 * Math.max(-1, Math.min(1, this.wx[i] / n));
      B[j + 1] = 128 + 127 * Math.max(-1, Math.min(1, this.wy[i] / n));
      B[j + 2] = 0; B[j + 3] = 255;
    }
  }
}

// bounding box of the attractor (IFS space), for fitting it into the view
export function measure(ifs, n = 30000, rand = Math.random) {
  const h = new Hist(4, 4);
  const view = Object.assign({}, ifs, { c: [0, 0], zoom: 1, o: [0, 0] });
  h.run(ifs.maps, view, n, 1, rand);
  return h.bbox;
}
export function fit(ifs, aspect, margin = 0.85) {
  const bb = measure(ifs);
  if (!bb || !isFinite(bb[0])) return;
  const w = Math.max(1e-3, bb[2] - bb[0]), h = Math.max(1e-3, bb[3] - bb[1]);
  const ax = aspect >= 1 ? aspect : 1, ay = aspect >= 1 ? 1 : 1 / aspect;   // world half extents
  ifs.c = [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2];
  ifs.zoom = margin * Math.min(2 * ax / w, 2 * ay / h);
  ifs.o = [0, 0];
}

// ── presets ──
const R = (...a) => fromMatrix(...a);
const P = (o) => Object.assign(defaultMap(), o);
export const IFS_PRESETS = {
  'Barnsley fern': () => ({ maps: [
    R(0, 0, 0, 0.16, 0, 0, { w: 0.02, col: 0.05 }),
    R(0.85, 0.04, -0.04, 0.85, 0, 1.6, { w: 0.84, col: 0.7 }),
    R(0.2, -0.26, 0.23, 0.22, 0, 1.6, { w: 0.07, col: 0.4 }),
    R(-0.15, 0.28, 0.26, 0.24, 0, 0.44, { w: 0.07, col: 0.95 }),
  ] }),
  'Sierpinski': () => ({ maps: [0, 1, 2].map(i => P({ s: 0.5, x: 0.5 * Math.cos(Math.PI / 2 + i * 2.094), y: 0.5 * Math.sin(Math.PI / 2 + i * 2.094), col: i / 2 })) }),
  'Dragon': () => ({ maps: [
    P({ s: Math.SQRT1_2, rot: 45, x: 0, y: 0, col: 0.15 }),
    P({ s: Math.SQRT1_2, rot: 135, x: 1, y: 0, col: 0.85 }),
  ] }),
  'Spiral arm': () => ({ maps: [
    P({ s: 0.88, rot: 22, x: 0.04, y: 0.02, w: 0.9, col: 0.9 }),
    P({ s: 0.22, rot: -30, x: 0.85, y: 0.1, w: 0.1, col: 0.1 }),
  ] }),
  'Twin vortex': () => ({ sym: 2, maps: [
    P({ s: 0.82, rot: 32, x: 0.3, y: 0.0, w: 0.75, col: 0.85, v: 'swirl', vw: 0.35 }),
    P({ s: 0.3, rot: 0, x: 0.9, y: 0.2, w: 0.25, col: 0.1 }),
  ] }),
  'Crystal': () => ({ sym: 6, mirror: true, maps: [
    P({ s: 0.42, rot: 0, x: 0.55, y: 0, w: 1, col: 0.8 }),
    P({ s: 0.36, rot: 30, x: 0.2, y: 0.25, w: 1, col: 0.3 }),
    P({ s: 0.5, rot: 0, x: 0, y: 0, w: 0.6, col: 0.05 }),
  ] }),
  'Maple': () => ({ maps: [
    R(0.49, 0.01, 0, 0.62, 0.25, -0.02, { w: 0.25, col: 0.2 }),
    R(0.27, 0.52, -0.4, 0.36, 0, 0.56, { w: 0.25, col: 0.5 }),
    R(0.18, -0.73, 0.5, 0.26, 0.88, 0.08, { w: 0.25, col: 0.8 }),
    R(0.04, -0.01, 0.5, 0, 0.52, 0.32, { w: 0.25, col: 1 }),
  ] }),
  'Gnarl knot': () => ({ maps: [
    P({ s: 0.7, rot: 60, x: 0.25, y: 0.1, w: 1, col: 0.9, v: 'gnarl', vw: 0.8 }),
    P({ s: 0.55, rot: -95, x: -0.3, y: 0.2, w: 0.8, col: 0.3, v: 'sinusoidal', vw: 0.6 }),
    P({ s: 0.4, rot: 170, x: 0.1, y: -0.45, w: 0.6, col: 0.6 }),
  ] }),
  'Bubble cloud': () => ({ maps: [
    P({ s: 0.75, rot: 40, x: 0.2, y: 0.1, w: 1, col: 0.8, v: 'bubble', vw: 0.7 }),
    P({ s: 0.5, rot: -70, x: -0.5, y: 0.3, w: 0.7, col: 0.25, v: 'spherical', vw: 0.25 }),
    P({ s: 0.45, rot: 120, x: 0.3, y: -0.5, w: 0.6, col: 0.55, v: 'julia', vw: 0.5 }),
  ] }),
  'Horseshoe veil': () => ({ sym: 3, maps: [
    P({ s: 0.8, rot: 15, x: 0.2, y: 0.3, w: 1, col: 0.9, v: 'horseshoe', vw: 0.6 }),
    P({ s: 0.45, rot: 100, x: -0.4, y: -0.2, w: 0.6, col: 0.2, v: 'polar', vw: 0.3 }),
  ] }),
};

export function makeIfs(name) {
  const base = IFS_PRESETS[name] ? IFS_PRESETS[name]() : IFS_PRESETS.Sierpinski();
  return Object.assign({ sym: 1, mirror: false, drift: 0.25, driftSpeed: 0.2, colorSpeed: 0.5, c: [0, 0], zoom: 1, o: [0, 0] }, base);
}

export function randomIfs(rand = Math.random) {
  const n = 2 + Math.floor(rand() * 4);
  const maps = [];
  for (let i = 0; i < n; i++) {
    const nonlin = rand() < 0.45;
    maps.push({
      x: rand() * 1.6 - 0.8, y: rand() * 1.6 - 0.8,
      s: 0.3 + rand() * 0.5, asp: Math.exp((rand() - 0.5) * 0.9), rot: rand() * 360 - 180,
      shear: (rand() - 0.5) * 0.4, flip: rand() < 0.2,
      w: 0.3 + rand(), col: rand(),
      v: nonlin ? VARIATIONS[1 + Math.floor(rand() * (VARIATIONS.length - 1))] : 'linear',
      vw: nonlin ? 0.25 + rand() * 0.7 : 0,
    });
  }
  const r = rand();
  return { maps, sym: r < 0.55 ? 1 : 2 + Math.floor(rand() * 5), mirror: rand() < 0.2 };
}

export function mutate(ifs, amt = 0.15, rand = Math.random) {
  for (const m of ifs.maps) {
    m.x += (rand() - 0.5) * amt; m.y += (rand() - 0.5) * amt;
    m.rot += (rand() - 0.5) * 60 * amt;
    m.s = Math.min(0.95, Math.max(0.05, m.s * (1 + (rand() - 0.5) * amt)));
    m.shear += (rand() - 0.5) * amt * 0.5;
  }
}
