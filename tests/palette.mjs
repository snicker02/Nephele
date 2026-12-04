// Palette tests: sRGB interpolation, exact LUTs, add / remove stops, and a round trip through the shared Iris
// library (shared/gradients.js from snicker02.github.io, path as the first argument).
// usage: node tests/palette.mjs [path/to/gradients.js]
import { buildLut, exactLut, addStop, removeStop, MAXSTOPS, PALETTES, rgb2hex } from '../engine/palette.js';
import { readFileSync, existsSync } from 'fs';
import vm from 'vm';
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const err = (A, B) => { let e = 0; for (let i = 0; i < A.length; i++) for (let c = 0; c < 3; c++) e = Math.max(e, Math.abs(A[i][c] - B[i][c])); return e * 255; };

// sRGB interpolation: the midpoint of black → white is 50 % grey in sRGB (not the lighter linear-light mix)
{ const L = buildLut([{ t: 0, c: '#000000' }, { t: 1, c: '#ffffff' }], 3); ok(Math.abs(L[1][0] - 0.5) < 1e-9, 'stops interpolate in sRGB, like Iris and canvas gradients'); }
// exactLut reproduces its input
{ const hex = Array.from({ length: 256 }, (_, i) => rgb2hex(i / 255, (255 - i) / 255, (i * 7 % 256) / 255));
  const L = exactLut(hex, 256); ok(L.every((k, i) => rgb2hex(...k) === hex[i]), 'exact 256-colour gradient used as is'); }
// add: no visible change; remove: least important stop goes, the others keep their places
{ const st = PALETTES.Orion; const L = buildLut(st);
  const a = addStop(st); ok(a.length === st.length + 1 && err(buildLut(a), L) < 1.01, 'adding a stop does not change the gradient');
  const mid = [{ t: 0, c: '#000000' }, { t: 0.25, c: '#404040' }, { t: 0.5, c: '#ff0000' }, { t: 1, c: '#ffffff' }];
  const r = removeStop(mid); ok(r.length === 3 && !r.some(s => s.c === '#404040') && r.some(s => s.c === '#ff0000'), 'removing drops the stop that matters least (keeps the red)');
  let many = st; for (let i = 0; i < 40; i++) many = addStop(many); ok(many.length === MAXSTOPS, `up to ${MAXSTOPS} stops`); }
// addStop toward a target: each stop added brings the stops closer to the exact gradient
{ const T = exactLut(Array.from({ length: 256 }, (_, i) => rgb2hex(0.5 + 0.5 * Math.sin(i / 20), 0.5 + 0.5 * Math.sin(i / 13 + 1), 0.5 + 0.5 * Math.cos(i / 31))));
  let st = [{ t: 0, c: rgb2hex(...T[0]) }, { t: 1, c: rgb2hex(...T[255]) }], e0 = err(buildLut(st), T);
  for (let i = 0; i < 20; i++) st = addStop(st, T);
  ok(err(buildLut(st), T) < e0 / 4, `stops added toward an exact gradient close in on it (error ${e0.toFixed(0)} → ${err(buildLut(st), T).toFixed(1)} /255)`); }

// round trip through the shared Iris library
const gpath = process.argv[2] || '/tmp/gradients.js';
if (existsSync(gpath)) {
  const store = {};
  const win = { localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    addEventListener() {}, location: { href: 'https://snicker02.github.io/Nephele/' } };
  win.window = win; win.self = win;
  const ctx = vm.createContext(Object.assign(win, { atob: s => Buffer.from(s, 'base64').toString('binary'), btoa: s => Buffer.from(s, 'binary').toString('base64'), console, URL, setTimeout, clearTimeout }));
  try {
    vm.runInContext(readFileSync(gpath, 'utf8'), ctx);
    const G = ctx.SnickerGradients || ctx.window.SnickerGradients;
    // a 20-colour gradient, like the one in the screenshot but busier
    const cols = Array.from({ length: 20 }, (_, i) => [Math.round(127 + 127 * Math.sin(i * 0.9)), Math.round(127 + 127 * Math.sin(i * 1.7 + 2)), Math.round(127 + 127 * Math.cos(i * 0.6))]);
    const rec = G.saveLut('test', Array.from({ length: 256 }, (_, i) => { const x = i / 255 * 19, k = Math.min(18, Math.floor(x)), f = x - k; return [0, 1, 2].map(c => Math.round(cols[k][c] + (cols[k + 1][c] - cols[k][c]) * f)); }));
    const exact = G.rgb(rec, 256).map(k => rgb2hex(k[0] / 255, k[1] / 255, k[2] / 255));
    const E = exactLut(exact);
    const st32 = G.stops(rec, MAXSTOPS), st8 = G.stops(rec, 8);
    ok(err(E, E) === 0 && E.length === 256, 'Iris gradient used exactly (all 256 colours)');
    ok(st32.length > 8 && err(buildLut(st32), E) <= 3, `${st32.length} stops from Iris reproduce it within ${err(buildLut(st32), E).toFixed(1)}/255 (the old 8-stop import: ${err(buildLut(st8), E).toFixed(0)}/255)`);
  } catch (e) { ok(false, 'Iris round trip: ' + e.message); }
} else console.log('skip  Iris round trip (no gradients.js at ' + gpath + ')');
process.exit(bad ? 1 : 0);
