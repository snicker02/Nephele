// Nephele — a JWildfire / Campfire flame as the paint source. This worker runs Campfire's own chaos game (the
// campfire/ git submodule: engine/iterator.js, the same code and the same 1000+ variations Campfire renders with)
// and streams the points it plots to the main thread, which pours them as paint.
//
// Coordinates: every point is sent in Nephele's IFS space, i.e. the flame's own camera frame (centre, scale, roll,
// 3D camera, DOF) mapped so the shorter side of the flame's image spans [-1, 1], y up. With the view at
// c = 0, zoom = 1 the paint lands exactly where Campfire draws it. S (sent with 'loaded') is that map for the
// 2D part — the triangles the user edits live in the same space (S · affine · S⁻¹).
//
// in : { type: 'load', xml, index }      parse; reply 'loaded' (or 'error')
//      { type: 'sync', gen, maps }        maps: [{ fi, coefs (JWildfire order, world), w, col }]. Weights,
//                                         colours or the transform list changed: rebuild; only coefficients:
//                                         patched in place (drift and triangle drags run every frame)
//      { type: 'want', n }                points per batch
//      { type: 'buf', buf }               a batch buffer handed back
//      { type: 'run', on }
// out: { type: 'pts', gen, n, buf }       buf: Float32Array, 3 floats a point (x, y, colour index 0..1)
import { FlameIterator, computeView } from '../campfire/engine/iterator.js';
import { parseFlames } from '../campfire/engine/flamexml.js';
import { newXForm, cloneFlame } from '../campfire/engine/flame.js';
import { ensureFlameImages } from '../campfire/engine/variations/images.js';

const EPS = 1e-8;
let base = null;          // the parsed flame as loaded
let it = null, gen = 0, want = 30000, running = false, inFlight = 0, spare = [];
let structKey = '';

class Capture extends FlameIterator {
  // every plotted point, in Nephele's IFS space (see top). Points outside the flame's frame are kept: Nephele's
  // board may be a different shape, and the user can zoom out
  project(q) {
    if (this.n >= this.cap) return;
    const v = this.view;
    let px = q.x, py = q.y;
    if (v.project3D) {
      const m = v.m;
      let cx = m[0] * q.x + m[3] * q.y + m[6] * q.z;
      let cy = m[1] * q.x + m[4] * q.y + m[7] * q.z;
      let cz = m[2] * q.x + m[5] * q.y + m[8] * q.z;
      cx += v.camPosX; cy += v.camPosY; cz += v.camPosZ;
      const zr = 1.0 - v.persp * cz + v.camPosZ;
      if (zr < EPS) return;
      if (this.dof !== null) { const o = this.dofOut; this.dof.apply(cx, cy, cz, zr, o); px = o[0]; py = o[1]; }
      else { px = cx / zr; py = cy / zr; }
    }
    const rx = px * v.ax + py * v.bx + v.cx, ry = py * v.ay - px * v.by + v.cy;
    const X = (rx - v.rasterW * 0.5) * this.ih, Y = -(ry - v.rasterH * 0.5) * this.ih;
    if (!(X > -1e4 && X < 1e4 && Y > -1e4 && Y < 1e4)) return;
    const o = this.n * 3, out = this.out;
    let c = q.color; c = c > 0 ? (c < 1 ? c : 1) : 0;
    out[o] = X; out[o + 1] = Y; out[o + 2] = c;
    this.n++;
  }
}

function frameOf(f) {
  const v = computeView(f, f.width, f.height);
  const os = Math.max(1, f.spatialOversampling | 0);
  const h = os * Math.min(f.width, f.height) * 0.5;
  return { v, h };
}
// S: world (x, y) -> IFS space, as [a b c d e f] with X = a x + b y + e, Y = c x + d y + f (2D part of the camera)
function screenMap(f) {
  const { v, h } = frameOf(Object.assign({}, f, { camPitch: 0, camYaw: 0, camBank: 0, camPerspective: 0, camDOF: 0 }));
  return [v.bws * v.cosa / h, v.bws * v.sina / h, v.bhs * v.sina / h, -v.bhs * v.cosa / h,
    (v.bws * v.rcX - v.rasterW * 0.5) / h, -(v.bhs * v.rcY - v.rasterH * 0.5) / h];
}

function build(f) {
  const g = cloneFlame(f);
  g.solidRendering = false; // points, not a z-buffer
  const n = new Capture(g, g.width, g.height, (Math.random() * 4294967296) >>> 0);
  n.ih = 1 / frameOf(g).h;
  n.aa = false;
  n.n = 0; n.cap = 0; n.out = null;
  return n;
}

function rebuild(maps) {
  const f = cloneFlame(base), L = f.layers[0], orig = base.layers[0].xforms;
  L.xforms = maps.map(m => {
    const src = m.fi >= 0 && orig[m.fi] ? JSON.parse(JSON.stringify(orig[m.fi])) : newXForm();
    src.weight = Math.max(0, m.w); src.color = m.col; src.coefs = Array.from(m.coefs);
    // xaos: each row follows its transforms to their new places; a new transform goes everywhere (1)
    const row = m.fi >= 0 && orig[m.fi] ? orig[m.fi].modWeights || [] : [];
    src.modWeights = maps.map(m2 => (m2.fi >= 0 && row[m2.fi] !== undefined ? row[m2.fi] : 1));
    return src;
  });
  it = build(f);
}

function patch(maps) {
  const L = it.layers[0];
  if (!L) return;
  const models = it.flame.layers.filter(l => l.visible && l.xforms.length)[0];
  maps.forEach((m, i) => {
    const xf = L.xfs[i]; if (!xf) return;
    xf.c.set(m.coefs); xf.hasXY = true;
    if (models && models.xforms[i]) { const c = models.xforms[i].coefs; for (let k = 0; k < 6; k++) c[k] = m.coefs[k]; }
  });
}

function batch() {
  if (!it || !it.layers.length) return;
  let buf = spare.pop();
  if (!buf || buf.length < want * 3) buf = new Float32Array(want * 3);
  it.out = buf; it.cap = want; it.n = 0;
  // at most ~8 iterations a point: flames that hide most of their points (opacity, post symmetry cuts) give fewer
  const per = Math.max(1, it.layers.length);
  let budget = want * 8;
  const t0 = performance.now();
  while (it.n < want && budget > 0 && performance.now() - t0 < 60) {
    const k = Math.min(4096, Math.ceil((want - it.n) / per) + 64);
    it.iterate(k, null); budget -= k * per;
  }
  self.postMessage({ type: 'pts', gen, n: it.n, buf }, [buf.buffer]);
  inFlight++;
}

const chan = new MessageChannel();
chan.port1.onmessage = loop;
function loop() {
  if (!running || !it) return;
  if (inFlight < 2) batch();
  if (inFlight < 2) chan.port2.postMessage(0); // else the next 'buf' restarts it
}

self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'load') {
      const res = parseFlames(m.xml);
      if (!res.flames.length) throw new Error('no flame in that file');
      const f = res.flames[Math.min(res.flames.length - 1, m.index | 0)];
      const L = f.layers.find(l => l.visible && l.xforms.length);
      if (!L) throw new Error('the flame has no transforms');
      // the editable transforms are those of the first visible layer
      f.layers = [L, ...f.layers.filter(l => l !== L)];
      await ensureFlameImages(f).catch(() => false);
      base = f;
      it = build(f); structKey = ''; gen++;
      self.postMessage({
        type: 'loaded', gen, name: f.name || '', count: res.flames.length, names: res.flames.map(x => x.name || ''),
        S: screenMap(f), is3D: !!it.view.project3D, layers: f.layers.filter(l => l.visible && l.xforms.length).length,
        finals: L.finalXForms.length, warnings: [...new Set([...res.warnings, ...it.warnings])],
        palette: L.palette.map(c => [c[0], c[1], c[2]]),
        xforms: L.xforms.map(x => ({ coefs: Array.from(x.coefs), weight: x.weight, color: x.color, vars: (x.variations || []).map(v => [v.name, v.amount]) })),
      });
    } else if (m.type === 'sync') {
      if (!base) return;
      const key = JSON.stringify(m.maps.map(q => [q.fi, q.w, q.col]));
      if (key !== structKey) { structKey = key; rebuild(m.maps); } else patch(m.maps);
      gen = m.gen;
      if (running && inFlight < 2) chan.port2.postMessage(0);
    } else if (m.type === 'want') {
      want = Math.max(256, Math.min(400000, m.n | 0));
    } else if (m.type === 'buf') {
      inFlight = Math.max(0, inFlight - 1);
      if (m.buf) spare.push(m.buf);
      if (running && inFlight < 2) chan.port2.postMessage(0);
    } else if (m.type === 'run') {
      const was = running; running = !!m.on;
      if (running && !was) chan.port2.postMessage(0);
    }
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err && err.message || err) });
  }
};
