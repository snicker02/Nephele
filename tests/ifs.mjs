// Logic tests for the IFS maths.  usage: node tests/ifs.mjs
import { animate, fromMatrix, mapMatrix, invert, uniforms, Hist, measure, fit, makeIfs, IFS_PRESETS, randomIfs, variation, VARIATIONS } from '../engine/ifs.js';
import { buildLut, rgb2od, od2rgb, PALETTES } from '../engine/palette.js';
let bad = 0;
const ok = (c, msg) => { if (!c) { bad++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

// QR import reproduces raw matrices exactly (rotation and reflection cases)
for (const M of [[0.85, 0.04, -0.04, 0.85, 0, 1.6], [0.2, -0.26, 0.23, 0.22, 0, 1.6], [-0.15, 0.28, 0.26, 0.24, 0, 0.44], [0.5, 0, 0, -0.5, 0.3, 0.1], [0.27, 0.52, -0.4, 0.36, 0, 0.56]]) {
  const back = mapMatrix(fromMatrix(...M));
  ok(M.every((v, i) => near(v, back[i], 1e-9)), 'fromMatrix round trip ' + M.join(','));
}
// inverse
{
  const M = mapMatrix(fromMatrix(0.6, 0.2, -0.3, 0.5, 0.4, -0.2));
  const I = invert(M).m;
  const x = 0.37, y = -0.81;
  const fx = M[0] * x + M[1] * y + M[4], fy = M[2] * x + M[3] * y + M[5];
  const bx = I[0] * fx + I[1] * fy + I[4], by = I[2] * fx + I[3] * fy + I[5];
  ok(near(bx, x, 1e-9) && near(by, y, 1e-9), 'invert(f) ∘ f = id');
}
// uniforms: probabilities sum to 1
{
  const U = uniforms(makeIfs('Barnsley fern').maps);
  let s = 0; for (let i = 0; i < U.n; i++) s += U.IB[i * 4 + 3];
  ok(U.n === 4 && near(s, 1, 1e-6), 'map probabilities normalised');
}
// every preset has a finite attractor, and fit puts it inside the board
for (const name of Object.keys(IFS_PRESETS)) {
  const f = makeIfs(name);
  const bb = measure(f, 20000);
  const finite = bb.every(Number.isFinite);
  fit(f, 1);
  const h = new Hist(64, 64);
  h.run(f.maps, f, 20000, 1);
  let tot = 0; for (const v of h.cnt) tot += v;
  ok(finite && tot > 20000 * 0.9, `preset ${name}: finite, ${Math.round(tot / 200)}% of points land on the board`);
}
// random IFS never produces NaN in the histogram
{
  let nan = false;
  for (let k = 0; k < 40; k++) {
    const f = Object.assign(makeIfs('Sierpinski'), randomIfs());
    fit(f, 1.5);
    const h = new Hist(32, 32);
    h.run(f.maps, f, 4000, 0.9);
    h.pack(buildLut(PALETTES.Orion), 1.2);
    if (h.A.some(v => Number.isNaN(v)) || h.cnt.some(v => !Number.isFinite(v))) nan = true;
  }
  ok(!nan, 'random IFS: histogram stays finite');
}
// the allocation-free chaos-game variations match the reference ones (checked through Hist.run vs. a slow reference)
{
  const f = Object.assign(makeIfs('Gnarl knot'), { sym: 1 }); fit(f, 1);
  let s1 = 7, s2 = 7; const r1 = () => (s1 = (s1 * 16807) % 2147483647) / 2147483647, r2 = () => (s2 = (s2 * 16807) % 2147483647) / 2147483647;
  const h = new Hist(64, 64); h.run(f.maps, f, 3000, 1, r1);
  // slow reference: same chaos game with variation()
  let x = 0.1, y = 0.1, c = 0.5; const cum = []; let tot = 0; for (const m of f.maps) { tot += m.w; cum.push(tot); }
  const ref = new Float32Array(64 * 64), half = 32, z = f.zoom * half;
  for (let it = 0; it < 3020; it++) {
    const r = r2() * tot; let k = 0; while (k < f.maps.length - 1 && cum[k] < r) k++;
    const M = mapMatrix(f.maps[k]); let nx = M[0] * x + M[1] * y + M[4], ny = M[2] * x + M[3] * y + M[5];
    const m = f.maps[k]; if (m.v !== 'linear' && m.vw > 0) { const v = variation(m.v, nx, ny); nx += (v[0] - nx) * m.vw; ny += (v[1] - ny) * m.vw; }
    if (!(nx > -1e4 && nx < 1e4 && ny > -1e4 && ny < 1e4)) { nx = r2() * 2 - 1; ny = r2() * 2 - 1; }
    x = nx; y = ny; if (it < 20) continue;
    const px = (x - f.c[0]) * z + 32 + f.o[0] * half, py = (y - f.c[1]) * z + 32 + f.o[1] * half;
    if (px >= 0 && py >= 0 && px < 64 && py < 64) ref[(py | 0) * 64 + (px | 0)]++;
  }
  ok(h.cnt.every((v, i) => v === ref[i]), 'fast chaos game (inline variations) matches the reference point for point');
}
// variations finite near the origin
ok(VARIATIONS.every(v => variation(v, 1e-9, 0).every(Number.isFinite)), 'variations finite at the origin');
// pigment model round trip
{
  const c = [0.2, 0.55, 0.9];
  const b = od2rgb(rgb2od(c));
  ok(c.every((v, i) => near(v, b[i], 1e-6)), 'OD <-> sRGB round trip');
}
// drift starts from exactly the edited flame
{
  const f = Object.assign(makeIfs('Maple'), { drift: 1, driftSpeed: 1 });
  const a0 = animate(f, 0), a1 = animate(f, 0.5);
  ok(a0.every((m, i) => mapMatrix(m).every((v, k) => near(v, mapMatrix(f.maps[i])[k], 1e-12))), 'animate(t = 0) is the flame as built');
  ok(a1.some((m, i) => !near(m.rot, f.maps[i].rot, 1e-6)), 'animate(t > 0) sways');
}
// triangle edits (editor semantics): moving O keeps X and Y corners in place, through the QR round trip
{
  const m = fromMatrix(0.6, -0.2, 0.3, 0.5, 0.1, 0.2), b = mapMatrix(m);
  const Xa = [b[4] + b[0], b[5] + b[2]], Ya = [b[4] + b[1], b[5] + b[3]];
  const c = b.slice(); c[4] += 0.3; c[5] -= 0.1;
  c[0] = Xa[0] - c[4]; c[2] = Xa[1] - c[5]; c[1] = Ya[0] - c[4]; c[3] = Ya[1] - c[5];
  const n = mapMatrix(fromMatrix(...c));
  ok(near(n[4] + n[0], Xa[0], 1e-9) && near(n[5] + n[2], Xa[1], 1e-9) && near(n[4] + n[1], Ya[0], 1e-9) && near(n[5] + n[3], Ya[1], 1e-9), 'drag O: X and Y stay put');
  // a mirrored triangle (Y dragged across) imports as a flip
  const r = fromMatrix(0.5, 0, 0, -0.5, 0, 0);
  ok(r.flip === true && near(mapMatrix(r)[3], -0.5, 1e-9), 'mirrored triangle -> flip');
}
process.exit(bad ? 1 : 0);
