// Nephele — the gnarl field on the CPU: mirrors gnarlField() in shaders.js (FORCE) for the streamline preview
// and the tests. Keep the two in step.
//
// Pickover's gnarl:  x -= sin(y + tan(a·y)),  y -= sin(x + tan(b·x)).  Generalised here:
//   v = ( −O(g.y + c·I(a·g.y)),  O(g.x + c·I(b·g.x)) )
// I = inner wave (what replaces tan), O = outer wave (what replaces the outer sin), c = inner amount.
// In the straight layout v.x depends only on y and v.y only on x, so the field is divergence-free.

export const INNER = ['tan', 'sine', 'triangle', 'square', 'sawtooth', 'tan∘sin', 'none'];
export const OUTER = ['sine', 'triangle', 'soft square', 'ridged'];
export const LAYOUT = ['straight', 'polar rosette', 'mirrored', 'woven'];

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const tclamp = (x) => clamp(Math.tan(x), -4, 4);
const tanhc = (x) => { const e = Math.exp(2 * clamp(x, -10, 10)); return (e - 1) / (e + 1); };
const triw = (x) => Math.asin(clamp(Math.sin(x), -1, 1)) * 0.63662;
const fract = (x) => x - Math.floor(x);

export function innerW(k, x) {
  switch (k | 0) {
    case 0: return tclamp(x);
    case 1: return 2 * Math.sin(x);
    case 2: return 2 * triw(x);
    case 3: return 1.6 * tanhc(4 * Math.sin(x));
    case 4: return 4 * (fract(x * 0.15915494) - 0.5);
    case 5: return clamp(Math.tan(1.4 * Math.sin(x)), -4, 4);
    default: return 0;
  }
}
export function outerW(k, x) {
  switch (k | 0) {
    case 0: return Math.sin(x);
    case 1: return triw(x);
    case 2: return tanhc(3 * Math.sin(x));
    default: { const s = Math.sin(x); return s * Math.abs(s) * 1.4; }
  }
}
const rot2 = (p, t) => { const c = Math.cos(t), s = Math.sin(t); return [c * p[0] - s * p[1], s * p[0] + c * p[1]]; };

// o: { inner, outer, layout, c, angle (deg), petals }
function gnarlXY(g, a, b, o) {
  return [-outerW(o.outer, g[1] + o.c * innerW(o.inner, a * g[1])), outerW(o.outer, g[0] + o.c * innerW(o.inner, b * g[0]))];
}
export function gnarlField(p, a, b, o) {
  const th = (o.angle || 0) * Math.PI / 180;
  const g = rot2(p, -th);
  let v;
  if (o.layout === 1) {
    const r = Math.hypot(g[0], g[1]), ph = Math.atan2(g[1], g[0]);
    const f = gnarlXY([r * 2, ph * o.petals], a, b, o);
    const er = [g[0] / Math.max(r, 1e-4), g[1] / Math.max(r, 1e-4)], et = [-er[1], er[0]];
    const ss = clamp(r / 0.25, 0, 1), sm = ss * ss * (3 - 2 * ss);
    v = [(f[0] * er[0] + f[1] * et[0]) * sm, (f[0] * er[1] + f[1] * et[1]) * sm];
  } else if (o.layout === 2) {
    const sg = [Math.sign(g[0] + 1e-6), Math.sign(g[1] + 1e-6)];
    const f = gnarlXY([Math.abs(g[0]), Math.abs(g[1])], a, b, o);
    v = [f[0] * sg[0], f[1] * sg[1]];
  } else if (o.layout === 3) {
    const f1 = gnarlXY(g, a, b, o);
    const q = rot2(g, -0.7854); const f2 = rot2(gnarlXY([q[0] * 1.3, q[1] * 1.3], b, a, o), 0.7854);
    v = [0.7 * (f1[0] + f2[0]), 0.7 * (f1[1] + f2[1])];
  } else v = gnarlXY(g, a, b, o);
  return rot2(v, th);
}

// the full force at world point w (octaves, drift), as the shader computes it (without wobble)
export function gnarlForce(w, P, drift = [0, 0]) {
  const o = { inner: +P.gnarlInner || 0, outer: +P.gnarlOuter || 0, layout: +P.gnarlLayout || 0, c: P.gnarlC == null ? 1 : P.gnarlC, angle: P.gnarlAngle || 0, petals: P.gnarlPetals || 5 };
  let acc = [0, 0], amp = 1, sc = P.gnarlScale, norm = 0;
  const oct = P.gnarlOct || 1;
  for (let i = 0; i < 3 && i < oct; i++) {
    const k = 1 + 0.37 * i;
    const f = gnarlField([w[0] * sc + drift[0] * k, w[1] * sc + drift[1] * k], P.gnarlA, P.gnarlB, o);
    acc[0] += amp * f[0]; acc[1] += amp * f[1];
    norm += amp; amp *= 0.55; sc *= P.gnarlLac || 2.2;
  }
  return [acc[0] / norm, acc[1] / norm];
}

// streamline preview into a 2D canvas (world view: the shorter side spans [-1, 1])
export function drawPreview(cv, P, colors = ['#b9a2ff', '#5ad0ff', '#ffb36b']) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, m = Math.min(W, H) / 2;
  g.fillStyle = '#0b0b12'; g.fillRect(0, 0, W, H);
  let seed = 12345;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.lineWidth = 1; g.globalAlpha = 0.7;
  for (let n = 0; n < 300; n++) {
    let x = (rnd() * 2 - 1) * W / (2 * m), y = (rnd() * 2 - 1) * H / (2 * m);
    g.strokeStyle = colors[n % colors.length];
    g.beginPath();
    g.moveTo(W / 2 + x * m, H / 2 - y * m);
    for (let s = 0; s < 22; s++) {
      const f = gnarlForce([x, y], P);
      const l = Math.hypot(f[0], f[1]) || 1;
      x += f[0] / l * 0.018; y += f[1] / l * 0.018;
      g.lineTo(W / 2 + x * m, H / 2 - y * m);
    }
    g.stroke();
  }
  g.globalAlpha = 1;
}
