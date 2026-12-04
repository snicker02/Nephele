// Nephele — small WebGL1 helpers (shared shape with Chysis): shader compile, programs, float render targets.

export function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error('Shader compile failed: ' + log);
  }
  return s;
}

export class Program {
  // attr: the one vertex attribute, bound to location 0 (the quad's aPos, or a point / line attribute)
  constructor(gl, vs, fs, attr = 'aPos') {
    this.gl = gl;
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, attr);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Program link failed: ' + gl.getProgramInfoLog(p));
    this.p = p;
    this.loc = new Map();
  }
  use() { this.gl.useProgram(this.p); return this; }
  u(name) {
    if (!this.loc.has(name)) this.loc.set(name, this.gl.getUniformLocation(this.p, name));
    return this.loc.get(name);
  }
  f1(n, v) { const l = this.u(n); if (l) this.gl.uniform1f(l, v); return this; }
  f2(n, a, b) { const l = this.u(n); if (l) this.gl.uniform2f(l, a, b); return this; }
  f3(n, a, b, c) { const l = this.u(n); if (l) this.gl.uniform3f(l, a, b, c); return this; }
  f4(n, a, b, c, d) { const l = this.u(n); if (l) this.gl.uniform4f(l, a, b, c, d); return this; }
  v4(n, arr) { const l = this.u(n); if (l) this.gl.uniform4fv(l, arr); return this; }
  i1(n, v) { const l = this.u(n); if (l) this.gl.uniform1i(l, v); return this; }
}

// Find a float format we can render into: float32 first, then half float.
export function pickFloat(gl) {
  const tryType = (type) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 4, 4, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb); gl.deleteTexture(t);
    return ok;
  };
  if (gl.getExtension('OES_texture_float')) {
    gl.getExtension('WEBGL_color_buffer_float');
    if (tryType(gl.FLOAT)) return { type: gl.FLOAT, name: 'float32' };
  }
  const hf = gl.getExtension('OES_texture_half_float');
  if (hf) {
    gl.getExtension('EXT_color_buffer_half_float');
    if (tryType(hf.HALF_FLOAT_OES)) return { type: hf.HALF_FLOAT_OES, name: 'float16' };
  }
  return null;
}

// Render target: float RGBA, NEAREST (bilinear is done by hand in the shaders, so no float-linear extension is needed)
export function target(gl, w, h, type) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, type, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { t, fb, w, h };
}

// RGBA8 texture we upload from the CPU (LINEAR is always allowed for bytes)
export function byteTex(gl, w, h, data) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data || null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return { t, w, h };
}

// RGBA8 render target, LINEAR (threads layer, emitter)
export function byteTarget(gl, w, h) {
  const o = byteTex(gl, w, h);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, o.t, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  o.fb = fb;
  return o;
}

// A float format we can render into AND blend additively into (for drawing chaos-game points): half float
// (blending comes with EXT_color_buffer_half_float), else float32 with EXT_float_blend. null if neither.
export function pickBlendFloat(gl) {
  const ok = (type) => {
    const o = target(gl, 4, 4, type);
    gl.bindFramebuffer(gl.FRAMEBUFFER, o.fb);
    const good = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(o.fb); gl.deleteTexture(o.t);
    return good;
  };
  const hf = gl.getExtension('OES_texture_half_float');
  if (hf && gl.getExtension('EXT_color_buffer_half_float') && ok(hf.HALF_FLOAT_OES)) return { type: hf.HALF_FLOAT_OES, name: 'float16' };
  if (gl.getExtension('OES_texture_float') && gl.getExtension('WEBGL_color_buffer_float') && gl.getExtension('EXT_float_blend') && ok(gl.FLOAT)) return { type: gl.FLOAT, name: 'float32' };
  return null;
}
