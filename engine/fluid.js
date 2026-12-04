// Nephele — GPU fluid painting (WebGL1): incompressible stable-fluids velocity with vorticity confinement,
// pigment advected with MacCormack, IFS seed / force / feedback (see shaders.js).
//
// Chysis's thin-film solver levels paint and lets it stop — that is right for a pour, but a nebula needs paint
// that billows and curls, so the flow here is a full incompressible solver. The pigment model (optical density,
// premultiplied, subtractive mixing) is Chysis's.
import { compile, Program, pickFloat, pickBlendFloat, target, byteTex, byteTarget } from './gl.js?v=0.6.0';
import * as SH from './shaders.js?v=0.6.0';

const TOOLTYPE = { none: 0, paint: 1, push: 2, swirl: 3, heat: 4, silicone: 5 };

export class Fluid {
  constructor(gl) {
    this.gl = gl;
    const fl = pickFloat(gl);
    if (!fl) throw new Error('This device cannot render to floating-point textures (WebGL1 OES_texture_float / half_float), which the paint needs.');
    this.ftype = fl.type; this.fname = fl.name;
    const vs = compile(gl, gl.VERTEX_SHADER, SH.VERT);
    const mk = (src) => new Program(gl, vs, src);
    this.p = {
      force: mk(SH.FORCE), curl: mk(SH.CURL), vort: mk(SH.VORT), div: mk(SH.DIV), scale: mk(SH.SCALE),
      jacobi: mk(SH.JACOBI), grad: mk(SH.GRAD), advv: mk(SH.ADVV), dyefx: mk(SH.DYEFX), advy: mk(SH.ADVY),
      mcc: mk(SH.MCC), sil: mk(SH.SIL), celly: mk(SH.CELLY), splat: mk(SH.SPLAT), image: mk(SH.IMAGE), copy: mk(SH.COPY), resample: mk(SH.RESAMPLE),
      render: mk(SH.RENDER), tone: mk(SH.TONE), thrStep: mk(SH.THR_STEP),
    };
    // full-resolution pour: chaos-game points drawn additively (needs a blendable float target)
    const bf = pickBlendFloat(gl);
    this.accType = bf ? bf.type : null;
    this.gpuPour = !!bf;
    if (bf) this.p.pts = new Program(gl, compile(gl, gl.VERTEX_SHADER, SH.PTS_VS), SH.PTS_FS, 'aPt');
    this.ptsBuf = gl.createBuffer(); this.ptsCap = 0;
    // pigment threads: the line vertex shader reads the particle texture (vertex texture fetch)
    // and a blendable float layer: an 8-bit layer loses thin lines (bilinear smear + rounding of faint alpha)
    this.threadsOk = gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) > 0 && !!bf;
    if (this.threadsOk) {
      try { this.p.thrDraw = new Program(gl, compile(gl, gl.VERTEX_SHADER, SH.THR_VS), SH.THR_FS, 'aIdx'); }
      catch (e) { this.threadsOk = false; }
    }
    this.idxBuf = gl.createBuffer(); this.idxN = 0;
    this.lut = byteTex(gl, 256, 1);
    this.PS = null; this.S = 0;
    this.quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.maxRB = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.T = null;
    this.time = 0;
  }

  // ── allocation ──
  // yw, yh: paint resolution; velocity runs at half of it
  // cw, ch: the CPU histogram's (coarse) resolution — orbit wind, and the pour when there's no GPU path
  setup(yw, yh, keep, cw, ch) {
    const gl = this.gl, old = this.T;
    const vw = Math.max(16, Math.round(yw / 2)), vh = Math.max(16, Math.round(yh / 2));
    cw = cw || vw; ch = ch || vh;
    const t = (w, h) => target(gl, w, h, this.ftype);
    // threads layer: 2× the paint, long side ≤ 2560 and the GPU's limit
    const tk = Math.min(2, 2560 / Math.max(yw, yh), Math.min(this.maxRB, this.maxTex) / Math.max(yw, yh));
    const tw = Math.max(16, Math.round(yw * tk)), th = Math.max(16, Math.round(yh * tk));
    const T = {
      yw, yh, vw, vh, cw, ch, tw, th,
      V: [t(vw, vh), t(vw, vh)], P: [t(vw, vh), t(vw, vh)], D: t(vw, vh), C: t(vw, vh),
      Y: [t(yw, yh), t(yw, yh)], X: t(yw, yh), Z: t(yw, yh), S: [t(yw, yh), t(yw, yh)],
      E: this.gpuPour ? byteTarget(gl, yw, yh) : byteTex(gl, cw, ch), W: byteTex(gl, cw, ch),
      ACC: this.gpuPour ? [target(gl, yw, yh, this.accType), target(gl, yw, yh, this.accType)] : [],
      TH: this.threadsOk ? [target(gl, tw, th, this.accType), target(gl, tw, th, this.accType)] : [],
      TX: this.threadsOk ? [target(gl, tw, th, this.accType), target(gl, tw, th, this.accType)] : [],
    };
    this.T = T;
    this.clearAll();
    if (keep && old) this.resample(old.Y[0], old.yw, old.yh, T.Y[0]);
    if (old) this.free(old);
    return T;
  }
  free(T) {
    const gl = this.gl;
    const del = (o) => { if (!o) return; gl.deleteTexture(o.t); if (o.fb) gl.deleteFramebuffer(o.fb); };
    [...T.V, ...T.P, T.D, T.C, ...T.Y, T.X, T.Z, ...T.S, T.E, T.W, ...T.ACC, ...T.TH, ...T.TX].forEach(del);
  }
  clearTarget(o) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, o.fb);
    gl.viewport(0, 0, o.w, o.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  clearAll() {
    const T = this.T;
    [...T.V, ...T.P, T.D, T.C, ...T.Y, T.X, T.Z, ...T.S, ...T.ACC, ...T.TH].forEach(o => this.clearTarget(o));
    if (T.E.fb) this.clearTarget(T.E);
    if (this.PS) this.PS.forEach(o => this.clearTarget(o));
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
  }
  clearPaint() { const T = this.T; [...T.Y, T.X, T.Z, ...T.S, ...T.TH].forEach(o => this.clearTarget(o)); }
  clearPour() { const T = this.T; [...T.ACC].forEach(o => this.clearTarget(o)); if (T.E.fb) this.clearTarget(T.E); this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null); }
  calm() { const T = this.T; [...T.V, ...T.P].forEach(o => this.clearTarget(o)); }
  resample(src, sw, sh, dst) {
    this.p.resample.use().i1('uSrcT', 0).f2('uSrcRes', sw, sh);
    this.bind(0, src);
    this.draw(dst);
  }

  // palette LUT (256 sRGB triplets 0..1) for the pour points and the threads
  setLut(L) {
    const gl = this.gl, d = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) { const k = L[Math.min(L.length - 1, i)]; d[i * 4] = k[0] * 255; d[i * 4 + 1] = k[1] * 255; d[i * 4 + 2] = k[2] * 255; d[i * 4 + 3] = 255; }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.lut.t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, d);
  }
  // orbit wind (coarse, CPU) and — without the GPU path — the coarse emitter
  uploadWind(B) {
    const gl = this.gl, T = this.T;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.W.t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, T.cw, T.ch, gl.RGBA, gl.UNSIGNED_BYTE, B);
  }
  uploadEmitter(A) {
    const gl = this.gl, T = this.T;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.E.t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, T.cw, T.ch, gl.RGBA, gl.UNSIGNED_BYTE, A);
  }
  // full-resolution pour: decay the accumulator, draw this frame's points into it, tone-map to the emitter.
  // pts: Float32Array (u, v, palette position) × n;  ref: reference density (points per pixel) for the log map
  pour(pts, n, keep, ref, contrast) {
    const gl = this.gl, T = this.T, p = this.p;
    p.scale.use().i1('uSrcT', 0).f1('uK', keep);
    this.bind(0, T.ACC[0]); this.draw(T.ACC[1]); T.ACC.reverse();
    if (n > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ptsBuf);
      if (pts.length > this.ptsCap) { gl.bufferData(gl.ARRAY_BUFFER, pts.byteLength, gl.DYNAMIC_DRAW); this.ptsCap = pts.length; }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, pts.subarray(0, n * 3));
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      p.pts.use().i1('uLut', 0); this.bind(0, this.lut);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.ACC[0].fb); gl.viewport(0, 0, T.yw, T.yh);
      gl.drawArrays(gl.POINTS, 0, n);
      gl.disable(gl.BLEND);
      this.quadAttr();
    }
    p.tone.use().i1('uAcc', 0).f1('uRef', Math.max(1e-3, ref)).f1('uContrast', contrast).f2('uPx', 1 / T.yw, 1 / T.yh);
    this.bind(0, T.ACC[0]); this.draw(T.E);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  quadAttr() {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  // ── pigment threads ──
  ensureThreads(S) {
    const gl = this.gl;
    if (this.S === S && this.PS) return;
    if (this.PS) this.PS.forEach(o => { gl.deleteTexture(o.t); gl.deleteFramebuffer(o.fb); });
    this.S = S;
    this.PS = [target(gl, S, S, this.ftype), target(gl, S, S, this.ftype)];
    // state starts at x = -1: every particle respawns on its first step
    this.PS.forEach(o => { gl.bindFramebuffer(gl.FRAMEBUFFER, o.fb); gl.viewport(0, 0, S, S); gl.clearColor(-1, -1, -1, -1); gl.clear(gl.COLOR_BUFFER_BIT); });
    gl.clearColor(0, 0, 0, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const N = S * S, idx = new Float32Array(N * 2);
    for (let i = 0; i < N * 2; i++) idx[i] = i;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.idxBuf);
    gl.bufferData(gl.ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    this.idxN = N * 2;
    this.quadAttr();
  }
  // th: { on, count (S²), amount, life (s), mode, color [sRGB 0..1] }
  threads(dt, th) {
    if (!this.threadsOk || !th || !th.on) return;
    const gl = this.gl, T = this.T, p = this.p;
    const S = Math.max(16, Math.round(Math.sqrt(th.count)));
    this.ensureThreads(S);
    // the layer rides the flow like the paint (MacCormack: a 1-px thread stays a thread), then fades
    p.advy.use().i1('uV', 0).i1('uY', 1).f2('uVRes', T.vw, T.vh).f2('uYRes', T.tw, T.th).f1('uDt', dt).f1('uDir', 1);
    this.bind(0, T.V[0]); this.bind(1, T.TH[0]); this.draw(T.TX[0]);
    p.advy.f1('uDir', -1); this.bind(1, T.TX[0]); this.draw(T.TX[1]);
    p.mcc.use().i1('uV', 0).i1('uY', 1).i1('uYh', 2).i1('uYb', 3).f2('uVRes', T.vw, T.vh).f2('uYRes', T.tw, T.th).f1('uDt', dt);
    this.bind(0, T.V[0]); this.bind(1, T.TH[0]); this.bind(2, T.TX[0]); this.bind(3, T.TX[1]); this.draw(T.TH[1]); T.TH.reverse();
    p.scale.use().i1('uSrcT', 0).f1('uK', Math.exp(-dt / Math.max(0.2, th.life)));
    this.bind(0, T.TH[0]); this.draw(T.TH[1]); T.TH.reverse();
    // particles step
    p.thrStep.use().i1('uP', 0).i1('uV', 1).f2('uVRes', T.vw, T.vh).f2('uTRes', T.tw, T.th).f1('uDt', dt).f1('uTime', this.time).f1('uRespawn', 1 / Math.max(0.3, th.life));
    this.bind(0, this.PS[0]); this.bind(1, T.V[0]); this.draw(this.PS[1]); this.PS.reverse();
    // draw this step's segments
    gl.bindBuffer(gl.ARRAY_BUFFER, this.idxBuf);
    gl.vertexAttribPointer(0, 1, gl.FLOAT, false, 0, 0);
    p.thrDraw.use().i1('uP', 0).i1('uY', 1).i1('uLut', 2).f1('uS', S).f2('uTRes', T.tw, T.th)
      .f1('uMode', th.mode).f1('uAmt', th.amount).f1('uHide', th.hide || 1.6).f3('uCol', ...(th.color || [1, 1, 1]));
    this.bind(0, this.PS[0]); this.bind(1, T.Y[0]); this.bind(2, this.lut);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.TH[0].fb); gl.viewport(0, 0, T.tw, T.th);
    gl.drawArrays(gl.LINES, 0, this.idxN);
    gl.disable(gl.BLEND);
    this.quadAttr();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  bind(unit, o) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, o ? o.t : null); }
  draw(dst) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
    gl.viewport(0, 0, dst.w, dst.h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  world() { const T = this.T, m = Math.min(T.yw, T.yh); return [T.yw / m, T.yh / m]; }
  setIfs(prog, U, view) {
    const [wx, wy] = this.world();
    prog.f1('uMapN', U.n).v4('uMA[0]', U.A).v4('uMB[0]', U.B).v4('uIA[0]', U.IA).v4('uIB[0]', U.IB)
      .f2('uIfsC', view.c[0], view.c[1]).f2('uIfsO', view.o[0], view.o[1]).f1('uIfsZ', view.zoom).f2('uWorld', wx, wy);
    return prog;
  }

  // external forces into the velocity (also used alone by tests/gnarl.py)
  applyForces(dt, s, U, view, tool) {
    const T = this.T, p = this.p;
    const tt = tool ? (TOOLTYPE[tool.type] || 0) : 0;
    const tl = tool || {};
    this.setIfs(p.force.use(), U, view)
      .i1('uV', 0).i1('uE', 1).i1('uW', 2).f2('uVRes', T.vw, T.vh).f1('uDt', dt).f1('uTime', this.time)
      .f4('uIfsF', s.ifsForce, s.ifsSwirl, s.ifsSharp, 0)
      .f4('uGnarl', s.gnarl, s.gnarlScale, s.gnarlA, s.gnarlB).f2('uGnarlDrift', this.time * s.gnarlFlow * 0.31, this.time * s.gnarlFlow * 0.17)
      .f4('uGnarl2', +s.gnarlInner || 0, +s.gnarlOuter || 0, +s.gnarlLayout || 0, s.gnarlC == null ? 1 : s.gnarlC)
      .f4('uGnarl3', (s.gnarlAngle || 0) * Math.PI / 180, s.gnarlPetals || 5, s.gnarlOct || 1, s.gnarlLac || 2.2).f1('uGnarlWob', s.gnarlWob || 0)
      .f3('uTurb', s.turb, s.turbScale, s.turbSpeed).f1('uWind', s.wind)
      .f4('uTool', tl.x || 0, tl.y || 0, tl.r || 0.1, tl.strength || 0).f4('uTool2', tl.vx || 0, tl.vy || 0, tt, 0)
      .f1('uPxW', Math.min(T.vw, T.vh) * 0.5);
    this.bind(0, T.V[0]); this.bind(1, T.E); this.bind(2, T.W);
    this.draw(T.V[1]); T.V.reverse();
  }
  readVelocity() { return this.readTarget(this.T.V[0]); }
  readSilicone() { return this.readTarget(this.T.S[0]); }
  readTarget(o) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, o.fb);
    const out = new Float32Array(o.w * o.h * 4);
    try { gl.readPixels(0, 0, o.w, o.h, gl.RGBA, gl.FLOAT, out); } catch (e) { return null; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return gl.getError() === gl.NO_ERROR ? out : null;
  }

  // ── one step ──
  // s: settings; U: ifs uniforms; view: ifs placement; tool: { type, x, y (uv), r (world), strength, vx, vy (world/s), od:[3] }
  step(dt, s, U, view, tool) {
    const gl = this.gl, T = this.T, p = this.p;
    this.time += dt;
    const vpx = [1 / T.vw, 1 / T.vh];
    const tt = tool ? (TOOLTYPE[tool.type] || 0) : 0;
    const tl = tool || {};
    this.applyForces(dt, s, U, view, tool);
    // vorticity confinement
    p.curl.use().i1('uV', 0).f2('uPx', ...vpx); this.bind(0, T.V[0]); this.draw(T.C);
    p.vort.use().i1('uV', 0).i1('uC', 1).f2('uPx', ...vpx).f1('uCurl', s.curl).f1('uDt', dt);
    this.bind(0, T.V[0]); this.bind(1, T.C); this.draw(T.V[1]); T.V.reverse();
    // projection
    p.div.use().i1('uV', 0).f2('uPx', ...vpx); this.bind(0, T.V[0]); this.draw(T.D);
    p.scale.use().i1('uSrcT', 0).f1('uK', 0.8); this.bind(0, T.P[0]); this.draw(T.P[1]); T.P.reverse();
    p.jacobi.use().i1('uP', 0).i1('uD', 1).f2('uPx', ...vpx);
    this.bind(1, T.D);
    for (let i = 0; i < s.iters; i++) { this.bind(0, T.P[0]); this.draw(T.P[1]); T.P.reverse(); }
    p.grad.use().i1('uP', 0).i1('uV', 1).f2('uPx', ...vpx); this.bind(0, T.P[0]); this.bind(1, T.V[0]); this.draw(T.V[1]); T.V.reverse();
    // velocity advection
    p.advv.use().i1('uV', 0).f2('uVRes', T.vw, T.vh).f1('uDt', dt).f1('uKeep', Math.pow(s.velKeep, dt * 60));
    this.bind(0, T.V[0]); this.draw(T.V[1]); T.V.reverse();
    // silicone, heat and cells (only ever started by the silicone tool / heat gun)
    const c = s.cells || {};
    const pts = (tl.silPts || []).slice(0, 16), arr = new Float32Array(64);
    pts.forEach((q, j) => arr.set(q, j * 4));
    const [wx, wy] = this.world();
    p.sil.use().i1('uS', 0).i1('uV', 1).i1('uY', 2).i1('uE', 3)
      .f2('uVRes', T.vw, T.vh).f2('uYRes', T.yw, T.yh).f2('uWorld', wx, wy).f1('uDt', dt)
      .f1('uSeedSil', c.seedSil || 0).f1('uBrushSil', c.brushSil || 0).f1('uStepSeed', Math.random() * 512)
      .f4('uTool', tl.x || 0, tl.y || 0, tl.r || 0.1, tl.strength || 0).f4('uTool2', tl.vx || 0, tl.vy || 0, tt, 0)
      .v4('uSilPts[0]', arr).f1('uSilN', pts.length)
      .f4('uCell', c.heatRate || 0, c.dropRate || 0, c.radius || 4, c.lace || 0).f2('uCell2', c.grid || 40, c.decay || 1);
    this.bind(0, T.S[0]); this.bind(1, T.V[0]); this.bind(2, T.Y[0]); this.bind(3, T.E);
    this.draw(T.S[1]); T.S.reverse();
    p.celly.use().i1('uY', 0).i1('uS', 1).f2('uYRes', T.yw, T.yh).f1('uDt', dt)
      .f1('uCellK', c.push || 0.6).f1('uReveal', c.reveal == null ? 0.7 : c.reveal).f3('uRevealOD', ...(c.revealOD || [0.05, 0.05, 0.05]));
    this.bind(0, T.Y[0]); this.bind(1, T.S[0]); this.draw(T.Y[1]); T.Y.reverse();
    // paint sources / feedback / fade
    this.setIfs(p.dyefx.use(), U, view)
      .i1('uY', 0).i1('uE', 1).f2('uYRes', T.yw, T.yh).f1('uDt', dt)
      .f2('uSeed', s.seed, 0).f1('uFeed', s.feedback).f1('uBleed', s.bleed * 0.05).f1('uKeep', Math.pow(s.paintKeep, dt * 60)).f1('uMaxA', 6)
      .f4('uTool', tl.x || 0, tl.y || 0, tl.r || 0.1, tl.strength || 0).f4('uTool2', tl.vx || 0, tl.vy || 0, tt, 0)
      .f3('uToolOD', ...(tl.od || [0, 0, 0]));
    this.bind(0, T.Y[0]); this.bind(1, T.E); this.draw(T.Y[1]); T.Y.reverse();
    // MacCormack paint advection
    p.advy.use().i1('uV', 0).i1('uY', 1).f2('uVRes', T.vw, T.vh).f2('uYRes', T.yw, T.yh).f1('uDt', dt).f1('uDir', 1);
    this.bind(0, T.V[0]); this.bind(1, T.Y[0]); this.draw(T.X);
    p.advy.f1('uDir', -1); this.bind(1, T.X); this.draw(T.Z);
    p.mcc.use().i1('uV', 0).i1('uY', 1).i1('uYh', 2).i1('uYb', 3).f2('uVRes', T.vw, T.vh).f2('uYRes', T.yw, T.yh).f1('uDt', dt);
    this.bind(0, T.V[0]); this.bind(1, T.Y[0]); this.bind(2, T.X); this.bind(3, T.Z); this.draw(T.Y[1]); T.Y.reverse();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.threads(dt, s.threads);
  }

  // dots of one pigment: pts [[u, v, radiusWorld, amount], …]
  splat(pts, od) {
    const T = this.T, [wx, wy] = this.world();
    for (let i = 0; i < pts.length; i += 16) {
      const chunk = pts.slice(i, i + 16);
      const arr = new Float32Array(64);
      chunk.forEach((q, j) => arr.set(q, j * 4));
      this.p.splat.use().i1('uY', 0).f2('uWorld', wx, wy).v4('uPts[0]', arr).f1('uPtN', chunk.length).f3('uOD', ...od);
      this.bind(0, T.Y[0]); this.draw(T.Y[1]); T.Y.reverse();
    }
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
  }

  // lay an image (HTMLImageElement / canvas / ImageBitmap) onto the board as wet paint
  paintImage(img, mix = 1, amount = 1.2) {
    const gl = this.gl, T = this.T;
    const c = document.createElement('canvas');
    c.width = T.yw; c.height = T.yh;
    const g = c.getContext('2d');
    const iw = img.width || img.naturalWidth, ih = img.height || img.naturalHeight;
    const k = Math.max(T.yw / iw, T.yh / ih);           // cover
    g.drawImage(img, (T.yw - iw * k) / 2, (T.yh - ih * k) / 2, iw * k, ih * k);
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.p.image.use().i1('uY', 0).i1('uImg', 1).f1('uMix', mix).f1('uAmt', amount);
    this.bind(0, T.Y[0]);
    this.draw(T.Y[1]); T.Y.reverse();
    gl.deleteTexture(tex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // ── draw ──
  render(dst, cw, ch, view, look, exportMode) {
    const gl = this.gl, T = this.T;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fb : null);
    gl.viewport(0, 0, cw, ch);
    this.p.render.use().i1('uY', 0).f2('uYRes', T.yw, T.yh).f2('uCanvas', cw, ch)
      .f3('uView', view ? view.scale : 1, view ? view.cx : 0, view ? view.cy : 0)
      .f1('uExport', exportMode ? 1 : 0).f1('uMedium', look.medium)
      .f1('uHide', look.hide).f1('uBump', look.bump).f1('uGloss', look.gloss).f1('uLight', look.light)
      .f1('uGrain', look.grain).f1('uWeave', look.weave).f1('uGlow', look.glow).f1('uExposure', look.exposure)
      .f3('uGround', ...look.ground).f3('uBg', ...look.bg).f4('uCursor', ...(look.cursor || [0, 0, 0, 0]))
      .f4('uGrade', look.contrast == null ? 1 : look.contrast, look.saturation == null ? 1 : look.saturation, look.black || 0, look.white == null ? 1 : look.white)
      .i1('uS', 1).f2('uSilView', look.showSil == null ? 1 : look.showSil, look.showHeat == null ? 1 : look.showHeat)
      .i1('uThr', 2).f1('uThrOn', look.threads && T.TH.length ? 1 : 0).f2('uTRes', T.tw, T.th).f2('uPool', look.pool || 0, look.poolWidth || 1.5);
    this.bind(0, T.Y[0]); this.bind(1, T.S[0]); this.bind(2, T.TH.length ? T.TH[0] : null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // board image at scale × paint resolution -> { width, height, data (RGBA, top row first) }
  exportPixels(scale, look) {
    const gl = this.gl, T = this.T;
    let W = Math.round(T.yw * scale), H = Math.round(T.yh * scale);
    const k = Math.min(1, Math.min(this.maxRB, this.maxTex, 8192) / Math.max(W, H));
    W = Math.floor(W * k); H = Math.floor(H * k);
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    this.render({ fb }, W, H, null, look, true);
    const raw = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb); gl.deleteTexture(t);
    const data = new Uint8ClampedArray(W * H * 4);
    const row = W * 4;
    for (let y = 0; y < H; y++) data.set(raw.subarray((H - 1 - y) * row, (H - y) * row), y * row);
    return { width: W, height: H, data };
  }

  // paint field readback (tests): Float32 RGBA or null
  readPaint() {
    const gl = this.gl, o = this.T.Y[0];
    gl.bindFramebuffer(gl.FRAMEBUFFER, o.fb);
    const out = new Float32Array(o.w * o.h * 4);
    try { gl.readPixels(0, 0, o.w, o.h, gl.RGBA, gl.FLOAT, out); } catch (e) { return null; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return gl.getError() === gl.NO_ERROR ? out : null;
  }
}
