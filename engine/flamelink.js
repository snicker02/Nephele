// Nephele — the main-thread side of a JWildfire / Campfire flame (engine/flame-worker.js runs Campfire's iterator).
//
// The flame's transforms become Nephele maps, so the triangle editor, drift, the force field and the feedback all
// work on them. The paint itself comes from Campfire's chaos game with every variation, final transform, xaos,
// post symmetry and 3D camera of the flame; only the affine part (and weight / colour) follows the maps. Each
// map remembers its transform (fi) and the exact coefficients it came with: until the triangle is moved, the
// flame pours exactly as it was saved (the editable form rounds near-degenerate matrices).
import { fromMatrix, mapMatrix, VARIATIONS } from './ifs.js?v=1.0.1';

// 2×3 affine as [a b c d e f]: x' = a x + b y + e, y' = c x + d y + f
export function mul(P, Q) {
  return [P[0] * Q[0] + P[1] * Q[2], P[0] * Q[1] + P[1] * Q[3], P[2] * Q[0] + P[3] * Q[2], P[2] * Q[1] + P[3] * Q[3],
    P[0] * Q[4] + P[1] * Q[5] + P[4], P[2] * Q[4] + P[3] * Q[5] + P[5]];
}
export function inv(P) {
  const det = P[0] * P[3] - P[1] * P[2] || 1e-12;
  const a = P[3] / det, b = -P[1] / det, c = -P[2] / det, d = P[0] / det;
  return [a, b, c, d, -(a * P[4] + b * P[5]), -(c * P[4] + d * P[5])];
}
// JWildfire coefs (c00 c01 c10 c11 c20 c21: x' = c00 x + c10 y + c20) <-> [a b c d e f]
export const fromCoefs = (c) => [c[0], c[2], c[1], c[3], c[4], c[5]];
export const toCoefs = (M) => [M[0], M[2], M[1], M[3], M[4], M[5]];

const KEYS = ['x', 'y', 's', 'asp', 'rot', 'shear', 'flip'];
const snap = (m) => KEYS.map(k => m[k]);
const same = (a, b) => !!a && a.length === b.length && a.every((v, i) => v === b[i]);

// the maps for a loaded flame (info from the worker)
export function mapsFromFlame(info) {
  const S = info.S, Si = inv(S);
  return info.xforms.map((x, i) => {
    const M = mul(mul(S, fromCoefs(x.coefs)), Si);
    // the force / feedback shaders know Nephele's own nine variations: the transform's first one of those leads
    const own = x.vars.find(([n]) => VARIATIONS.includes(n) && n !== 'linear');
    const m = fromMatrix(M[0], M[1], M[2], M[3], M[4], M[5], {
      w: x.weight, col: Math.max(0, Math.min(1, x.color)),
      v: own ? own[0] : 'linear', vw: own ? Math.max(0, Math.min(1, Math.abs(own[1]))) : 0,
      fi: i, fv: x.vars.map(([n, a]) => n + (a === 1 ? '' : ' ' + (+a.toFixed(3)))).join(' + ') || 'linear',
    });
    m.fc = x.coefs.slice(); m.fs = snap(m);
    return m;
  });
}

// what the worker needs for the current (animated) maps
export function syncMaps(maps, S) {
  const Si = inv(S);
  return maps.map(m => ({
    fi: m.fi == null ? -1 : m.fi, w: Math.max(0, m.w), col: m.col,
    coefs: m.fc && same(m.fs, snap(m)) ? m.fc : toCoefs(mul(mul(Si, mapMatrix(m)), S)),
  }));
}

export class FlameLink {
  constructor() {
    this.worker = null; this.info = null; this.xml = null; this.gen = 0; this.sent = '';
    this.batch = null; this.fresh = false; this.loading = null; this.want = 0; this.onerror = null;
  }
  ensure() {
    if (this.worker) return;
    this.worker = new Worker(new URL('./flame-worker.js?v=1.0.1', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => this.msg(e.data);
    this.worker.onerror = (e) => { const r = this.loading; this.loading = null; if (r) r.rej(new Error(e.message || 'the flame engine did not load')); };
  }
  msg(m) {
    if (m.type === 'loaded') {
      this.info = m; this.gen = m.gen; this.sent = '';
      const r = this.loading; this.loading = null; if (r) r.res(m);
    } else if (m.type === 'error') {
      const r = this.loading; this.loading = null;
      if (r) r.rej(new Error(m.message)); else if (this.onerror) this.onerror(m.message);
    } else if (m.type === 'pts') {
      if (m.gen === this.gen) {
        if (this.batch) this.worker.postMessage({ type: 'buf', buf: this.batch.buf }, [this.batch.buf.buffer]);
        this.batch = m; this.fresh = true;
      } else this.worker.postMessage({ type: 'buf', buf: m.buf }, [m.buf.buffer]);
    }
  }
  // parse and start (resolves with the flame's info)
  load(xml, index = 0) {
    this.ensure();
    if (this.loading) this.loading.rej(new Error('superseded'));
    this.xml = xml; this.info = null; this.dropBatch();
    return new Promise((res, rej) => { this.loading = { res, rej }; this.worker.postMessage({ type: 'load', xml, index }); });
  }
  dropBatch() {
    if (this.batch && this.worker) this.worker.postMessage({ type: 'buf', buf: this.batch.buf }, [this.batch.buf.buffer]);
    this.batch = null; this.fresh = false;
  }
  // the current maps (animated or being edited): sent when anything the worker uses changed
  sync(maps) {
    if (!this.info) return;
    const sm = syncMaps(maps, this.info.S);
    const key = JSON.stringify(sm);
    if (key === this.sent) return;
    this.sent = key;
    this.gen++;
    this.worker.postMessage({ type: 'sync', gen: this.gen, maps: sm });
  }
  run(on, n) {
    if (!this.worker) return;
    if (n && n !== this.want) { this.want = n; this.worker.postMessage({ type: 'want', n }); }
    if (on !== this.running) { this.running = on; this.worker.postMessage({ type: 'run', on }); }
  }
  // the newest batch: { pts, n, fresh } (fresh: not handed out before). null before the first one
  take() {
    if (!this.batch) return null;
    const f = this.fresh; this.fresh = false;
    return { pts: this.batch.buf, n: this.batch.n, fresh: f };
  }
  stop() {
    if (this.worker) this.worker.terminate();
    this.worker = null; this.info = null; this.xml = null; this.batch = null; this.loading = null; this.sent = ''; this.running = false; this.want = 0;
  }
}
