// Nephele — IFS fluid painting. Brad Stefanov (snicker02), MIT.
import { Fluid } from './engine/fluid.js?v=1.1.0';
import { Hist, animate, uniforms, fit, makeIfs, randomIfs, mutate, IFS_PRESETS, VARIATIONS, MAXMAPS, defaultMap } from './engine/ifs.js?v=1.1.0';
import { PALETTES, MAXSTOPS, buildLut, exactLut, addStop, removeStop, randomPalette, hex2rgb, rgb2hex, rgb2od } from './engine/palette.js?v=1.1.0';
import { Recorder, recordingSupport } from './engine/recorder.js?v=1.1.0';
import { INNER, OUTER, LAYOUT, drawPreview } from './engine/gnarl.js?v=1.1.0';
import { FlameEditor, identityMap, TRI_COLORS } from './ui/editor.js?v=1.1.0';
import { FlameLink, mapsFromFlame } from './engine/flamelink.js?v=1.1.0';
import { OnPicture, fileOf } from './ui/onpicture.js?v=1.1.0';
import { breedLook, surpriseLook, onPaper } from './engine/evolve.js?v=1.1.0';

const VERSION = '1.1.0';
const KEY = 'nephele.settings.v1';
const $ = (id) => document.getElementById(id);
const clone = (o) => JSON.parse(JSON.stringify(o));

const DEFAULTS = {
  res: 768, shape: '1:1', speed: 1, iters: 20,
  seed: 1.2, seedPts: 60, seedKeep: 0.85, contrast: 1.2,
  ifsForce: 0.5, ifsSwirl: 0.5, ifsSharp: 1.5, wind: 0.5, feedback: 0,
  gnarl: 0, gnarlScale: 3, gnarlA: 3, gnarlB: 3, gnarlFlow: 0.2,
  gnarlInner: 0, gnarlOuter: 0, gnarlLayout: 0, gnarlC: 1, gnarlAngle: 0, gnarlPetals: 5, gnarlOct: 1, gnarlLac: 2.2, gnarlWob: 0,
  turb: 0.35, turbScale: 1.5, turbSpeed: 0.25,
  curl: 5, velKeep: 0.992, paintKeep: 0.9997, bleed: 0,
  medium: 0, ground: '#0b0c12', bg: '#08080b', hide: 1.6, glow: 1, exposure: 1, bump: 0.6, gloss: 0.35, light: 45, grain: 0.35, weave: 0.4,
  tool: 'paint', toolSize: 0.08, toolStrength: 0.6, brushColor: '#f4eee0', starColor: '#fff6e6', starN: 160,
  palName: 'Orion', palette: clone(PALETTES.Orion), paletteExact: null,
  ifsName: 'Twin vortex', ifs: null,
  pngScale: 2, recFmt: 'mp4', recFps: 30, mbps: 12,
  startClean: true, fractalPaint: true,
  thrOn: true, thrCount: 64, thrAmount: 0.6, thrLife: 3, thrMode: 0, thrColor: '#ffffff', pool: 0.4, poolWidth: 1.5,
  silMode: 'drops', silAmount: 1, seedSil: 0, brushSil: 0, heat: 1, cellRate: 1, cellSize: 8, lace: 0.6, cellLife: 1.2, cellPush: 1, reveal: 0.7, revealColor: '#f2ede2', dropsPop: false, showSil: true, showHeat: true,
  contrast2: 1.25, saturation: 1.12, black: 0, white: 1,
};

// ── scenes: IFS + palette + flow + look, on a clean board ──
const DARK = { medium: 0, ground: '#0b0c12' };
const SCENES = {
  'Orion glow': { ifs: 'Twin vortex', pal: 'Orion', set: { ...DARK, seed: 1.4, ifsForce: 0.6, ifsSwirl: 0.7, turb: 0.35, curl: 6, gnarl: 0, feedback: 0, wind: 0.5 } },
  'Pillars in ink': { ifs: 'Barnsley fern', pal: 'Pillars', set: { medium: 1, ground: '#f1e9d6', bleed: 0.15, hide: 1.4, seed: 0.9, ifsForce: 0.25, ifsSwirl: 0.2, turb: 0.3, curl: 4, gnarl: 0, feedback: 0, wind: 0.6, grain: 0.6 } },
  'Crab gnarls': { ifs: 'Gnarl knot', pal: 'Crab', set: { ...DARK, seed: 0.9, paintKeep: 0.9985, ifsForce: 0.2, gnarl: 0.6, gnarlScale: 2.6, gnarlA: 3, gnarlB: 2.4, turb: 0.1, curl: 5, feedback: 0, wind: 0.3 } },
  'Veil filaments': { ifs: 'Horseshoe veil', pal: 'Veil', set: { medium: 2, ground: '#05060b', glow: 1.2, seed: 1.1, ifsForce: 0.3, ifsSwirl: 0.4, wind: 1.0, curl: 4, turb: 0.2, gnarl: 0, feedback: 0 } },
  'Spiral galaxy': { ifs: 'Spiral arm', ifsOver: { sym: 2 }, pal: 'Helix', set: { ...DARK, seed: 1.3, ifsForce: 0.8, ifsSwirl: 1, turb: 0.2, curl: 6, gnarl: 0, feedback: 0, wind: 0.4 } },
  'Gnarl river': { ifs: 'Dragon', pal: 'Gnarl bark', set: { medium: 0, ground: '#140d08', seed: 0.7, paintKeep: 0.999, ifsForce: 0.1, gnarl: 1.2, gnarlScale: 4, gnarlA: 3, gnarlB: 3, gnarlFlow: 0.3, turb: 0.05, curl: 3, feedback: 0, wind: 0.2 } },
  'Crystal echo': { ifs: 'Crystal', pal: 'Ice', set: { medium: 2, ground: '#05070d', glow: 1, seed: 0.8, ifsForce: 0.2, ifsSwirl: 0.6, feedback: 1.2, turb: 0.15, curl: 5, gnarl: 0, wind: 0.3 } },
  'Fern echo': { ifs: 'Barnsley fern', pal: 'Absinthe', set: { medium: 1, ground: '#f6f2e8', bleed: 0.15, hide: 1.6, seed: 0.5, ifsForce: 0.1, feedback: 1.6, turb: 0.08, curl: 3, gnarl: 0, wind: 0.4 } },
  'Bubble nebula': { ifs: 'Bubble cloud', pal: 'Fire opal', set: { ...DARK, seed: 1.4, ifsForce: 0.5, ifsSwirl: -0.5, turb: 0.4, curl: 8, gnarl: 0, feedback: 0, wind: 0.6 } },
  'Gnarl rosette': { ifs: 'Crystal', pal: 'Fire opal', set: { ...DARK, seed: 0.9, paintKeep: 0.9988, ifsForce: 0.15, gnarl: 1.1, gnarlLayout: 1, gnarlPetals: 6, gnarlInner: 2, gnarlScale: 1.1, gnarlA: 2, gnarlB: 3, turb: 0.05, curl: 4, wind: 0.2 } },
  'Woven bark': { ifs: 'Maple', pal: 'Gnarl bark', set: { medium: 0, ground: '#120c08', seed: 0.7, paintKeep: 0.999, ifsForce: 0.1, gnarl: 1.0, gnarlLayout: 3, gnarlInner: 5, gnarlOuter: 3, gnarlScale: 3, gnarlOct: 2, gnarlLac: 2.4, turb: 0.05, curl: 3, wind: 0.2 } },
  'Sumi gnarl': { ifs: 'Maple', pal: 'Sumi', set: { medium: 1, ground: '#efe8da', bleed: 0.15, hide: 2.2, seed: 0.8, ifsForce: 0.2, gnarl: 0.6, gnarlScale: 5, turb: 0.1, curl: 2, feedback: 0.2, wind: 0.3, grain: 0.8 } },
};

Object.assign(SCENES, {
  'Rose window': { ifs: 'Crystal', ifsOver: { sym: 8 }, pal: 'Veil', set: { medium: 2, ground: '#07050f', glow: 1.1, seed: 0.9, ifsForce: 0.15, ifsSwirl: 0.3, turb: 0.06, curl: 4, feedback: 0.6, wind: 0.2 } },
  'Dragon smoke': { ifs: 'Dragon', ifsOver: { sym: 2 }, pal: 'Crab', set: { ...DARK, seed: 1.1, ifsForce: 0.7, ifsSwirl: 0.9, turb: 0.4, curl: 14, wind: 0.8 } },
  'Tide pool': { ifs: 'Bubble cloud', pal: 'Carina', set: { medium: 0, ground: '#07161c', seed: 1, paintKeep: 0.9992, ifsForce: 0.3, gnarl: 0.8, gnarlLayout: 2, gnarlInner: 1, gnarlScale: 2.2, turb: 0.15, curl: 6, wind: 0.5 } },
  'Ink wings': { ifs: 'Horseshoe veil', ifsOver: { sym: 1, mirror: true }, pal: 'Ink wash', set: { medium: 1, ground: '#f3eee2', hide: 1.8, seed: 0.9, ifsForce: 0.25, ifsSwirl: 0.3, turb: 0.2, curl: 6, wind: 0.6, grain: 0.6 } },
  'Copper knots': { ifs: 'Gnarl knot', ifsOver: { sym: 3 }, pal: 'Gnarl bark', set: { medium: 0, ground: '#0d1213', seed: 1, paintKeep: 0.999, ifsForce: 0.2, gnarl: 0.9, gnarlOuter: 1, gnarlInner: 2, gnarlScale: 3.2, turb: 0.05, curl: 4, wind: 0.3 } },
  'Frost ferns': { ifs: 'Barnsley fern', ifsOver: { sym: 5 }, pal: 'Ice', set: { medium: 2, ground: '#040813', glow: 1.1, seed: 1, ifsForce: 0.15, ifsSwirl: 0.5, turb: 0.1, curl: 4, feedback: 0.4, wind: 0.5 } },
});

// ── state ──
let P;
function load() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { s = null; }
  P = clone(DEFAULTS);
  if (s && typeof s === 'object') for (const k of Object.keys(DEFAULTS)) if (k in s) P[k] = s[k];
  if (!P.ifs || !Array.isArray(P.ifs.maps) || !P.ifs.maps.length) P.ifs = Object.assign(makeIfs(P.ifsName), { zoomMul: 1, fitted: false });
  if (P.ifs.zoomMul == null) P.ifs.zoomMul = 1;
}
let saveT = 0;
function persist() {
  commitSoon();
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(P)); }
    catch (e) {
      // full (a flame with big embedded pictures): keep everything but the flame's XML; the maps stay as a plain IFS
      try { localStorage.setItem(KEY, JSON.stringify(P, (k, v) => (k === 'flameXml' ? undefined : v))); } catch (e2) { /* private */ }
    }
  }, 300);
}
const getK = (k) => k.split('.').reduce((o, p) => (o == null ? o : o[p]), P);
function setK(k, v) { const ps = k.split('.'); let o = P; for (let i = 0; i < ps.length - 1; i++) o = o[ps[i]]; o[ps[ps.length - 1]] = v; }

// ── GL ──
const canvas = $('gl');
let gl, fluid, hist, lut, rec;
let view = { scale: 1, cx: 0, cy: 0 };
let paused = false, simT = 0;
let editing = false, editor = null;
const ov = $('ov');

function fatal(msg) { const f = $('fatal'); f.textContent = msg; f.hidden = false; }
function toast(msg, ms = 2200) {
  const t = $('toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), ms);
}

function dims() {
  const [a, b] = P.shape.split(':').map(Number);
  const r = P.res;
  return a >= b ? [r, Math.round(r * b / a)] : [Math.round(r * a / b), r];
}
function aspect() { const T = fluid.T; return T.yw / T.yh; }
function allocate(keep) {
  const [w, h] = dims();
  // the CPU histogram is coarse (orbit wind, the pour's reference density); the pour itself is drawn on the GPU at
  // full paint resolution (falls back to this histogram where the GPU can't blend into float targets)
  const vw = Math.round(w / 2), vh = Math.round(h / 2), kc = Math.min(1, 320 / Math.max(vw, vh));
  const cw = Math.max(16, Math.round(vw * kc)), ch = Math.max(16, Math.round(vh * kc));
  const T = fluid.setup(w, h, keep, cw, ch);
  hist = new Hist(T.cw, T.ch);
  if (!P.ifs.fitted) refit();
  fitView();
}
function refit() {
  // a flame: its own camera frame (the flame's image fills the board's shorter side, as Campfire shows it)
  if (P.ifs.flameXml) { P.ifs.c = [0, 0]; P.ifs.zoom = 1; P.ifs.o = [0, 0]; } else fit(P.ifs, fluid ? aspect() : 1);
  P.ifs.fitted = true; if (hist) clearPour(); persist();
}
function ifsView(f = P.ifs) { return { c: f.c, o: f.o, zoom: f.zoom * (f.zoomMul || 1), sym: f.sym, mirror: f.mirror, colorSpeed: f.colorSpeed }; }

function sizeCanvas() {
  const r = $('view').getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(2, Math.round(r.width * dpr)), h = Math.max(2, Math.round(r.height * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; fitView(); }
}
function viewMoved() { const f = view.fit; return !!f && (Math.abs(view.scale / f.scale - 1) > 0.01 || Math.hypot(view.cx - f.cx, view.cy - f.cy) > 0.01 * Math.max(fluid.T.yw, fluid.T.yh)); }
function fitView() {
  if (!fluid || !fluid.T) return;
  const T = fluid.T, cw = canvas.width, ch = canvas.height, tabbed = document.body.classList.contains('tabbed');
  if (document.body.classList.contains('sk-nosecs')) {   // Simple / My setup: the bar under the board, the tools beside it
    const d = Math.min(2, window.devicePixelRatio || 1), p = !tabbed ? { l: 18, r: 90, t: 18, b: 88 } : cw > ch ? { l: 8, r: 66, t: 8, b: 72 } : { l: 10, r: 10, t: 10, b: 148 };
    const s = Math.max(T.yw / Math.max(40, cw - (p.l + p.r) * d), T.yh / Math.max(40, ch - (p.t + p.b) * d));
    view.scale = s; view.cx = T.yw / 2 + (p.r - p.l) * d / 2 * s; view.cy = T.yh / 2 + (p.t - p.b) * d / 2 * s;
  } else {
    view.scale = Math.max(T.yw / cw, T.yh / ch) * 1.04;
    view.cx = T.yw / 2; view.cy = T.yh / 2;
  }
  view.fit = { scale: view.scale, cx: view.cx, cy: view.cy };
}

function look(cursor, Q = P) {
  const P = Q;
  return {
    medium: +P.medium, hide: P.hide, bump: P.bump, gloss: P.gloss, light: P.light * Math.PI / 180,
    grain: P.grain, weave: P.weave, glow: P.glow, exposure: P.exposure,
    ground: hex2rgb(P.ground), bg: hex2rgb(P.bg), cursor,
    contrast: P.contrast2, saturation: P.saturation, black: P.black, white: P.white,
    showSil: P.showSil ? 1 : 0, showHeat: P.showHeat ? 1 : 0,
    threads: !!P.thrOn, pool: P.pool, poolWidth: P.poolWidth,
  };
}

// ── pointer / tools ──
const ptrs = new Map();
let stroke = null, gesture = null, hover = null, lastTap = { t: 0, x: 0, y: 0 }, lastDouble = 0;
function toSim(x, y) {
  const r = canvas.getBoundingClientRect();
  const dpr = canvas.width / r.width;
  const fx = (x - r.left) * dpr, fy = (y - r.top) * dpr;
  return [(fx - canvas.width / 2) * view.scale + view.cx, (canvas.height / 2 - fy) * view.scale + view.cy];
}
function simToWorld(sp) {
  const T = fluid.T, m = Math.min(T.yw, T.yh);
  return [(sp[0] - T.yw / 2) / (m / 2), (sp[1] - T.yh / 2) / (m / 2)];
}
function toolState() {
  if (!stroke || stroke.type === 'move') return null;
  const T = fluid.T;
  const t = {
    type: stroke.type, x: stroke.sp[0] / T.yw, y: stroke.sp[1] / T.yh, r: P.toolSize,
    strength: stroke.type === 'heat' ? P.heat : P.toolStrength,
    vx: stroke.vx, vy: stroke.vy, od: rgb2od(hex2rgb(P.brushColor)), silPts: [],
  };
  if (stroke.type === 'silicone') t.silPts = siliconeDrops(stroke, t);
  return t;
}
// silicone from the dropper (a few drops) or the spray bottle (fine mist), in uv with world radii
function siliconeDrops(st, t) {
  const now = performance.now(), R = Math.random, [wx, wy] = fluid.world(), pts = [];
  const put = (dx, dy, r, a) => pts.push([t.x + dx / (2 * wx), t.y + dy / (2 * wy), r, a]);
  if (P.silMode === 'mist') {
    for (let i = 0; i < 12; i++) {
      const a = R() * Math.PI * 2, d = P.toolSize * 0.55 * Math.sqrt(-2 * Math.log(1 - R() * 0.999));
      put(Math.cos(a) * d, Math.sin(a) * d, P.toolSize * (0.02 + 0.03 * R()), P.silAmount * 0.5);
    }
  } else if (!st.lastDrop || now - st.lastDrop > 90) {
    st.lastDrop = now;
    const a = R() * Math.PI * 2, d = P.toolSize * 0.5 * Math.sqrt(R());
    put(Math.cos(a) * d, Math.sin(a) * d, P.toolSize * (0.12 + 0.18 * R()), P.silAmount * 1.5);
  }
  return pts;
}
function cellParams() {
  const T = fluid.T, k = Math.min(T.yw, T.yh) / 768;
  const radius = Math.max(1.5, P.cellSize * k);
  return {
    seedSil: P.seedSil, brushSil: P.brushSil,
    heatRate: 6 * P.cellRate, dropRate: P.dropsPop ? 3 * P.cellRate : 0,
    radius, grid: Math.max(8, radius * 7.5), lace: P.lace, decay: 1 / Math.max(0.2, P.cellLife),
    push: 1.0 * P.cellPush, reveal: P.reveal, revealOD: rgb2od(hex2rgb(P.revealColor)),
  };
}
function devPx(e) {
  const r = canvas.getBoundingClientRect(), dpr = canvas.width / r.width;
  return [(e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr];
}
function onDown(e) {
  try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic or already released */ }
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 2) {
    stroke = null;
    if (editing && editor.drag) editor.up();
    const [a, b] = [...ptrs.values()];
    gesture = { d: Math.hypot(a.x - b.x, a.y - b.y), m: [(a.x + b.x) / 2, (a.y + b.y) / 2], scale: view.scale, cx: view.cx, cy: view.cy };
    return;
  }
  if (ptrs.size > 2) return;
  if (editing && e.button !== 1) {
    const [px, py] = devPx(e);
    if (editor.down(px, py, e)) return;
    // empty space while editing: drag pans the view
    gesture = { pan: true, x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy, tap: { x0: e.clientX, y0: e.clientY, t0: performance.now() } };
    return;
  }
  if (e.button === 1 || e.button === 2) { gesture = { pan: true, x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy }; return; }
  const sp = toSim(e.clientX, e.clientY);
  // no brush color on screen: each stroke takes another color of the painting
  if (P.tool === 'paint' && window.__kit && !window.__kit.itemShown('brushColor')) { P.brushColor = lutHex(0.15 + 0.85 * Math.random()); $('brushColor').value = P.brushColor; }
  stroke = { type: P.tool, sp, w: simToWorld(sp), t: performance.now(), vx: 0, vy: 0, x0: e.clientX, y0: e.clientY, t0: performance.now() };
}
function onMove(e) {
  if (e.pointerType === 'mouse') hover = toSim(e.clientX, e.clientY);
  if (!ptrs.has(e.pointerId)) return;
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (editing && editor.drag && ptrs.size === 1) { const [px, py] = devPx(e); editor.move(px, py); return; }
  if (gesture && gesture.pan) {
    const r = canvas.getBoundingClientRect(), dpr = canvas.width / r.width;
    view.cx = gesture.cx - (e.clientX - gesture.x) * dpr * view.scale;
    view.cy = gesture.cy + (e.clientY - gesture.y) * dpr * view.scale;
    return;
  }
  if (gesture && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), m = [(a.x + b.x) / 2, (a.y + b.y) / 2];
    const r = canvas.getBoundingClientRect(), dpr = canvas.width / r.width;
    view.scale = Math.min(8, Math.max(0.05, gesture.scale * gesture.d / Math.max(d, 1)));
    // keep the point under the starting midpoint, then pan with the midpoint
    const fx0 = (gesture.m[0] - r.left) * dpr - canvas.width / 2, fy0 = canvas.height / 2 - (gesture.m[1] - r.top) * dpr;
    const sx = fx0 * gesture.scale + gesture.cx, sy = fy0 * gesture.scale + gesture.cy;
    const fx1 = (m[0] - r.left) * dpr - canvas.width / 2, fy1 = canvas.height / 2 - (m[1] - r.top) * dpr;
    view.cx = sx - fx1 * view.scale; view.cy = sy - fy1 * view.scale;
    return;
  }
  if (!stroke) return;
  const sp = toSim(e.clientX, e.clientY), w = simToWorld(sp), now = performance.now();
  const dt = Math.max(1, now - stroke.t) / 1000;
  const vx = (w[0] - stroke.w[0]) / dt, vy = (w[1] - stroke.w[1]) / dt;
  stroke.vx = stroke.vx * 0.5 + Math.max(-6, Math.min(6, vx)) * 0.5;
  stroke.vy = stroke.vy * 0.5 + Math.max(-6, Math.min(6, vy)) * 0.5;
  if (stroke.type === 'move') {
    const f = P.ifs;
    f.o = [f.o[0] + (w[0] - stroke.w[0]), f.o[1] + (w[1] - stroke.w[1])];
    persist();
  }
  stroke.sp = sp; stroke.w = w; stroke.t = now;
}
function onUp(e) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  const now = performance.now();
  if (editing && editor.drag) editor.up();
  const tp = stroke || (gesture && gesture.tap);
  if (tp && e.type === 'pointerup' && now - tp.t0 < 250 && Math.hypot(e.clientX - tp.x0, e.clientY - tp.y0) < 12) {
    if (now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30 && now - lastDouble > 400) {
      lastDouble = now; lastTap.t = 0; fitView();
    } else lastTap = { t: now, x: e.clientX, y: e.clientY };
  }
  if (ptrs.size < 2 && gesture && !gesture.pan) gesture = null;
  if (ptrs.size === 0) { stroke = null; gesture = null; }
}
function onWheel(e) {
  e.preventDefault();
  if (editing) { const [px, py] = devPx(e); if (editor.wheel(px, py, e.deltaY)) return; }
  const before = toSim(e.clientX, e.clientY);
  view.scale = Math.min(8, Math.max(0.05, view.scale * Math.exp(e.deltaY * 0.0015)));
  const after = toSim(e.clientX, e.clientY);
  view.cx += before[0] - after[0]; view.cy += before[1] - after[1];
}

// ── gnarl ──
function randomGnarl(R = Math.random) {
  return {
    gnarlScale: 1.5 + R() * 5, gnarlA: 0.5 + R() * 4, gnarlB: 0.5 + R() * 4,
    gnarlInner: Math.floor(R() * INNER.length), gnarlOuter: Math.floor(R() * OUTER.length), gnarlLayout: Math.floor(R() * LAYOUT.length),
    gnarlC: 0.4 + R() * 1.6, gnarlAngle: Math.round(R() * 180), gnarlPetals: 2 + Math.floor(R() * 9),
    gnarlOct: 1 + Math.floor(R() * 3), gnarlLac: 1.6 + R() * 1.6, gnarlWob: R() < 0.5 ? 0 : R() * 0.6,
  };
}
function gnarlPreview() {
  const c = $('gnarlPrev');
  if (!c) return;
  drawPreview(c, P);
  $('gnarlPetalsCtl').hidden = +P.gnarlLayout !== 1;
}

// ── actions ──
function clearBoard() { fluid.clearAll(); hist.clear(); }
function clearPour() { hist.clear(); fluid.clearPour(); }

// ── flame editor: build with triangles, then Start ──
function setEditing(on) {
  editing = on;
  document.body.classList.toggle('editing', on);
  $('editbar').hidden = !on;
  ov.hidden = !on;
  $('bEdit').textContent = on ? '▶ Start' : '△ Flame';
  $('bEdit').classList.toggle('pri', on);
  stroke = null;
  if (on) {
    window.__setPaused(true);
    editor.invalidate();
    editor.select(Math.min(editor.sel, P.ifs.maps.length - 1));
    if (window.__kit) window.__kit.openSection('ifs');
  } else {
    const g = ov.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, ov.width, ov.height);
  }
  updateHint();
}
function enterEdit() { if (!editing) setEditing(true); }
function startFlame() {
  setEditing(false);
  if (P.startClean) { clearBoard(); P.fractalPaint = true; syncUI(); } else clearPour();
  simT = 0;
  window.__setPaused(false);
  persist();
  toast('Painting with your flame');
}
function newFlame() {
  const keep = P.ifs;
  P.ifs = { maps: [identityMap(0)], sym: 1, mirror: false, drift: keep.drift, driftSpeed: keep.driftSpeed, colorSpeed: keep.colorSpeed, c: [0, 0], zoom: 0.5, o: [0, 0], zoomMul: 1, fitted: true };
  P.ifsName = 'Custom';
  openMaps.clear(); openMaps.add(0);
  editor.select(0);
  renderMaps(); syncUI(); persist(); editor.invalidate();
}
function addTriangle(dup) {
  const maps = P.ifs.maps;
  if (maps.length >= maxMaps()) { toast(maxMaps() + ' transforms is the limit'); return; }
  const m = dup ? Object.assign({}, maps[editor.sel], { x: maps[editor.sel].x + 0.15, y: maps[editor.sel].y - 0.15 }) : identityMap(maps.length);
  maps.push(m);
  P.ifsName = 'Custom';
  openMaps.add(maps.length - 1);
  editor.select(maps.length - 1);
  renderMaps(); persist(); editor.invalidate();
}
function deleteTriangle() {
  const maps = P.ifs.maps;
  if (maps.length <= 1) { toast('A flame needs at least one transform'); return; }
  maps.splice(editor.sel, 1);
  openMaps.clear();
  editor.select(Math.min(editor.sel, maps.length - 1));
  P.ifsName = 'Custom';
  renderMaps(); persist(); editor.invalidate();
}
function setTriMode(m) {
  editor.mode = m;
  for (const b of document.querySelectorAll('#triMode button')) b.classList.toggle('on', b.dataset.m === m);
}
// live slider sync of the selected card while a triangle is dragged
function syncMapCard(i) {
  const card = document.querySelectorAll('#maps .map')[i];
  if (card) card.querySelectorAll('input[type=range]').forEach(inp => inp._sync && inp._sync());
}
function setTool(t) {
  P.tool = t;
  for (const b of document.querySelectorAll('#tools button')) b.classList.toggle('on', b.dataset.tool === t);
  persist();
}
// the palette as a LUT: the exact gradient picked from Iris while it is untouched, else the stops (sRGB)
let palVer = 0;
function updateLut() { lut = makeLut(); if (fluid) fluid.setLut(lut); }
function makeLut(n = 256, Q = P) { const P = Q; return P.paletteExact && P.paletteExact.length > 1 ? exactLut(P.paletteExact, n) : buildLut(P.palette, n); }
function setPalette(stops, name, exact) {
  P.palette = clone(stops); P.palName = name || 'Custom';
  P.paletteExact = exact || null;
  palVer++;
  updateLut();
  renderPalette(); renderMaps(); persist();
}
function setIfs(ifs, name) {
  P.ifs = Object.assign(makeIfs(name || 'Sierpinski'), ifs, { zoomMul: 1, fitted: false });
  P.ifsName = name || 'Custom';
  refit(); renderMaps(); syncUI(); persist();
}
// ── a JWildfire / Campfire flame as the IFS (engine/flamelink.js; Campfire's iterator runs in a worker) ──
const flame = new FlameLink();
flame.onerror = (msg) => toast('Flame: ' + msg, 4000);
// a flame's transforms are all kept as maps (the force field and the feedback use the first MAXMAPS)
function maxMaps() { return P.ifs.flameXml ? 64 : MAXMAPS; }
let flameFiles = null;   // names of the flames in the last opened file (several: a picker)
async function openFlame(xml, label, index = 0) {
  let info;
  toast('Opening the flame…', 6000);
  try { info = await flame.load(xml, index); }
  catch (e) { if (e.message !== 'superseded') toast('Could not open the flame: ' + e.message, 4000); return false; }
  const keep = P.ifs;
  P.ifs = { maps: mapsFromFlame(info), sym: 1, mirror: false, drift: keep.drift, driftSpeed: keep.driftSpeed, colorSpeed: keep.colorSpeed,
    c: [0, 0], zoom: 1, o: [0, 0], zoomMul: 1, fitted: true, flameXml: xml, flameIndex: index, flameName: info.name || label || 'flame' };
  P.ifsName = 'Custom';
  flameFiles = info.count > 1 ? info.names : null;
  // the flame's own gradient: all 256 colours exactly, 32 editable stops that follow it
  const pal = info.palette, hx = pal.map(c => rgb2hex(c[0] / 255, c[1] / 255, c[2] / 255));
  const st = []; for (let i = 0; i < MAXSTOPS; i++) { const t = i / (MAXSTOPS - 1); st.push({ t, c: hx[Math.round(t * 255)] }); }
  setPalette(st, 'Custom', hx);
  openMaps.clear(); openMaps.add(0);
  if (editor) { editor.select(0); editor.invalidate(); }
  clearPour(); simT = 0;
  renderMaps(); renderFlameInfo(); syncUI(); persist();
  const notes = [];
  if (info.xforms.length > MAXMAPS) notes.push(`the force field uses the first ${MAXMAPS} of ${info.xforms.length} transforms`);
  if (info.layers > 1) notes.push(`${info.layers} layers pour, the first is editable`);
  if (info.warnings.length) notes.push(info.warnings.length + ' unsupported item' + (info.warnings.length > 1 ? 's' : ''));
  toast('Flame “' + P.ifs.flameName + '”' + (notes.length ? ' — ' + notes.join('; ') : ''), notes.length ? 5000 : 2500);
  return true;
}
function renderFlameInfo() {
  const box = $('flameInfo'), f = P.ifs.flameXml;
  box.hidden = !f;
  if (!f) return;
  const fl = flame.info;
  $('flameName').textContent = P.ifs.flameName || 'flame';
  $('flameMeta').textContent = fl ? `${fl.xforms.length} transforms${fl.finals ? ' + ' + fl.finals + ' final' : ''}${fl.is3D ? ' · 3D camera' : ''}${fl.warnings.length ? ' · not supported: ' + fl.warnings.slice(0, 3).join(', ') : ''}` : 'loading the flame engine…';
  const sel = $('flamePick');
  sel.hidden = !flameFiles;
  if (flameFiles) {
    sel.innerHTML = '';
    flameFiles.forEach((n, i) => { const o = document.createElement('option'); o.value = i; o.textContent = (i + 1) + '. ' + (n || 'unnamed'); sel.append(o); });
    sel.value = P.ifs.flameIndex || 0;
  }
}
async function openFlameFile(file) {
  const text = await file.text();
  return openFlame(text, file.name.replace(/\.(flame|xml)$/i, ''));
}

// scene keys reset to their defaults first, so every scene looks the same however you got there
const SCENE_KEYS = ['speed', 'seed', 'seedPts', 'seedKeep', 'contrast', 'ifsForce', 'ifsSwirl', 'ifsSharp', 'wind', 'feedback',
  'fractalPaint', 'seedSil', 'gnarl', 'gnarlScale', 'gnarlA', 'gnarlB', 'gnarlFlow', 'gnarlInner', 'gnarlOuter', 'gnarlLayout', 'gnarlC', 'gnarlAngle', 'gnarlPetals', 'gnarlOct', 'gnarlLac', 'gnarlWob', 'turb', 'turbScale', 'turbSpeed', 'curl', 'velKeep', 'paintKeep', 'bleed',
  'medium', 'ground', 'hide', 'glow', 'exposure', 'bump', 'gloss', 'light', 'grain', 'weave'];
function runScene(name) {
  const sc = SCENES[name]; if (!sc) return;
  for (const k of SCENE_KEYS) P[k] = DEFAULTS[k];
  Object.assign(P, sc.set);
  setPalette(PALETTES[sc.pal], sc.pal);
  setIfs(Object.assign(makeIfs(sc.ifs), sc.ifsOver || {}), sc.ifs);
  clearBoard(); syncUI(); persist();
  toast(name);
}
function surprise() {
  const R = Math.random;
  setPalette(randomPalette(), 'Custom');
  setIfs(Object.assign(makeIfs('Sierpinski'), randomIfs(), { drift: 0.1 + R() * 0.5 }), 'Random');
  const dark = R() < 0.65;
  Object.assign(P, {
    medium: dark ? (R() < 0.7 ? 0 : 2) : 1, ground: dark ? rgb2hex(R() * 0.06, R() * 0.06, 0.03 + R() * 0.08) : rgb2hex(0.9 + R() * 0.08, 0.88 + R() * 0.08, 0.82 + R() * 0.1),
    seed: 0.8 + R() * 0.8, ifsForce: R() * 1.0, ifsSwirl: R() * 2 - 1, wind: R() * 1, feedback: R() < 0.3 ? R() * 0.8 : 0,
    gnarl: R() < 0.4 ? R() * 1.2 : 0, ...randomGnarl(),
    turb: R() * 0.5, curl: 2 + R() * 30,
  });
  clearBoard(); syncUI(); persist();
}
function spatter() {
  const T = fluid.T, R = Math.random, pts = [];
  const n = P.starN | 0;
  for (let i = 0; i < n; i++) {
    const big = R() < 0.06;
    pts.push([R(), R(), (big ? 0.01 : 0.0025) + 0.008 * Math.pow(R(), 4), (big ? 2.5 : 0.8) + 2 * R() * R()]);
  }
  fluid.splat(pts, rgb2od(hex2rgb(P.starColor)));
}
async function paintFromFile(file) {
  const bmp = await createImageBitmap(file);
  fluid.paintImage(bmp, 1, 1.4);
  if (bmp.close) bmp.close();
  // only the image: the fractal stops pouring / folding paint in (its forces still stir the image)
  if (P.fractalPaint) { P.fractalPaint = false; clearPour(); syncUI(); persist(); }
  toast('Image laid as wet paint — fractal paint is off (Layers), the IFS only stirs it', 4200);
}
function boardCanvas(scale) {
  const px = fluid.exportPixels(scale, look());
  const c = document.createElement('canvas'); c.width = px.width; c.height = px.height;
  c.getContext('2d').putImageData(new ImageData(px.data, px.width, px.height), 0, 0);
  return c;
}
// Auto levels: put the darkest 0.5 % at black and the brightest 0.5 % at white (measured ungraded)
function autoLevels() {
  const px = fluid.exportPixels(Math.min(1, 256 / Math.max(fluid.T.yw, fluid.T.yh)), Object.assign(look(), { contrast: 1, saturation: 1, black: 0, white: 1 }));
  const hist = new Uint32Array(256), d = px.data;
  for (let i = 0; i < d.length; i += 4) hist[Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])]++;
  const n = d.length / 4, pick = (q) => { let acc = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= q * n) return v / 255; } return 1; };
  const lo = pick(0.005), hi = pick(0.995);
  P.black = Math.min(0.5, lo); P.white = Math.max(P.black + 0.1, Math.max(0.5, hi));
  syncUI(); persist();
  toast(`Levels ${Math.round(P.black * 255)}–${Math.round(P.white * 255)}`);
}
// for the snicker-kit glue (ui/kit-glue.js): paint size and a render at a whole-number scale
// ── looks: what Undo, the galleries and the mutation grid work with ──
// Every setting that shapes the painting. A flame's file is long, so it is kept once and looks carry its number.
const NOT_LOOK = new Set(['res', 'shape', 'speed', 'iters', 'tool', 'toolSize', 'toolStrength', 'brushColor', 'pngScale', 'recFmt', 'recFps', 'mbps', 'startClean', 'silMode', 'silAmount', 'brushSil', 'heat', 'thrCount', 'showSil', 'showHeat', 'bg']);
const LOOK_KEYS = Object.keys(DEFAULTS).filter(k => !NOT_LOOK.has(k)), flameFilesSeen = [];
function lookNow() {
  const l = {}; for (const k of LOOK_KEYS) l[k] = P[k];
  const x = l.ifs.flameXml;
  if (x) { let i = flameFilesSeen.indexOf(x); if (i < 0) i = flameFilesSeen.push(x) - 1; l.ifs = Object.assign({}, l.ifs, { flameXml: '#' + i }); }
  return clone(l);
}
// how: 'clear' starts on a clean board, 'over' lets the old paint dissolve into it, 'keep' leaves the paint alone
function applyLook(l, how) {
  const q = clone(l); if (q.ifs.flameXml) q.ifs.flameXml = flameFilesSeen[+q.ifs.flameXml.slice(1)];
  const same = JSON.stringify(q.ifs) === JSON.stringify(P.ifs);
  Object.assign(P, q); palVer++; if (!same) { openMaps.clear(); openMaps.add(0); if (editor) editor.sel = 0; }
  updateLut(); renderPalette(); renderMaps(); renderFlameInfo(); syncUI(); persist();
  if (how === 'clear') { clearBoard(); simT = 0; } else if (how === 'over') { if (!same) clearPour(); if (P.fractalPaint) { dissolve = 1.1; fluid.T.TH.forEach(o => fluid.clearTarget(o)); } }
}
let commitT = 0;
function commitNow() { clearTimeout(commitT); if (window.__kit) window.__kit.commit(); }
function commitSoon() { clearTimeout(commitT); commitT = setTimeout(commitNow, 350); }
const baseLook = () => { const l = {}; for (const k of LOOK_KEYS) l[k] = DEFAULTS[k]; return clone(l); };
function sceneLook(name) {
  const sc = SCENES[name], l = Object.assign(baseLook(), sc.set, { palette: PALETTES[sc.pal], palName: sc.pal, paletteExact: null, ifsName: sc.ifs });
  l.ifs = Object.assign(makeIfs(sc.ifs), sc.ifsOver || {}, { zoomMul: 1, fitted: true }); fit(l.ifs, aspect());
  return clone(l);
}
// A small painting of any look: its own little fluid, run for a few seconds of paint, off to the side.
let mini = null;
async function paintSmall(l, w, h, secs) {
  if (!mini) {
    const cv = document.createElement('canvas'), g = cv.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: false }); if (!g) throw new Error('no second drawing surface');
    mini = { F: new Fluid(g), busy: Promise.resolve() };
  }
  const run = async () => {
    const F = mini.F, k = Math.max(1, 150 / Math.min(w, h)), W = Math.round(w * k), H = Math.round(h * k), T0 = F.T, c = Math.min(1, 160 / Math.max(W / 2, H / 2));
    if (!T0 || T0.yw !== W || T0.yh !== H) F.setup(W, H, false, Math.max(16, Math.round(W / 2 * c)), Math.max(16, Math.round(H / 2 * c))); else F.clearAll();
    F.time = 0;
    const T = F.T, H1 = new Hist(T.cw, T.ch), L = makeLut(256, l), v = ifsView(l.ifs), isFlame = !!l.ifs.flameXml, n = Math.round(Math.min(l.seedPts * 1000, W * H * 0.5)), buf = new Float32Array(n * 3), dt = 1 / 30, steps = Math.round(secs / dt);
    F.setLut(L);
    const s = Object.assign({}, P, l, { iters: 12, cells: {}, threads: null });
    for (let i = 0; i < steps; i++) {
      const maps = animate(l.ifs, i * dt), b = isFlame && flame.info ? flame.take() : null;
      const m = isFlame ? (b ? H1.runPoints(b.pts, Math.min(n, b.n), v, l.seedKeep, buf) : 0) : H1.run(maps, v, n, l.seedKeep, null, buf);
      H1.pack(L, l.contrast);
      if (F.gpuPour) F.pour(buf, m, l.seedKeep, 0.8 * H1.maxC * T.cw * T.ch / (T.yw * T.yh), l.contrast); else F.uploadEmitter(H1.A);
      F.uploadWind(H1.B); F.step(dt, s, uniforms(maps), v, null);
      if (i % 12 === 11) await new Promise(r => setTimeout(r));
    }
    const px = F.exportPixels(1, Object.assign(look(null, Object.assign({}, P, l)), { threads: false })), a = document.createElement('canvas'); a.width = px.width; a.height = px.height;
    a.getContext('2d').putImageData(new ImageData(px.data, px.width, px.height), 0, 0);
    if (W === w && H === h) return a;
    const o = document.createElement('canvas'); o.width = w; o.height = h; const g = o.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(a, 0, 0, w, h); return o;
  };
  const job = mini.busy.then(run, run); mini.busy = job.catch(() => {}); return job;
}
function makePic() {
  const app = {
    version: VERSION, stage: $('view'), toast: m => toast(m), ready: () => !!fluid && !editing, aspect: () => aspect(),
    looks: () => [['', Object.keys(SCENES).map(n => ({ key: n, name: n }))]],
    pick(k) { commitNow(); applyLook(sceneLook(k), 'clear'); if (paused) window.__setPaused(false); commitNow(); },
    state: lookNow,
    adopt({ fresh, ...l }) { commitNow(); applyLook(l, fresh ? 'clear' : 'over'); if (paused) window.__setPaused(false); commitNow(); },
    draw: (l, w, h) => paintSmall(l, w, h, w < 150 ? 1.6 : 2.6),
    breed: (l, s) => breedLook(l, s, aspect()), surprise: () => Object.assign(surpriseLook(baseLook(), Object.keys(SCENES).map(n => () => sceneLook(n)), aspect()), { fresh: true }),
    moved: viewMoved, resetView: fitView, playing: () => !paused, toggle: () => window.__setPaused(!paused),
    colors: () => [['', Object.keys(PALETTES).map(n => ({ key: n, name: n }))], ['', [{ key: '', name: '🎲 Random colors' }]]], color: () => P.palName,
    pickColor(k) { commitNow(); if (k) { setPalette(PALETTES[k], k); onPaper(P); syncUI(); } else setPalette(randomPalette(), 'Custom'); clearPour(); if (P.fractalPaint) dissolve = 1.1; if (paused) window.__setPaused(false); commitNow(); },
  };
  const p = new OnPicture(app), evolve = p.evolve.bind(p);
  // an image lies on the board: Evolve only stirs it another way
  p.evolve = () => { if (P.fractalPaint) return evolve(); commitNow(); applyLook(Object.assign(breedLook(lookNow(), 0.5, aspect()), { fractalPaint: false }), 'keep'); commitNow(); };
  return p;
}
let shownOnce = false;
window.nepheleKit = { get pic() { return pic; }, state: { get: lookNow, set: (o) => applyLook(o, 'over') },
  shown() {   // the setup changed: use a tool that shows, don't leave the triangles open without their button, fit the board
    const kit = window.__kit, ok = (t) => kit.itemShown('tool.' + t);
    if (!ok(P.tool)) { const t = [...document.querySelectorAll('#tools button')].map(b => b.dataset.tool).find(ok); if (t) { setTool(t); updateHint(); } }
    if (editing && !kit.itemShown('top.flame')) startFlame();
    if (!shownOnce || !viewMoved()) requestAnimationFrame(fitView); shownOnce = true;
  },
  // tools/thumbs.py: the pictures of the looks and the palettes
  pictures: () => Object.keys(SCENES).map(n => [n, '', fileOf(n)]).concat(Object.keys(PALETTES).map(n => ['Orion glow', n, 'colors-' + fileOf(n)])),
  picture(name, pal) { const l = sceneLook(name); if (pal) { l.palette = PALETTES[pal]; onPaper(l); } fit(l.ifs, 1.6); return paintSmall(l, 480, 300, 5); },
  size: () => (fluid && fluid.T ? [fluid.T.yw, fluid.T.yh] : null), render: (scale) => boardCanvas(scale) };
function boardBlob(scale) { return new Promise(res => boardCanvas(scale).toBlob(res, 'image/png')); }
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function savePng() {
  try { download(await boardBlob(+P.pngScale), 'nephele.png'); } catch (e) { toast('PNG failed: ' + e.message); }
}
async function toggleRec() {
  if (rec && rec.active) {
    try {
      const blob = await rec.stop();
      if (blob) download(blob, 'nephele.' + (P.recFmt === 'mp4' ? 'mp4' : 'webm'));
    } catch (e) { toast('Recording failed: ' + e.message); }
    recUI(false);
    return;
  }
  try {
    rec = new Recorder(canvas);
    await rec.start(P.recFmt, +P.recFps, P.mbps);
    recUI(true);
  } catch (e) { toast(e.message); recUI(false); }
}
function recUI(on) {
  for (const id of ['bRec', 'bRec2']) { $(id).classList.toggle('recording', on); $(id).textContent = on ? '■ Stop' : (id === 'bRec' ? '● Rec' : '● Record'); }
  $('recbadge').hidden = !on;
}

// ── UI ──
function fmt(v, step) {
  const d = step >= 1 ? 0 : Math.min(4, Math.max(0, Math.ceil(-Math.log10(step))));
  return (+v).toFixed(d);
}
function bindRange(inp, get, set) {
  const out = inp.parentElement.querySelector('output');
  const show = () => { if (out) out.textContent = fmt(inp.value, +inp.step || 0.01); };
  inp.value = get(); show();
  inp.addEventListener('input', () => { set(+inp.value); show(); persist(); });
  inp._sync = () => { inp.value = get(); show(); };
}
// every bound control, found once: snicker-kit moves them out of #panel
const CTLS = [...document.querySelectorAll('#panel [data-k]')];
function syncUI() {
  for (const el of CTLS) {
    if (el.type === 'checkbox') el.checked = !!getK(el.dataset.k);
    else if (el.tagName === 'SELECT') el.value = String(getK(el.dataset.k));
    else if (el._sync) el._sync();
  }
  $('medium').value = String(P.medium); $('ground').value = P.ground; $('bgColor').value = P.bg;
  $('shape').value = P.shape; $('res').value = String(P.res);
  $('pngScale').value = String(P.pngScale); $('recFmt').value = P.recFmt; $('recFps').value = String(P.recFps);
  $('brushColor').value = P.brushColor; $('starColor').value = P.starColor;
  $('silMode').value = P.silMode; $('revealColor').value = P.revealColor; $('thrColor').value = P.thrColor;
  $('ifsSel').value = IFS_PRESETS[P.ifsName] ? P.ifsName : '';
  setTool(P.tool);
  updateHint();
  gnarlPreview();
}
function updateHint() {
  const coarse = matchMedia('(pointer: coarse)').matches;
  if (editing) {
    $('hint').textContent = coarse ? 'drag corners or inside a triangle · drag empty space: pan · pinch: zoom · then ▶ Start'
      : 'drag corners or inside · right-drag: rotate · wheel on the selected triangle: scale · then ▶ Start';
    return;
  }
  const what = { paint: 'paint', push: 'push the fluid', swirl: 'stir a vortex', move: 'move the attractor', silicone: 'drop silicone', heat: 'heat gun (cells bloom on silicone)' }[P.tool];
  $('hint').textContent = coarse ? `drag: ${what} · pinch: zoom · two fingers: pan · double-tap: fit`
    : `drag: ${what} · wheel: zoom · right-drag: pan · double-click: fit`;
}

function renderPalette() {
  const c = $('palStrip'), g = c.getContext('2d');
  const L = makeLut(c.width);
  for (let x = 0; x < c.width; x++) { const k = L[x]; g.fillStyle = rgb2hex(k[0], k[1], k[2]); g.fillRect(x, 0, 1, c.height); }
  const box = $('stops'); box.innerHTML = '';
  box.classList.toggle('many', P.palette.length > 10);
  P.palette.forEach((s, i) => {
    const inp = document.createElement('input'); inp.type = 'color'; inp.value = s.c; inp.title = 'Stop ' + (i + 1);
    inp.title = 'Stop ' + (i + 1) + ' at ' + Math.round(s.t * 100) + '%';
    inp.addEventListener('input', () => { P.palette[i].c = inp.value; P.palName = 'Custom'; P.paletteExact = null; palVer++; $('palSel').value = 'Custom'; updateLut(); renderPaletteStrip(); renderMapSwatches(); persist(); });
    box.append(inp);
  });
  const add = document.createElement('button'); add.type = 'button'; add.textContent = '＋'; add.title = 'Add a stop';
  add.disabled = P.palette.length >= MAXSTOPS;
  add.addEventListener('click', () => {
    if (P.palette.length >= MAXSTOPS) return;
    // a new stop where the stops miss the gradient most (exact Iris gradient if there is one): nothing visible changes
    setPalette(addStop(P.palette, P.paletteExact ? makeLut() : null), P.palName, P.paletteExact); $('palSel').value = PALETTES[P.palName] ? P.palName : 'Custom';
  });
  const rem = document.createElement('button'); rem.type = 'button'; rem.textContent = '−'; rem.title = 'Remove a stop';
  rem.disabled = P.palette.length <= 2;
  rem.addEventListener('click', () => {
    if (P.palette.length <= 2) return;
    setPalette(removeStop(P.palette), 'Custom'); $('palSel').value = 'Custom';   // drops the stop that matters least
  });
  box.append(add, rem);
  $('palSel').value = PALETTES[P.palName] ? P.palName : 'Custom';
}
function renderPaletteStrip() {
  const c = $('palStrip'), g = c.getContext('2d');
  const L = makeLut(c.width);
  for (let x = 0; x < c.width; x++) { const k = L[x]; g.fillStyle = rgb2hex(k[0], k[1], k[2]); g.fillRect(x, 0, 1, c.height); }
}
function lutHex(t) { const k = lut[Math.max(0, Math.min(255, Math.round(t * 255)))]; return rgb2hex(k[0], k[1], k[2]); }
function renderMapSwatches() { document.querySelectorAll('#maps .map').forEach((el, i) => { const m = P.ifs.maps[i]; if (m) el.querySelector('.sw').style.background = lutHex(m.col); }); }

const MAPCTL = [
  ['w', 'Weight', 0.01, 3, 0.01], ['col', 'Colour', 0, 1, 0.01],
  ['x', 'x', -2.5, 2.5, 0.01], ['y', 'y', -2.5, 2.5, 0.01],
  ['s', 'Scale', 0.02, 1.2, 0.005], ['asp', 'Aspect', 0.1, 5, 0.01],
  ['rot', 'Rotate', -180, 180, 0.5], ['shear', 'Shear', -1.5, 1.5, 0.01],
  ['vw', 'Variation amount', 0, 1, 0.01],
];
const openMaps = new Set([0]);
function renderMaps() {
  const box = $('maps'); box.innerHTML = '';
  P.ifs.maps.forEach((m, i) => {
    const card = document.createElement('div'); card.className = 'map' + (openMaps.has(i) ? '' : ' closed') + (editor && i === editor.sel ? ' sel' : '');
    card.addEventListener('pointerdown', () => { if (editor && editor.sel !== i) { editor.sel = i; document.querySelectorAll('#maps .map').forEach((c, j) => c.classList.toggle('sel', j === i)); } });
    const head = document.createElement('div'); head.className = 'mh';
    const sw = document.createElement('span'); sw.className = 'sw'; sw.style.background = lutHex(m.col);
    const title = document.createElement('b'); title.textContent = 'Transform ' + (i + 1); title.style.color = TRI_COLORS[i % TRI_COLORS.length];
    const vsel = document.createElement('select'); vsel.title = 'Variation (applied after the affine part)';
    for (const v of VARIATIONS) { const o = document.createElement('option'); o.value = v; o.textContent = v; vsel.append(o); }
    vsel.value = m.v;
    vsel.addEventListener('change', () => { m.v = vsel.value; if (m.v !== 'linear' && m.vw === 0) { m.vw = 0.5; renderMaps(); } P.ifsName = 'Custom'; persist(); });
    const flip = document.createElement('button'); flip.type = 'button'; flip.textContent = '⇅'; flip.title = 'Flip (mirror the map)';
    flip.classList.toggle('on', !!m.flip);
    flip.addEventListener('click', () => { m.flip = !m.flip; flip.classList.toggle('on', m.flip); persist(); });
    const tog = document.createElement('button'); tog.type = 'button'; tog.textContent = openMaps.has(i) ? '▾' : '▸'; tog.title = 'Show / hide the controls';
    tog.addEventListener('click', () => { if (openMaps.has(i)) openMaps.delete(i); else openMaps.add(i); renderMaps(); });
    const del = document.createElement('button'); del.type = 'button'; del.textContent = '✕'; del.title = 'Remove this map';
    del.disabled = P.ifs.maps.length <= 1;
    del.addEventListener('click', () => { P.ifs.maps.splice(i, 1); openMaps.clear(); openMaps.add(0); if (editor) editor.sel = Math.min(editor.sel, P.ifs.maps.length - 1); P.ifsName = 'Custom'; renderMaps(); persist(); });
    head.append(sw, title, vsel, flip, tog, del);
    const grid = document.createElement('div'); grid.className = 'mg';
    for (const [k, label, mn, mx, st] of MAPCTL) {
      const ctl = document.createElement('div'); ctl.className = 'ctl';
      const lab = document.createElement('label'); lab.textContent = label;
      const inp = document.createElement('input'); inp.type = 'range'; inp.min = mn; inp.max = mx; inp.step = st;
      const out = document.createElement('output');
      ctl.append(lab, inp, out); grid.append(ctl);
      bindRange(inp, () => m[k], (v) => { m[k] = v; P.ifsName = 'Custom'; if (k === 'col') sw.style.background = lutHex(v); });
    }
    card.append(head);
    if (P.ifs.flameXml) {
      const fv = document.createElement('div'); fv.className = 'fv';
      fv.textContent = m.fi != null && m.fi >= 0 ? 'Pours with: ' + (m.fv || 'linear') : 'New transform: pours as linear';
      fv.title = 'The flame variations of this transform (Campfire draws the paint). The menu sets the variation the force field and feedback use.';
      card.append(fv);
    }
    card.append(grid); box.append(card);
  });
}

function buildUI() {
  $('ver').textContent = 'v' + VERSION;
  document.querySelectorAll('.vv').forEach(e => { e.textContent = VERSION; });
  // scenes
  for (const name of Object.keys(SCENES)) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = name;
    b.addEventListener('click', () => runScene(name));
    $('scenes').append(b);
  }
  // gnarl options (filled before the generic binding reads them)
  const fill = (id, names) => { const s = $(id); names.forEach((n, i) => { const o = document.createElement('option'); o.value = String(i); o.textContent = n; s.append(o); }); };
  fill('gnarlInner', INNER); fill('gnarlOuter', OUTER); fill('gnarlLayout', LAYOUT);
  let gpT = 0;
  const gp = () => { cancelAnimationFrame(gpT); gpT = requestAnimationFrame(gnarlPreview); };
  $('gnarlBox').addEventListener('input', gp);
  $('gnarlBox').addEventListener('change', gp);
  $('bGnarlRand').addEventListener('click', () => { Object.assign(P, randomGnarl()); if (!P.gnarl) P.gnarl = 0.8; syncUI(); persist(); });
  $('bGnarlReset').addEventListener('click', () => { for (const k of SCENE_KEYS) if (k.startsWith('gnarl') && k !== 'gnarl') P[k] = DEFAULTS[k]; syncUI(); persist(); });
  // generic ranges / checkboxes / selects
  for (const el of CTLS) {
    const k = el.dataset.k;
    if (el.type === 'checkbox') {
      el.checked = !!getK(k);
      el.addEventListener('change', () => { setK(k, el.checked); persist(); });
    } else if (el.tagName === 'SELECT') {
      el.addEventListener('change', () => { setK(k, +el.value); persist(); });
    } else bindRange(el, () => getK(k), (v) => setK(k, v));
  }
  // IFS
  const isel = $('ifsSel');
  const blank = document.createElement('option'); blank.value = ''; blank.textContent = '— custom —'; isel.append(blank);
  for (const n of Object.keys(IFS_PRESETS)) { const o = document.createElement('option'); o.value = n; o.textContent = n; isel.append(o); }
  isel.addEventListener('change', () => { if (isel.value) setIfs(makeIfs(isel.value), isel.value); });
  $('bIfsRand').addEventListener('click', () => setIfs(Object.assign(makeIfs('Sierpinski'), randomIfs()), 'Random'));
  $('bIfsMut').addEventListener('click', () => { mutate(P.ifs); P.ifsName = 'Custom'; renderMaps(); syncUI(); persist(); });
  $('bIfsFit').addEventListener('click', () => { P.ifs.zoomMul = 1; refit(); syncUI(); });
  $('bFlameOpen').addEventListener('click', () => $('flameFile').click());
  $('flameFile').addEventListener('change', async () => {
    const f = $('flameFile').files[0]; $('flameFile').value = '';
    if (f) await openFlameFile(f);
  });
  $('flamePick').addEventListener('change', () => openFlame(P.ifs.flameXml, '', +$('flamePick').value));
  $('bFlameLeave').addEventListener('click', () => { setIfs(makeIfs('Sierpinski'), 'Sierpinski'); toast('Back to a plain IFS'); });
  // flame editor
  $('bEdit').addEventListener('click', () => (editing ? startFlame() : enterEdit()));
  $('bBuild').addEventListener('click', enterEdit);
  $('bBuildNew').addEventListener('click', () => { enterEdit(); newFlame(); });
  $('eNew').addEventListener('click', newFlame);
  $('eAdd').addEventListener('click', () => addTriangle(false));
  $('eDup').addEventListener('click', () => addTriangle(true));
  $('eDel').addEventListener('click', deleteTriangle);
  $('eFit').addEventListener('click', () => { P.ifs.zoomMul = 1; refit(); syncUI(); editor.invalidate(); });
  $('eStart').addEventListener('click', startFlame);
  for (const b of document.querySelectorAll('#triMode button')) b.addEventListener('click', () => setTriMode(b.dataset.m));
  $('bAddMap').addEventListener('click', () => {
    if (P.ifs.maps.length >= maxMaps()) { toast(maxMaps() + ' maps is the limit'); return; }
    P.ifs.maps.push(defaultMap(P.ifs.maps.length)); openMaps.add(P.ifs.maps.length - 1); P.ifsName = 'Custom'; renderMaps(); persist();
  });
  // palette
  const psel = $('palSel');
  for (const n of [...Object.keys(PALETTES), 'Custom']) { const o = document.createElement('option'); o.value = n; o.textContent = n; psel.append(o); }
  psel.addEventListener('change', () => { if (PALETTES[psel.value]) setPalette(PALETTES[psel.value], psel.value); });
  $('bPalRand').addEventListener('click', () => setPalette(randomPalette(), 'Custom'));
  $('palStrip').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    P.brushColor = lutHex((e.clientX - r.left) / r.width); $('brushColor').value = P.brushColor; persist();
    if (P.tool !== 'paint') setTool('paint');
    toast('Brush colour picked');
  });
  if (window.SnickerGradients) {
    const [pick, rnd] = window.SnickerGradients.buttons({
      title: 'Palette from a gradient',
      onPick: (rec0) => {
        // every colour: Iris's exact 256-colour gradient drives the painting; up to 32 editable stops reproduce it
        const G = window.SnickerGradients;
        const st = G.stops(rec0, MAXSTOPS).map(s => ({ t: s.t, c: s.c }));
        const exact = G.rgb(rec0, 256).map(k => rgb2hex(k[0] / 255, k[1] / 255, k[2] / 255));
        setPalette(st, 'Custom', exact);
        toast('Palette from “' + (rec0.name || 'gradient') + '”');
      },
    });
    const lab = document.createElement('label'); lab.textContent = 'Gradient';
    $('irisRow').append(lab, pick, rnd);
  } else $('irisRow').remove();
  $('brushColor').addEventListener('input', () => { P.brushColor = $('brushColor').value; persist(); });
  $('starColor').addEventListener('input', () => { P.starColor = $('starColor').value; persist(); });
  // look
  $('medium').addEventListener('change', () => { P.medium = +$('medium').value; persist(); });
  $('ground').addEventListener('input', () => { P.ground = $('ground').value; persist(); });
  $('bgColor').addEventListener('input', () => { P.bg = $('bgColor').value; persist(); });
  $('shape').addEventListener('change', () => { P.shape = $('shape').value; persist(); });
  $('res').addEventListener('change', () => { P.res = +$('res').value; persist(); });
  $('bApplyRes').addEventListener('click', () => {
    const [w, h] = dims(), T = fluid.T;
    const sameShape = Math.abs(w / h - T.yw / T.yh) < 1e-3;
    P.ifs.fitted = sameShape;
    allocate(sameShape);
    toast(w + '×' + h + (sameShape ? ' — painting kept' : ''));
  });
  // tools
  for (const b of document.querySelectorAll('#tools button')) b.addEventListener('click', () => { setTool(b.dataset.tool); updateHint(); });
  // top bar
  const pauseBtn = $('bPause');
  const setPaused = (v) => { paused = v; pauseBtn.textContent = v ? '▶ Play' : '⏸ Pause'; pauseBtn.classList.toggle('on', v); };
  pauseBtn.addEventListener('click', () => (editing ? startFlame() : setPaused(!paused)));
  // a clean board brings the fractal paint back (it is switched off while an image is on the board)
  const clearAll = () => { clearBoard(); if (!P.fractalPaint) { P.fractalPaint = true; syncUI(); persist(); } };
  $('bClear').addEventListener('click', clearAll);
  $('bCalm').addEventListener('click', () => { fluid.calm(); toast('Calm'); });
  $('bSurprise').addEventListener('click', surprise);
  $('bSurprise2').addEventListener('click', surprise);
  $('bStars').addEventListener('click', spatter);
  $('bStars2').addEventListener('click', spatter);
  $('bPng').addEventListener('click', savePng);
  $('bPng2').addEventListener('click', savePng);
  $('bRec').addEventListener('click', toggleRec);
  $('bRec2').addEventListener('click', toggleRec);
  const resetAll = () => {
    P = clone(DEFAULTS);
    P.ifs = Object.assign(makeIfs(P.ifsName), { zoomMul: 1, fitted: false });
    updateLut();
    allocate(false); renderPalette(); renderMaps(); syncUI(); persist();
    runScene('Orion glow');
  };
  $('bReset').addEventListener('click', resetAll);
  $('bReset2').addEventListener('click', resetAll);
  $('bFit').addEventListener('click', fitView);
  $('bAutoLevels').addEventListener('click', autoLevels);
  // cells
  $('silMode').addEventListener('change', () => { P.silMode = $('silMode').value; persist(); });
  $('thrColor').addEventListener('input', () => { P.thrColor = $('thrColor').value; persist(); });
  if (!fluid.threadsOk) { $('thrNote').textContent = 'Pigment threads need vertex texture fetch, which this GPU lacks.'; }
  $('revealColor').addEventListener('input', () => { P.revealColor = $('revealColor').value; persist(); });
  $('bToolSil').addEventListener('click', () => { setTool('silicone'); updateHint(); });
  $('bToolHeat').addEventListener('click', () => { setTool('heat'); updateHint(); });
  $('bGradeReset').addEventListener('click', () => { for (const k of ['contrast2', 'saturation', 'black', 'white']) P[k] = DEFAULTS[k]; syncUI(); persist(); });
  // export settings
  $('pngScale').addEventListener('change', () => { P.pngScale = +$('pngScale').value; persist(); });
  $('recFmt').addEventListener('change', () => { P.recFmt = $('recFmt').value; persist(); });
  $('recFps').addEventListener('change', () => { P.recFps = +$('recFps').value; persist(); });
  const sup = recordingSupport();
  $('recNote').textContent = 'This browser: MP4 ' + (sup.mp4 ? '✓' : '✗') + ' · WebM ' + (sup.webm ? '✓' : '✗') + '.';
  if (!sup.mp4 && sup.webm) { P.recFmt = 'webm'; $('recFmt').value = 'webm'; }
  $('bImg').addEventListener('click', () => $('imgFile').click());
  $('imgFile').addEventListener('change', async () => {
    const f = $('imgFile').files[0]; $('imgFile').value = '';
    if (f) { try { await paintFromFile(f); } catch (e) { toast('Could not read that image: ' + e.message); } }
  });
  $('bSaveSet').addEventListener('click', () => download(new Blob([JSON.stringify(Object.assign({ app: 'Nephele', version: VERSION }, P), null, 1)], { type: 'application/json' }), 'nephele-settings.json'));
  $('bLoadSet').addEventListener('click', () => $('setFile').click());
  $('setFile').addEventListener('change', async () => {
    const f = $('setFile').files[0]; $('setFile').value = '';
    if (!f) return;
    try {
      const s = JSON.parse(await f.text());
      if (!s || s.app !== 'Nephele') throw new Error('x');
      for (const k of Object.keys(DEFAULTS)) if (k in s) P[k] = s[k];
      updateLut();
      P.ifs.fitted = true;
      allocate(false); renderPalette(); renderMaps(); syncUI(); persist();
      toast('Settings loaded');
    } catch (e) { toast('Not a Nephele settings file'); }
  });
  // shelf
  if (window.SnickerShelf) {
    const shelf = window.SnickerShelf.mount({
      app: 'Nephele', button: $('bShelf'),
      getImage: () => boardBlob(1),
      getMeta: () => ({ name: 'nephele.png' }),
      onImage: (file) => paintFromFile(file),
      onFlame: (xml, item) => openFlame(xml, item && item.name),
    });
    $('bShelf2').addEventListener('click', () => shelf.open());
  } else {
    $('bShelf').addEventListener('click', () => toast('The shared shelf loads from snicker02.github.io — not reachable right now'));
    $('bShelf2').addEventListener('click', () => $('bShelf').click());
  }
  // drop a .flame (or an image) onto the page
  window.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', async (e) => {
    const f = e.dataTransfer && e.dataTransfer.files[0];
    if (!f) return;
    e.preventDefault();
    if (/\.(flame|xml)$/i.test(f.name) || f.type === 'application/x-jwildfire-flame') await openFlameFile(f);
    else if (/^image\//.test(f.type)) { try { await paintFromFile(f); } catch (err) { toast('Could not read that image: ' + err.message); } }
  });
  // canvas
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('pointerleave', () => { hover = null; });
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('dblclick', (e) => { e.preventDefault(); if (performance.now() - lastDouble > 400) { lastDouble = performance.now(); fitView(); } });
  // keyboard
  window.addEventListener('keydown', (e) => {
    const tg = e.target;
    if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'SELECT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (editing && (k === 'enter')) { e.preventDefault(); startFlame(); return; }
    if (editing && (k === 'delete' || k === 'backspace')) { e.preventDefault(); deleteTriangle(); return; }
    if (k === 'e') { if (editing) startFlame(); else enterEdit(); return; }
    if (k === ' ') { e.preventDefault(); if (editing) startFlame(); else setPaused(!paused); }
    else if (k === 'c') $('bClear').click();
    else if (k === 'v') fluid.calm();
    else if (k === 's') surprise();
    else if (k === 'x') spatter();
    else if (k === 'p') savePng();
    else if (k === 'f') fitView();
    else if (!editing && k >= '1' && k <= '6') { setTool(['paint', 'push', 'swirl', 'move', 'silicone', 'heat'][+k - 1]); updateHint(); }
  });
  window.__setPaused = setPaused;
}

// ── loop ──
let pic = null, dissolve = 0;   // dissolve: seconds left in which the old paint fades quickly, so a changed look takes over
let last = performance.now(), fpsN = 0, fpsT = 0, fps = 0, editSig = '', ptsBuf = null;
function frame(now) {
  requestAnimationFrame(frame);
  sizeCanvas();
  const dtReal = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now;
  if (pic && pic.open()) return;   // nothing flows behind the pictures
  if (!paused && !editing) {
    const dt = Math.min(1 / 30, dtReal) * P.speed;
    dissolve = Math.max(0, dissolve - dt);
    simT += dt;
    const maps = animate(P.ifs, simT);
    const v = ifsView();
    const npts = Math.round(P.seedPts * 1000);
    // a flame: Campfire's points (the newest batch; the last one again if the worker is behind)
    let fb = null;
    if (P.ifs.flameXml && flame.info) { flame.sync(maps); flame.run(true, npts); fb = flame.take(); }
    const fpts = fb ? fb.pts : null, fn = fb ? fb.n : 0, isFlame = !!P.ifs.flameXml;
    if (fluid.gpuPour) {
      if (!ptsBuf || ptsBuf.length < npts * 3) ptsBuf = new Float32Array(npts * 3);
      const n = isFlame ? (fpts ? hist.runPoints(fpts, fn, v, P.seedKeep, ptsBuf) : 0) : hist.run(maps, v, npts, P.seedKeep, null, ptsBuf);
      hist.pack(lut, P.contrast);
      // reference density per paint pixel: the densest coarse bin spread over its pixels (0.8: the same amount of
      // paint as the old coarse pour, measured)
      const T = fluid.T, cell = (T.yw * T.yh) / (T.cw * T.ch);
      fluid.pour(ptsBuf, n, P.seedKeep, 0.8 * hist.maxC / cell, P.contrast);
    } else {
      if (isFlame) { if (fpts) hist.runPoints(fpts, fn, v, P.seedKeep); } else hist.run(maps, v, npts, P.seedKeep);
      hist.pack(lut, P.contrast);
      fluid.uploadEmitter(hist.A);
    }
    fluid.uploadWind(hist.B);
    const U = uniforms(maps);
    // fractal paint off (an image on the board): no pour, no feedback, no silicone in the pour — forces still stir.
    // No fade either: "Paint stays" exists so the endless pour doesn't pile up; with nothing pouring it would only
    // eat the picture.
    const fp = !!P.fractalPaint;
    const cp = cellParams(); if (!fp) cp.seedSil = 0;
    const s = Object.assign({}, P, { iters: P.iters | 0, cells: cp, seed: fp ? P.seed : 0, feedback: fp ? P.feedback : 0, paintKeep: fp ? (dissolve > 0 ? 0.92 : P.paintKeep) : 1,
      threads: { on: P.thrOn, count: P.thrCount * 1024, amount: P.thrAmount, life: P.thrLife, mode: +P.thrMode, color: hex2rgb(P.thrColor), hide: P.hide } });
    const sub = dt > 0.022 ? 2 : 1;
    const tool = toolState();
    for (let i = 0; i < sub; i++) fluid.step(dt / sub, s, U, v, i === 0 || !tool ? tool : Object.assign({}, tool, { silPts: [] }));
    if (stroke) { stroke.vx *= 0.8; stroke.vy *= 0.8; }
  }
  // the flame engine follows the flame in P (settings loaded, reload, preset picked), and rests while paused
  if (flame.loading) { /* openFlame is waiting for it */ }
  else if (P.ifs.flameXml) { if (flame.xml !== P.ifs.flameXml) { flame.load(P.ifs.flameXml, P.ifs.flameIndex || 0).then(() => renderFlameInfo(), (e) => { if (e.message !== 'superseded') toast('Could not open the flame: ' + e.message, 4000); }); renderFlameInfo(); } }
  else if (flame.worker) { flame.stop(); flameFiles = null; renderFlameInfo(); }
  if (flame.worker && (paused && !editing)) flame.run(false);
  let cursor = null;
  const sp = stroke ? stroke.sp : hover;
  if (sp && P.tool !== 'move') { const T = fluid.T; cursor = [sp[0], sp[1], P.toolSize * Math.min(T.yw, T.yh) / 2, stroke ? 0.5 : 0.8]; }
  fluid.render(null, canvas.width, canvas.height, view, look(editing ? null : cursor), false);
  if (editing) {
    if (ov.width !== canvas.width || ov.height !== canvas.height) { ov.width = canvas.width; ov.height = canvas.height; }
    const sig = JSON.stringify([P.ifs.maps, P.ifs.sym, P.ifs.mirror, P.ifs.c, P.ifs.o, P.ifs.zoom, P.ifs.zoomMul, P.ifs.colorSpeed, P.palette, palVer]);
    if (sig !== editSig) { editSig = sig; editor.invalidate(); }
    editor.draw(ov.getContext('2d'));
  }
  if (rec && rec.active) { rec.onFrame(); $('rectime').textContent = Math.floor(rec.elapsed() / 60) + ':' + String(Math.floor(rec.elapsed() % 60)).padStart(2, '0'); }
  fpsN++; fpsT += dtReal;
  if (fpsT > 0.5) { fps = fpsN / fpsT; fpsN = 0; fpsT = 0; const T = fluid.T; $('stat').textContent = `${fps.toFixed(0)} fps · ${T.yw}×${T.yh} · ${fluid.fname}${fluid.gpuPour ? '' : ' · coarse pour'}`; }
}

// ── boot ──
function boot() {
  load();
  gl = canvas.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: false, premultipliedAlpha: false });
  if (!gl) { fatal('WebGL is not available in this browser.'); return; }
  try { fluid = new Fluid(gl); } catch (e) { fatal(e.message); return; }
  updateLut();
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fatal('The graphics context was lost — reload the page to continue.'); });
  editor = new FlameEditor({
    canvas, P: () => P, view: () => view, board: () => fluid.T, ifsView, lut: () => lut,
    // a flame: the preview comes from Campfire's points too
    sample: (h, n) => {
      if (!P.ifs.flameXml) return false;
      if (flame.info) { flame.sync(P.ifs.maps); flame.run(true, n); const b = flame.take(); if (b && b.fresh) h.runPoints(b.pts, b.n, ifsView(), 1); }
      return true;
    },
    dpr: () => canvas.width / Math.max(1, canvas.getBoundingClientRect().width),
    changed: (final) => {
      P.ifsName = 'Custom';
      if (final) { renderMaps(); persist(); } else syncMapCard(editor.sel);
    },
    selected: (i) => {
      if (!openMaps.has(i)) { openMaps.add(i); renderMaps(); }
      document.querySelectorAll('#maps .map').forEach((c, j) => c.classList.toggle('sel', j === i));
    },
  });
  buildUI();
  if (window.SnickerKit) pic = makePic();
  new ResizeObserver(() => sizeCanvas()).observe($('view'));
  sizeCanvas();
  allocate(false);
  renderPalette(); renderMaps(); renderFlameInfo(); syncUI();
  if (!localStorage.getItem('nephele.seen')) {
    try { localStorage.setItem('nephele.seen', '1'); } catch (e) { /* private */ }
    runScene('Orion glow');
  }
  window.nephele = { get P() { return P; }, cellParams, siliconeDrops, get view() { return view; }, editor, enterEdit, startFlame, openFlame, flame, newFlame, addTriangle, get editing() { return editing; }, fluid, get hist() { return hist; }, runScene, surprise, spatter, refit, SCENES, version: VERSION, setPaused: (v) => window.__setPaused(v) };
  requestAnimationFrame((t) => { last = t; frame(t); });
}
boot();
