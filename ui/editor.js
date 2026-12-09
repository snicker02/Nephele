// Nephele — flame editor: build the IFS from scratch with Campfire-style triangles over a live preview of the
// attractor, then Start the painting.
//
// Each map is drawn as the triangle O, X, Y where O = f(0, 0), X = f(1, 0), Y = f(0, 1) for the affine part, i.e.
// O = (e, f), X = O + (a, c), Y = O + (b, d). The identity map shows the dashed reference triangle, X pointing
// right and Y pointing up, as in Campfire / JWildfire.
//
// Dragging works like Campfire: O moves the origin while X and Y stay put; X or Y moves that corner; inside the
// triangle moves, rotates or scales it (Move / Rotate / Scale), the right mouse button always rotates about O, and
// the wheel over the selected triangle scales it about O.
import { mapMatrix, fromMatrix, Hist } from '../engine/ifs.js?v=1.0.1';

export const TRI_COLORS = ['#ff9b4a', '#5ad0ff', '#9dff6a', '#ff6ad5', '#ffe15a', '#a98bff', '#5affc8', '#ff6a6a'];

// a linear identity transform, as Campfire / JWildfire add one
export function identityMap(i = 0) {
  return { x: 0, y: 0, s: 1, asp: 1, rot: 0, shear: 0, flip: false, w: 0.5, col: (i * 0.37) % 1, v: 'linear', vw: 0 };
}

export class FlameEditor {
  // app: { canvas, overlay, P(), view(), board() -> {yw, yh}, ifsView(), lut(), changed(final), selected(i), dpr() }
  constructor(app) {
    this.app = app;
    this.sel = 0;
    this.mode = 'move';
    this.drag = null;
    this.prev = null;       // preview histogram
    this.prevCanvas = document.createElement('canvas');
    this.img = null;
    this.dirty = true;
    this.frame = 0;
  }

  // ── coordinates: IFS q  <->  device pixels on the view canvas ──
  q2px(q) {
    const a = this.app, v = a.ifsView(), B = a.board(), view = a.view(), cv = a.canvas;
    const m = Math.min(B.yw, B.yh);
    const wx = (q[0] - v.c[0]) * v.zoom + v.o[0], wy = (q[1] - v.c[1]) * v.zoom + v.o[1];
    const sx = wx * m / 2 + B.yw / 2, sy = wy * m / 2 + B.yh / 2;
    return [(sx - view.cx) / view.scale + cv.width / 2, cv.height / 2 - (sy - view.cy) / view.scale];
  }
  px2q(p) {
    const a = this.app, v = a.ifsView(), B = a.board(), view = a.view(), cv = a.canvas;
    const m = Math.min(B.yw, B.yh);
    const sx = (p[0] - cv.width / 2) * view.scale + view.cx, sy = (cv.height / 2 - p[1]) * view.scale + view.cy;
    const wx = (sx - B.yw / 2) / (m / 2), wy = (sy - B.yh / 2) / (m / 2);
    return [(wx - v.o[0]) / v.zoom + v.c[0], (wy - v.o[1]) / v.zoom + v.c[1]];
  }
  tri(M) {
    const O = [M[4], M[5]];
    return { O: this.q2px(O), X: this.q2px([O[0] + M[0], O[1] + M[2]]), Y: this.q2px([O[0] + M[1], O[1] + M[3]]) };
  }

  // ── preview: the attractor as a flame-style log-density image, accumulated while nothing changes ──
  invalidate() { this.dirty = true; }
  updatePreview() {
    const a = this.app, B = a.board();
    const k = Math.min(1, 640 / Math.max(B.yw, B.yh));
    const W = Math.max(16, Math.round(B.yw * k)), H = Math.max(16, Math.round(B.yh * k));
    if (!this.prev || this.prev.w !== W || this.prev.h !== H) {
      this.prev = new Hist(W, H);
      this.prevCanvas.width = W; this.prevCanvas.height = H;
      this.img = this.prevCanvas.getContext('2d').createImageData(W, H);
      this.dirty = true;
    }
    const h = this.prev;
    if (this.dirty) { h.clear(); h.qx = 0.1; h.qy = 0.1; this.dirty = false; this.total = 0; }
    if (this.total > 6e6) return;              // converged: stop spending CPU
    const n = 60000;
    if (!(a.sample && a.sample(h, n))) h.run(a.P().ifs.maps, a.ifsView(), n, 1);
    this.total += n;
    // tone map (log density, palette colour), rows flipped for the 2D canvas
    const cnt = h.cnt, cs = h.csum, d = this.img.data, lut = a.lut();
    let mx = 0;
    for (let i = 0; i < cnt.length; i++) if (cnt[i] > mx) mx = cnt[i];
    const L = Math.log1p(Math.max(1, mx));
    for (let y = 0; y < H; y++) {
      const src = (H - 1 - y) * W, dst = y * W * 4;
      for (let x = 0; x < W; x++) {
        const c = cnt[src + x], j = dst + x * 4;
        if (c <= 0) { d[j] = 6; d[j + 1] = 6; d[j + 2] = 10; d[j + 3] = 225; continue; }
        const col = lut[Math.max(0, Math.min(255, Math.round(cs[src + x] / c * 255)))];
        const al = Math.pow(Math.log1p(c) / L, 0.75);
        d[j] = 6 + (col[0] * 255 - 6) * al; d[j + 1] = 6 + (col[1] * 255 - 6) * al; d[j + 2] = 10 + (col[2] * 255 - 10) * al; d[j + 3] = 225 + 30 * al;
      }
    }
    this.prevCanvas.getContext('2d').putImageData(this.img, 0, 0);
  }

  // ── drawing onto the overlay (device pixels) ──
  draw(g) {
    const a = this.app, cv = a.canvas, B = a.board(), view = a.view(), dpr = a.dpr();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, cv.width, cv.height);
    if ((this.frame++ & 1) === 0 || this.dirty) this.updatePreview();
    // board rect on screen (sim y up -> screen y down)
    const x0 = (0 - view.cx) / view.scale + cv.width / 2, y0 = cv.height / 2 - (B.yh - view.cy) / view.scale;
    const bw = B.yw / view.scale, bh = B.yh / view.scale;
    g.imageSmoothingEnabled = true;
    g.drawImage(this.prevCanvas, x0, y0, bw, bh);
    g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 1 * dpr; g.strokeRect(x0, y0, bw, bh);
    const maps = a.P().ifs.maps;
    // reference (identity) triangle
    const ref = this.tri([1, 0, 0, 1, 0, 0]);
    g.setLineDash([3 * dpr, 4 * dpr]); g.strokeStyle = 'rgba(255,255,255,0.3)';
    this.path(g, ref); g.stroke(); g.setLineDash([]);
    const order = maps.map((m, i) => i).sort((p, q) => (p === this.sel) - (q === this.sel));
    for (const i of order) {
      const isSel = i === this.sel, col = TRI_COLORS[i % TRI_COLORS.length];
      const P = this.tri(mapMatrix(maps[i]));
      g.lineWidth = (isSel ? 2 : 1.2) * dpr; g.strokeStyle = col; g.globalAlpha = isSel ? 1 : 0.6;
      this.path(g, P);
      if (isSel) { g.fillStyle = col; g.globalAlpha = 0.14; g.fill(); g.globalAlpha = 1; }
      g.stroke();
      const r = (isSel ? 6 : 3.5) * dpr;
      for (const k of ['O', 'X', 'Y']) {
        const p = P[k];
        g.beginPath(); g.arc(p[0], p[1], r, 0, Math.PI * 2);
        g.fillStyle = k === 'O' ? col : '#111'; g.fill(); g.strokeStyle = col; g.stroke();
        if (isSel) { g.fillStyle = '#fff'; g.font = `${11 * dpr}px system-ui`; g.fillText(k, p[0] + 8 * dpr, p[1] - 6 * dpr); }
      }
      g.fillStyle = col; g.font = `${isSel ? 'bold ' : ''}${12 * dpr}px system-ui`;
      g.fillText(String(i + 1), (P.O[0] + P.X[0] + P.Y[0]) / 3 - 4 * dpr, (P.O[1] + P.X[1] + P.Y[1]) / 3 + 4 * dpr);
      g.globalAlpha = 1;
    }
  }
  path(g, P) { g.beginPath(); g.moveTo(P.O[0], P.O[1]); g.lineTo(P.X[0], P.X[1]); g.lineTo(P.Y[0], P.Y[1]); g.closePath(); }

  hit(px, py, coarse) {
    const maps = this.app.P().ifs.maps, R = (coarse ? 22 : 11) * this.app.dpr();
    const order = maps.map((m, i) => i).sort((p, q) => (q === this.sel) - (p === this.sel));
    for (const i of order) {
      const P = this.tri(mapMatrix(maps[i]));
      for (const k of ['X', 'Y', 'O']) if (Math.hypot(P[k][0] - px, P[k][1] - py) <= R) return { i, part: k, P };
    }
    for (const i of order) {
      const P = this.tri(mapMatrix(maps[i]));
      if (inTri(px, py, P.O, P.X, P.Y)) return { i, part: 'in', P };
    }
    return null;
  }

  // ── pointer (device px). Returns true when the editor took the event. ──
  down(px, py, e) {
    const coarse = e.pointerType === 'touch' || e.pointerType === 'pen';
    const h = this.hit(px, py, coarse);
    if (!h) return false;
    this.select(h.i);
    const m = this.app.P().ifs.maps[h.i];
    this.drag = {
      h, base: mapMatrix(m), keep: { w: m.w, col: m.col, v: m.v, vw: m.vw },
      start: [px, py], startQ: this.px2q([px, py]), moved: false,
      force: e.pointerType === 'mouse' && e.button === 2 ? 'rotate' : null,
    };
    return true;
  }
  move(px, py) {
    const d = this.drag;
    if (!d) return false;
    if (!d.moved && Math.hypot(px - d.start[0], py - d.start[1]) < 2) return true;
    d.moved = true;
    const b = d.base, c = b.slice();
    const Q = this.px2q([px, py]), dx = Q[0] - d.startQ[0], dy = Q[1] - d.startQ[1];
    const part = d.force ? 'in' : d.h.part, mode = d.force || this.mode;
    if (part === 'O') {
      const Xa = [b[4] + b[0], b[5] + b[2]], Ya = [b[4] + b[1], b[5] + b[3]];
      c[4] = b[4] + dx; c[5] = b[5] + dy;
      c[0] = Xa[0] - c[4]; c[2] = Xa[1] - c[5]; c[1] = Ya[0] - c[4]; c[3] = Ya[1] - c[5];
    } else if (part === 'X') { c[0] = b[0] + dx; c[2] = b[2] + dy; }
    else if (part === 'Y') { c[1] = b[1] + dx; c[3] = b[3] + dy; }
    else if (mode === 'move') { c[4] = b[4] + dx; c[5] = b[5] + dy; }
    else {
      // about O, measured in IFS space so rotation is a true rotation of the map
      const O = [b[4], b[5]];
      const s0 = [d.startQ[0] - O[0], d.startQ[1] - O[1]], s1 = [Q[0] - O[0], Q[1] - O[1]];
      if (mode === 'rotate') {
        const da = Math.atan2(s1[1], s1[0]) - Math.atan2(s0[1], s0[0]), ca = Math.cos(da), sa = Math.sin(da);
        // rotate both columns (a, c) and (b, d)
        c[0] = b[0] * ca - b[2] * sa; c[2] = b[0] * sa + b[2] * ca;
        c[1] = b[1] * ca - b[3] * sa; c[3] = b[1] * sa + b[3] * ca;
      } else {
        const s = Math.hypot(s1[0], s1[1]) / Math.max(1e-6, Math.hypot(s0[0], s0[1]));
        c[0] = b[0] * s; c[1] = b[1] * s; c[2] = b[2] * s; c[3] = b[3] * s;
      }
    }
    this.setMatrix(d.h.i, c, d.keep);
    this.app.changed(false);
    return true;
  }
  up() {
    const d = this.drag;
    this.drag = null;
    if (d && d.moved) this.app.changed(true);
    return !!d;
  }
  // wheel over the selected triangle scales it about O; returns false to let the view zoom
  wheel(px, py, deltaY) {
    const h = this.hit(px, py, false);
    if (!h || h.i !== this.sel) return false;
    const m = this.app.P().ifs.maps[h.i], M = mapMatrix(m), k = Math.exp(-deltaY * 0.0015);
    for (let q = 0; q < 4; q++) M[q] *= k;
    this.setMatrix(h.i, M, { w: m.w, col: m.col, v: m.v, vw: m.vw });
    this.app.changed(false);
    clearTimeout(this.wt); this.wt = setTimeout(() => this.app.changed(true), 350);
    return true;
  }

  setMatrix(i, M, keep) {
    const maps = this.app.P().ifs.maps;
    maps[i] = fromMatrix(M[0], M[1], M[2], M[3], M[4], M[5], keep);
    this.invalidate();
  }
  select(i) {
    const n = this.app.P().ifs.maps.length;
    this.sel = Math.max(0, Math.min(n - 1, i));
    this.app.selected(this.sel);
  }
}

function inTri(px, py, a, b, c) {
  const s = (p1, p2, p3) => (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1]);
  const P = [px, py];
  const d1 = s(P, a, b), d2 = s(P, b, c), d3 = s(P, c, a);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}
