// Nephele — GLSL ES 1.00 sources (WebGL1).
//
// Fields (float / half-float RGBA, NEAREST — bilinear is done by hand, so no float-linear extension is needed):
//   V   velocity   rg = velocity in velocity-grid texels per second
//   P   pressure   r     D divergence   r     C curl   r
//   Y   paint      rgb = Σ amount·OD (optical density, premultiplied)   a = amount of paint
//   E   emitter    RGBA8, paint resolution: rgb = pigment colour (sRGB), a = log density of the attractor. Built on the
//                  GPU: the chaos-game points are drawn additively (PTS_VS/PTS_FS) into ACC (rgb = Σ colour, a = count),
//                  which decays by the persistence each frame; TONE maps it to E. (Fallback without blendable float
//                  targets: the CPU histogram at velocity resolution, as before.)
//   Th  threads    blendable float, premultiplied, up to 2× paint resolution: pigment threads drawn by tracer particles
//                  riding the flow (THR_STEP / THR_VS / THR_FS), advected like the paint (ADVY + MCC) and faded,
//                  composited over the paint in RENDER
//   W   wind       RGBA8: rg = mean orbit jump direction (0.5 = 0)
//   S   silicone   r = silicone in the paint   g = heat   b = cell potential C (px²)   a = fresh silicone (just dropped)
//
// Cells (no automatic cells): they nucleate only where the user put silicone and/or heat — silicone drops pop a
// few where they land, the heat gun blooms them where there is silicone (and rarely without). A cell is a blob
// in C; the paint (only the paint, not the incompressible fluid) is displaced by v = −k∇C in conservative form,
// so the centre thins (div v = −kΔC > 0) and the rim thickens into a lacy ring; the opening fills with the
// "lower paint" colour.
//
// Paint mixes like pigment: the colour of a mix is exp(-Σ a·OD / Σ a), the same Beer–Lambert model as Chysis.
//
// The IFS drives the paint three ways, all blended every step:
//   seed      the attractor's density pours paint in (flame-style log density, coloured by the colour walk)
//   force     each map pulls the fluid toward its own image (f(q) − q), optionally turned into swirl; plus a
//             generalised Pickover gnarl field (wave types, layouts, octaves) and curl-noise turbulence; plus "orbit wind" along the chaos game's jumps
//   feedback  the Hutchinson operator on the paint itself: Σ p_i · Y(f_i⁻¹ p) / |det f_i| (affine part)

export const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const HEAD = `
precision highp float;
varying vec2 vUv;
// manual bilinear in uv space (texture is NEAREST); res = texel count
vec4 bl(sampler2D t, vec2 uv, vec2 res){
  vec2 q = clamp(uv * res, vec2(0.5), res - 0.5) - 0.5;
  vec2 i = floor(q); vec2 f = q - i;
  vec2 px = 1.0 / res;
  vec2 a0 = (i + 0.5) * px;
  vec4 a = texture2D(t, a0), b = texture2D(t, a0 + vec2(px.x, 0.0));
  vec4 c = texture2D(t, a0 + vec2(0.0, px.y)), d = texture2D(t, a0 + px);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
`;

const IFS = `
#define MAXMAPS 8
uniform vec4 uMA[MAXMAPS];   // a b c d
uniform vec4 uMB[MAXMAPS];   // e f, variation weight, variation index
uniform vec4 uIA[MAXMAPS];   // inverse linear part
uniform vec4 uIB[MAXMAPS];   // inverse translation, 1/|det|, probability
uniform float uMapN;
uniform vec2 uIfsC, uIfsO;   // world = (q - c) * zoom + o
uniform float uIfsZ;
uniform vec2 uWorld;         // world half extents (aspect): uv -> world = (uv*2-1)*uWorld

vec2 uv2w(vec2 uv){ return (uv * 2.0 - 1.0) * uWorld; }
vec2 w2uv(vec2 w){ return (w / uWorld) * 0.5 + 0.5; }
vec2 w2q(vec2 w){ return (w - uIfsO) / uIfsZ + uIfsC; }
vec2 q2w(vec2 q){ return (q - uIfsC) * uIfsZ + uIfsO; }

float tclamp(float x){ return clamp(tan(x), -4.0, 4.0); }
vec2 variation(float k, vec2 p){
  float r2 = max(dot(p, p), 1e-6), r = sqrt(r2);
  if (k < 0.5) return p;
  if (k < 1.5) return sin(p);
  if (k < 2.5) return p / max(r2, 0.01);
  if (k < 3.5) { float s = sin(r2), c = cos(r2); return vec2(p.x * s - p.y * c, p.x * c + p.y * s); }
  if (k < 4.5) return vec2((p.x - p.y) * (p.x + p.y), 2.0 * p.x * p.y) / r;
  if (k < 5.5) return vec2(atan(p.x, p.y) / 3.14159265, r - 1.0);
  if (k < 6.5) return p * (4.0 / (r2 + 4.0));
  if (k < 7.5) { float t = atan(p.x, p.y) * 0.5; return sqrt(r) * vec2(cos(t), sin(t)); }
  return vec2(p.x - 0.35 * sin(p.y + tclamp(3.0 * p.y)), p.y - 0.35 * sin(p.x + tclamp(3.0 * p.x)));
}
vec2 applyMap(vec4 A, vec4 B, vec2 q){
  vec2 p = vec2(A.x * q.x + A.y * q.y, A.z * q.x + A.w * q.y) + B.xy;
  if (B.z > 0.0) p = mix(p, variation(B.w, p), B.z);
  return p;
}
`;

// ── external forces: IFS pull / swirl, gnarl field, curl-noise turbulence, orbit wind, tool ──
export const FORCE = HEAD + IFS + `
uniform sampler2D uV, uE, uW;
uniform vec2 uVRes;
uniform float uDt, uTime;
uniform vec4 uIfsF;     // strength, swirl, sharpness, 0
uniform vec4 uGnarl;    // strength, scale, a, b
uniform vec2 uGnarlDrift;
uniform vec4 uGnarl2;   // inner wave, outer wave, layout, inner amount
uniform vec4 uGnarl3;   // angle (rad), petals, octaves, octave spacing
uniform float uGnarlWob;
uniform vec3 uTurb;     // strength, scale, speed
uniform float uWind;    // orbit wind strength
uniform vec4 uTool;     // pos uv, radius (uv of short side), strength
uniform vec4 uTool2;    // drag velocity (world / s), type (1 paint 2 push 3 swirl), 0
uniform float uPxW;     // velocity texels per world unit

float vn(vec2 x){
  vec2 i = floor(x), f = x - i; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + 1.0), f.x), f.y);
}
float fbm(vec2 p, float t){
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { s += a * vn(p + vec2(t * 0.7, -t * 0.5) * float(i + 1)); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}

// ── gnarl waves (engine/gnarl.js mirrors these for the preview) ──
float tanhc(float x){ float e = exp(2.0 * clamp(x, -10.0, 10.0)); return (e - 1.0) / (e + 1.0); }
float triw(float x){ return asin(sin(x)) * 0.63662; }                 // triangle, ±1, period 2π
// inner wave: what replaces tan(a x)
float innerW(float k, float x){
  if (k < 0.5) return tclamp(x);
  if (k < 1.5) return 2.0 * sin(x);
  if (k < 2.5) return 2.0 * triw(x);
  if (k < 3.5) return 1.6 * tanhc(4.0 * sin(x));
  if (k < 4.5) return 4.0 * (fract(x * 0.15915494) - 0.5);
  if (k < 5.5) return clamp(tan(1.4 * sin(x)), -4.0, 4.0);
  return 0.0;
}
// outer wave: what replaces the outer sin
float outerW(float k, float x){
  if (k < 0.5) return sin(x);
  if (k < 1.5) return triw(x);
  if (k < 2.5) return tanhc(3.0 * sin(x));
  float s = sin(x); return s * abs(s) * 1.4;                            // ridged
}
vec2 gnarlXY(vec2 g, float a, float b){
  float c = uGnarl2.w;
  return vec2(-outerW(uGnarl2.y, g.y + c * innerW(uGnarl2.x, a * g.y)), outerW(uGnarl2.y, g.x + c * innerW(uGnarl2.x, b * g.x)));
}
vec2 rot2(vec2 p, float t){ float c = cos(t), s = sin(t); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
// layout: 0 straight, 1 polar rosette, 2 mirrored, 3 woven (two crossed copies)
vec2 gnarlField(vec2 p, float a, float b){
  float L = uGnarl2.z;
  vec2 g = rot2(p, -uGnarl3.x);
  vec2 v;
  if (L < 0.5) v = gnarlXY(g, a, b);
  else if (L < 1.5) {
    float r = length(g), ph = atan(g.y, g.x);
    vec2 q = vec2(r * 2.0, ph * uGnarl3.y);                             // (radius, petals·angle)
    vec2 f = gnarlXY(q, a, b);
    vec2 er = g / max(r, 1e-4), et = vec2(-er.y, er.x);
    v = (f.x * er + f.y * et) * smoothstep(0.0, 0.25, r);
  }
  else if (L < 2.5) { vec2 sg = sign(g + 1e-6); v = gnarlXY(abs(g), a, b) * sg; }
  else v = 0.7 * (gnarlXY(g, a, b) + rot2(gnarlXY(rot2(g, -0.7854) * 1.3, b, a), 0.7854));
  return rot2(v, uGnarl3.x);
}

void main(){
  vec2 v = texture2D(uV, vUv).xy;
  vec2 w = uv2w(vUv);
  vec2 F = vec2(0.0);

  // IFS: each map pulls toward its own image; the closest images win (softmax on the jump length)
  if (uIfsF.x != 0.0 && uMapN > 0.5) {
    vec2 q = w2q(w);
    vec2 acc = vec2(0.0); float ws = 0.0;
    for (int i = 0; i < MAXMAPS; i++) {
      if (float(i) >= uMapN) break;
      vec2 d = applyMap(uMA[i], uMB[i], q) - q;
      float l2 = dot(d, d);
      float wt = uIB[i].w * exp(-l2 * uIfsF.z);
      vec2 dir = mix(d, vec2(-d.y, d.x), uIfsF.y);
      acc += wt * dir; ws += wt;
    }
    vec2 f = acc / max(ws, 1e-6) * uIfsZ;
    float l = length(f);
    if (l > 1.5) f *= 1.5 / l;
    F += f * uIfsF.x;
  }
  // gnarl field (Pickover: x -= sin(y + tan(a y)), y -= sin(x + tan(b x))), generalised — see gnarlField
  if (uGnarl.x != 0.0) {
    float a = uGnarl.z * (1.0 + uGnarlWob * 0.35 * sin(uTime * 0.61));
    float b = uGnarl.w * (1.0 + uGnarlWob * 0.35 * cos(uTime * 0.47));
    vec2 acc = vec2(0.0); float amp = 1.0, sc = uGnarl.y, norm = 0.0;
    for (int o = 0; o < 3; o++) {
      if (float(o) >= uGnarl3.z) break;
      acc += amp * gnarlField(w * sc + uGnarlDrift * (1.0 + 0.37 * float(o)), a, b);
      norm += amp; amp *= 0.55; sc *= uGnarl3.w;
    }
    F += uGnarl.x * acc / max(norm, 1e-3);
  }
  // curl noise turbulence
  if (uTurb.x != 0.0) {
    vec2 p = w * uTurb.y; float e = 0.05, t = uTime * uTurb.z;
    float n1 = fbm(p + vec2(0.0, e), t), n2 = fbm(p - vec2(0.0, e), t);
    float n3 = fbm(p + vec2(e, 0.0), t), n4 = fbm(p - vec2(e, 0.0), t);
    F += uTurb.x * vec2(n1 - n2, -(n3 - n4)) / (2.0 * e) * 0.6;
  }
  // orbit wind: the fluid is pushed along the chaos game's jumps, where the attractor is dense
  if (uWind != 0.0) {
    vec4 e = texture2D(uE, vUv);
    vec2 dir = texture2D(uW, vUv).xy * 2.0 - 1.0;
    F += uWind * dir * e.a;
  }
  // tools
  if (uTool2.z > 0.5) {
    vec2 d = (vUv - uTool.xy) * uWorld * 2.0;   // world units
    float R = max(uTool.z, 1e-3);
    float fall = exp(-dot(d, d) / (R * R));
    if (uTool2.z < 2.5) F += uTool2.xy * fall * uTool.w * 6.0;
    else if (uTool2.z < 3.5) { float r = length(d); F += vec2(-d.y, d.x) / max(r, 1e-3) * fall * uTool.w * 2.5 * smoothstep(0.0, 0.3 * R, r); }
    else if (uTool2.z < 4.5) {
      // heat gun: a gentle breath of hot air along the stroke (smooth: pixel noise here would shred the cells)
      F += uTool2.xy * 0.02 * fall * uTool.w;
    }
  }
  v += F * uPxW * uDt;
  gl_FragColor = vec4(v, 0.0, 1.0);
}
`;

export const CURL = HEAD + `
uniform sampler2D uV; uniform vec2 uPx;
void main(){
  float L = texture2D(uV, vUv - vec2(uPx.x, 0.0)).y, R = texture2D(uV, vUv + vec2(uPx.x, 0.0)).y;
  float T = texture2D(uV, vUv + vec2(0.0, uPx.y)).x, B = texture2D(uV, vUv - vec2(0.0, uPx.y)).x;
  gl_FragColor = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0);
}
`;

export const VORT = HEAD + `
uniform sampler2D uV, uC; uniform vec2 uPx; uniform float uCurl, uDt;
void main(){
  float L = texture2D(uC, vUv - vec2(uPx.x, 0.0)).x, R = texture2D(uC, vUv + vec2(uPx.x, 0.0)).x;
  float T = texture2D(uC, vUv + vec2(0.0, uPx.y)).x, B = texture2D(uC, vUv - vec2(0.0, uPx.y)).x;
  float C = texture2D(uC, vUv).x;
  vec2 f = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  f /= length(f) + 1e-4;
  f *= uCurl * C; f.y *= -1.0;
  vec2 v = texture2D(uV, vUv).xy + f * uDt;
  v = clamp(v, vec2(-1000.0), vec2(1000.0));
  gl_FragColor = vec4(v, 0.0, 1.0);
}
`;

export const DIV = HEAD + `
uniform sampler2D uV; uniform vec2 uPx;
void main(){
  vec2 C = texture2D(uV, vUv).xy;
  float L = texture2D(uV, vUv - vec2(uPx.x, 0.0)).x, R = texture2D(uV, vUv + vec2(uPx.x, 0.0)).x;
  float T = texture2D(uV, vUv + vec2(0.0, uPx.y)).y, B = texture2D(uV, vUv - vec2(0.0, uPx.y)).y;
  // walls: reflect the normal velocity
  if (vUv.x - uPx.x < 0.0) L = -C.x;
  if (vUv.x + uPx.x > 1.0) R = -C.x;
  if (vUv.y + uPx.y > 1.0) T = -C.y;
  if (vUv.y - uPx.y < 0.0) B = -C.y;
  gl_FragColor = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0);
}
`;

export const SCALE = HEAD + `
uniform sampler2D uSrcT; uniform float uK;
void main(){ gl_FragColor = texture2D(uSrcT, vUv) * uK; }
`;

export const JACOBI = HEAD + `
uniform sampler2D uP, uD; uniform vec2 uPx;
void main(){
  float L = texture2D(uP, vUv - vec2(uPx.x, 0.0)).x, R = texture2D(uP, vUv + vec2(uPx.x, 0.0)).x;
  float T = texture2D(uP, vUv + vec2(0.0, uPx.y)).x, B = texture2D(uP, vUv - vec2(0.0, uPx.y)).x;
  float d = texture2D(uD, vUv).x;
  gl_FragColor = vec4((L + R + B + T - d) * 0.25, 0.0, 0.0, 1.0);
}
`;

export const GRAD = HEAD + `
uniform sampler2D uP, uV; uniform vec2 uPx;
void main(){
  float L = texture2D(uP, vUv - vec2(uPx.x, 0.0)).x, R = texture2D(uP, vUv + vec2(uPx.x, 0.0)).x;
  float T = texture2D(uP, vUv + vec2(0.0, uPx.y)).x, B = texture2D(uP, vUv - vec2(0.0, uPx.y)).x;
  vec2 v = texture2D(uV, vUv).xy - vec2(R - L, T - B);
  gl_FragColor = vec4(v, 0.0, 1.0);
}
`;

// semi-Lagrangian velocity self-advection (midpoint) with dissipation
export const ADVV = HEAD + `
uniform sampler2D uV; uniform vec2 uVRes; uniform float uDt, uKeep;
void main(){
  vec2 px = 1.0 / uVRes;
  vec2 v0 = texture2D(uV, vUv).xy;
  vec2 v1 = bl(uV, vUv - 0.5 * uDt * v0 * px, uVRes).xy;
  vec2 v = bl(uV, vUv - uDt * v1 * px, uVRes).xy;
  gl_FragColor = vec4(v * uKeep, 0.0, 1.0);
}
`;

// paint sources + feedback (before advection)
export const DYEFX = HEAD + IFS + `
uniform sampler2D uY, uE;
uniform vec2 uYRes;
uniform float uDt;
uniform vec2 uSeed;      // strength, contrast unused (0)
uniform float uFeed;     // feedback mix per second
uniform float uBleed;    // pigment diffusion
uniform float uKeep;     // fade per step
uniform float uMaxA;
uniform vec4 uTool;      // pos uv, radius world, strength
uniform vec4 uTool2;     // vel, type, 0
uniform vec3 uToolOD;    // brush pigment

vec3 od(vec3 c){ vec3 l = pow(max(c, 0.0), vec3(2.2)); return -log(clamp(l, 0.004, 0.9995)); }

void main(){
  vec2 px = 1.0 / uYRes;
  vec4 y = texture2D(uY, vUv);
  if (uBleed > 0.0) {
    vec4 nb = texture2D(uY, vUv + vec2(px.x, 0.0)) + texture2D(uY, vUv - vec2(px.x, 0.0))
            + texture2D(uY, vUv + vec2(0.0, px.y)) + texture2D(uY, vUv - vec2(0.0, px.y));
    y += uBleed * (nb - 4.0 * y);
  }
  // feedback: Hutchinson operator on the paint (mass-conserving push-forward of each map)
  if (uFeed > 0.0 && uMapN > 0.5) {
    vec2 q = w2q(uv2w(vUv));
    vec4 h = vec4(0.0);
    for (int i = 0; i < MAXMAPS; i++) {
      if (float(i) >= uMapN) break;
      vec4 A = uIA[i], B = uIB[i];
      vec2 qi = vec2(A.x * q.x + A.y * q.y, A.z * q.x + A.w * q.y) + B.xy;
      vec2 uv = w2uv(q2w(qi));
      if (uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0) h += B.w * B.z * bl(uY, uv, uYRes);
    }
    y = mix(y, h, clamp(uFeed * uDt, 0.0, 0.5));
  }
  // seed: the attractor pours paint in
  if (uSeed.x > 0.0) {
    vec4 e = texture2D(uE, vUv);
    float amt = e.a * uSeed.x * uDt;
    y += vec4(od(e.rgb) * amt, amt);
  }
  // brush
  if (uTool2.z > 0.5 && uTool2.z < 1.5) {
    vec2 d = (vUv - uTool.xy) * uWorld * 2.0;
    float R = max(uTool.z, 1e-3);
    float amt = exp(-dot(d, d) / (0.35 * R * R)) * uTool.w * 3.0 * uDt;
    y += vec4(uToolOD * amt, amt);
  }
  y *= uKeep;
  if (y.a > uMaxA) y *= uMaxA / y.a;
  y = max(y, 0.0);
  gl_FragColor = y;
}
`;

// MacCormack paint advection (keeps filaments sharp). Predictor -> X, corrector clamps to the departure cell.
export const ADVY = HEAD + `
uniform sampler2D uV, uY; uniform vec2 uVRes, uYRes; uniform float uDt, uDir;
vec2 vel(vec2 uv){ return bl(uV, uv, uVRes).xy / uVRes; }   // uv per second
void main(){
  vec2 v0 = vel(vUv);
  vec2 v1 = vel(vUv - 0.5 * uDt * uDir * v0);
  gl_FragColor = bl(uY, vUv - uDt * uDir * v1, uYRes);
}
`;
export const MCC = HEAD + `
uniform sampler2D uV, uY, uYh, uYb; uniform vec2 uVRes, uYRes; uniform float uDt;
vec2 vel(vec2 uv){ return bl(uV, uv, uVRes).xy / uVRes; }
void main(){
  vec2 v0 = vel(vUv);
  vec2 v1 = vel(vUv - 0.5 * uDt * v0);
  vec2 dep = vUv - uDt * v1;
  vec4 fh = texture2D(uYh, vUv);
  vec4 r = fh + 0.5 * (texture2D(uY, vUv) - texture2D(uYb, vUv));
  vec2 px = 1.0 / uYRes;
  vec2 q = clamp(dep * uYRes, vec2(0.5), uYRes - 0.5) - 0.5;
  vec2 a0 = (floor(q) + 0.5) * px;
  vec4 a = texture2D(uY, a0), b = texture2D(uY, a0 + vec2(px.x, 0.0)), c = texture2D(uY, a0 + vec2(0.0, px.y)), d = texture2D(uY, a0 + px);
  gl_FragColor = max(clamp(r, min(min(a, b), min(c, d)), max(max(a, b), max(c, d))), 0.0);
}
`;

// spatter / splats: up to 16 dots of one pigment
export const SPLAT = HEAD + `
uniform sampler2D uY; uniform vec2 uWorld;
uniform vec4 uPts[16];   // uv.xy, radius (world), amount
uniform float uPtN;
uniform vec3 uOD;
void main(){
  vec4 y = texture2D(uY, vUv);
  for (int i = 0; i < 16; i++) {
    if (float(i) >= uPtN) break;
    vec4 p = uPts[i];
    vec2 d = (vUv - p.xy) * uWorld * 2.0;
    float k = (1.0 - smoothstep(0.55 * p.z, p.z, length(d))) * p.w;
    y += vec4(uOD * k, k);
  }
  gl_FragColor = y;
}
`;

// lay an image onto the board as wet paint
export const IMAGE = HEAD + `
uniform sampler2D uY, uImg; uniform float uMix, uAmt;
void main(){
  vec4 y = texture2D(uY, vUv);
  vec4 c = texture2D(uImg, vec2(vUv.x, 1.0 - vUv.y));
  vec3 l = pow(max(c.rgb, 0.0), vec3(2.2));
  vec3 od = -log(clamp(l, 0.004, 0.9995));
  float k = uMix * c.a;
  gl_FragColor = mix(y, vec4(od * uAmt, uAmt), k);
}
`;

export const COPY = HEAD + `
uniform sampler2D uSrcT;
void main(){ gl_FragColor = texture2D(uSrcT, vUv); }
`;
export const RESAMPLE = HEAD + `
uniform sampler2D uSrcT; uniform vec2 uSrcRes;
void main(){ gl_FragColor = bl(uSrcT, vUv, uSrcRes); }
`;

// silicone / heat / cell field: advect, sources, decay, nucleation
export const SIL = HEAD + `
uniform sampler2D uS, uV, uY, uE;
uniform vec2 uVRes, uYRes, uWorld;
uniform float uDt, uSeedSil, uBrushSil, uStepSeed;
uniform vec4 uTool;      // pos uv, radius world, strength
uniform vec4 uTool2;     // vel, type, 0
uniform vec4 uSilPts[16];  // uv.xy, radius (world), amount
uniform float uSilN;
uniform vec4 uCell;      // heat rate, drop spawn rate, base radius (px), lace
uniform vec2 uCell2;     // grid (px), decay (1/s)

void main(){
  vec2 vel = bl(uV, vUv, uVRes).xy / uVRes;
  vec4 s = bl(uS, vUv - uDt * vel, uYRes);
  // heat stays where the gun put it (not carried by the flow) and fades in about half a second
  s.g = texture2D(uS, vUv).g * exp(-2.2 * uDt);
  float tr = s.a * min(1.0, 0.8 * uDt);          // fresh silicone soaks into the paint over a second or two
  s.r += tr; s.a -= tr;
  s.b *= exp(-uCell2.y * uDt);                   // a cell sets
  s.r *= exp(-0.02 * uDt);
  // silicone carried by the IFS pour and the brush
  s.r += texture2D(uE, vUv).a * uSeedSil * uDt * 0.6;
  vec2 d = (vUv - uTool.xy) * uWorld * 2.0;
  float Rt = max(uTool.z, 1e-3);
  if (uTool2.z > 0.5 && uTool2.z < 1.5) s.r += uBrushSil * exp(-dot(d, d) / (0.35 * Rt * Rt)) * uTool.w * 3.0 * uDt;
  if (uTool2.z > 3.5 && uTool2.z < 4.5) s.g = min(3.0, s.g + exp(-dot(d, d) / (Rt * Rt)) * uTool.w * 2.5 * uDt);
  for (int i = 0; i < 16; i++) {
    if (float(i) >= uSilN) break;
    vec4 q = uSilPts[i];
    float k = 1.0 - smoothstep(0.6 * q.z, q.z, length((vUv - q.xy) * uWorld * 2.0));
    s.a += k * q.w;
  }
  // nucleation: at most one cell per grid square per step, decided identically by every pixel of the square
  vec2 off = fract(vec2(uStepSeed * 0.1237, uStepSeed * 0.3711)) * uCell2.x;   // grid moves every step: no seams
  vec2 pp = vUv * uYRes + off;
  vec2 g = floor(pp / uCell2.x);
  float r0 = hash12(g * 1.37 + uStepSeed), r1 = hash12(g + 17.1 + uStepSeed * 0.7);
  float r2 = hash12(g + 41.3 + uStepSeed * 1.3), r3 = hash12(g + 7.7 + uStepSeed * 0.31);
  float rad = min(uCell.z * (0.5 + 2.0 * r3 * r3), 0.27 * uCell2.x);
  vec2 c = (g + 0.5) * uCell2.x + (vec2(r1, r2) * 2.0 - 1.0) * max(0.0, 0.5 * uCell2.x - 1.8 * rad);
  vec2 cuv = (c - off) / uYRes;
  vec4 sc = texture2D(uS, cuv);
  float paint = smoothstep(0.03, 0.3, texture2D(uY, cuv).a);
  // cells need real heat (a threshold, so the fading tail where the gun has been does nothing) on silicone;
  // uCell.y > 0 only when "drops pop cells on their own" is ticked
  float hot = smoothstep(0.25, 0.9, sc.g);
  float p = (uCell.x * hot * (0.02 + sc.r + sc.a) + uCell.y * smoothstep(0.05, 0.6, sc.a)) * paint * uDt;
  if (r0 < p) {
    vec2 dd = pp - c; float dist = length(dd), ang = atan(dd.y, dd.x);
    // the cell: a paraboloid C = ½R²(1 − d²/R²). Its Laplacian is −2 everywhere inside, so the paint thins evenly
    // into a flat-floored opening, and the kink at d = R piles the pushed paint into a crisp rim. (An
    // angle-dependent outline would herd paint into radial spokes, so the outline stays round.)
    float add = 0.5 * max(0.0, rad * rad - dist * dist);
    // lacing: a ring of tiny satellite cells strung around the rim
    if (uCell.w > 0.0) {
      float sr = max(0.9, rad * 0.22);
      for (int j = 0; j < 9; j++) {
        float hj = hash12(g + vec2(float(j) * 3.1, uStepSeed));
        float a2 = (float(j) + 0.6 * hj) * 0.6981;               // 2π/9 with jitter
        float dj = rad * (1.15 + 0.35 * hash12(g + vec2(uStepSeed, float(j) * 5.3)));
        vec2 sp = c + dj * vec2(cos(a2), sin(a2));
        float e = length(pp - sp);
        if (hj < uCell.w * 0.7) add += 0.5 * max(0.0, sr * sr - e * e);
      }
    }
    s.b += add;
    // the cell uses up the silicone around it, so the next cells open elsewhere instead of piling up here
    float used = exp(-dist * dist / (2.6 * rad * rad));
    s.r *= 1.0 - 0.9 * used; s.a *= 1.0 - 0.95 * used;
  }
  gl_FragColor = max(s, 0.0);
}
`;

// cells move the paint: v = -k grad C (px/s), conservative, opening filled with the lower paint
export const CELLY = HEAD + `
uniform sampler2D uY, uS;
uniform vec2 uYRes;
uniform float uDt, uCellK, uReveal;
uniform vec3 uRevealOD;
void main(){
  vec2 px = 1.0 / uYRes;
  // a 2-px stencil: the cell field's slope and curvature without pixel-scale noise
  float C = texture2D(uS, vUv).b;
  float L = texture2D(uS, vUv - vec2(2.0 * px.x, 0.0)).b, R = texture2D(uS, vUv + vec2(2.0 * px.x, 0.0)).b;
  float B = texture2D(uS, vUv - vec2(0.0, 2.0 * px.y)).b, T = texture2D(uS, vUv + vec2(0.0, 2.0 * px.y)).b;
  if (max(max(C, L), max(max(R, B), T)) < 1e-4) { gl_FragColor = texture2D(uY, vUv); return; }
  vec2 v = -uCellK * 0.25 * vec2(R - L, T - B);
  float lap = 0.25 * (L + R + B + T - 4.0 * C);
  vec4 y = bl(uY, vUv - uDt * v * px, uYRes);
  float thin = clamp(-uCellK * lap * uDt, -0.3, 0.5);
  vec4 o = y * (1.0 - thin);
  // the lower paint rises into the opening (settles at about 2 × reveal paint units: opaque)
  if (thin > 0.0) o += vec4(uRevealOD, 1.0) * thin * uReveal * 2.0;
  gl_FragColor = max(o, 0.0);
}
`;

// ── full-resolution pour ──
export const PTS_VS = `
attribute vec3 aPt;          // u, v, palette position
varying float vC;
void main(){ vC = aPt.z; gl_Position = vec4(aPt.xy * 2.0 - 1.0, 0.0, 1.0); gl_PointSize = 1.0; }
`;
export const PTS_FS = `
precision highp float;
uniform sampler2D uLut;      // 256×1 palette
varying float vC;
void main(){ gl_FragColor = vec4(texture2D(uLut, vec2(clamp(vC, 0.0, 1.0) * 0.99609 + 0.00195, 0.5)).rgb, 1.0); }
`;
// ACC (Σ colour, count) -> emitter: colour = mean, a = log density / log of the reference density, ^contrast
export const TONE = HEAD + `
uniform sampler2D uAcc; uniform float uRef, uContrast; uniform vec2 uPx;
void main(){
  // a ~1 px smoothing: sparse hits join up, edges stay sharp (the old emitter was 2 px and upsampled)
  vec4 a = 0.4 * texture2D(uAcc, vUv) + 0.15 * (texture2D(uAcc, vUv + vec2(uPx.x, 0.0)) + texture2D(uAcc, vUv - vec2(uPx.x, 0.0))
         + texture2D(uAcc, vUv + vec2(0.0, uPx.y)) + texture2D(uAcc, vUv - vec2(0.0, uPx.y)));
  if (a.a < 1e-3) { gl_FragColor = vec4(0.0); return; }
  float d = clamp(log(1.0 + 4.0 * a.a) / log(1.0 + 4.0 * uRef), 0.0, 1.0);
  gl_FragColor = vec4(clamp(a.rgb / a.a, 0.0, 1.0), pow(d, uContrast));
}
`;

// ── pigment threads ──
// particle state (float, S×S): xy = position (uv), zw = anchor — where the particle's last drawn segment ended.
// A segment anchor -> position is drawn only once it is ≥ 1.2 thread px long (a line shorter than a pixel mostly
// rasterises to nothing, and a particle moves a fraction of a pixel per step); then the anchor moves up.
export const THR_STEP = HEAD + `
uniform sampler2D uP, uV; uniform vec2 uVRes, uTRes; uniform float uDt, uTime, uRespawn;
void main(){
  vec4 p = texture2D(uP, vUv);
  vec2 x = p.xy;
  vec2 anchor = length((p.xy - p.zw) * uTRes) >= 1.2 ? p.xy : p.zw;   // drawn last step -> start the next one there
  vec2 v0 = bl(uV, x, uVRes).xy / uVRes;
  vec2 v1 = bl(uV, x + 0.5 * uDt * v0, uVRes).xy / uVRes;
  vec2 nx = x + uDt * v1;
  float h = hash12(vUv * 431.7 + fract(uTime * 0.731) * 97.0);
  bool fresh = p.x < 0.0 || nx.x <= 0.0 || nx.y <= 0.0 || nx.x >= 1.0 || nx.y >= 1.0 || h < uRespawn * uDt;
  if (fresh) {
    vec2 r = vec2(hash12(vUv * 913.1 + uTime), hash12(vUv * 271.9 - uTime * 1.37));
    gl_FragColor = vec4(r, r);                       // anchor = pos: nothing drawn until it has moved
  } else gl_FragColor = vec4(nx, anchor);
}
`;
export const THR_VS = `
attribute float aIdx;        // 2 per particle: 0 = anchor end, 1 = current end
uniform sampler2D uP; uniform float uS; uniform vec2 uTRes;
varying float vId;
void main(){
  float i = floor(aIdx * 0.5), e = aIdx - 2.0 * i;
  vec2 st = (vec2(mod(i, uS), floor(i / uS)) + 0.5) / uS;
  vec4 p = texture2D(uP, st);
  vec2 x = e > 0.5 ? p.xy : p.zw;
  vId = i;
  // not yet a pixel long (or just respawned): park both ends off screen, nothing is drawn
  if (length((p.xy - p.zw) * uTRes) < 1.2) x = vec2(-2.0);
  gl_Position = vec4(x * 2.0 - 1.0, 0.0, 1.0);
}
`;
// colour from the paint under the thread: deeper / lighter of the same pigment, a palette colour, or a fixed colour
export const THR_FS = `
precision highp float;
uniform sampler2D uY, uLut; uniform vec2 uTRes;
uniform float uMode, uAmt, uHide; uniform vec3 uCol;
varying float vId;
float hash11(float n){ return fract(sin(n * 12.9898) * 43758.5453); }
void main(){
  vec2 uv = gl_FragCoord.xy / uTRes;
  vec4 y = texture2D(uY, uv);
  float a = max(y.a, 0.0);
  vec3 pig = exp(-y.rgb / max(a, 1e-4));                 // linear reflectance of the paint here
  vec3 c;
  if (uMode < 0.5) c = pig * pig * 0.85;                   // deeper: twice the pigment
  else if (uMode < 1.5) c = mix(pig, vec3(1.0), 0.55);     // lighter
  else if (uMode < 2.5) c = pow(texture2D(uLut, vec2(hash11(vId) * 0.99609 + 0.00195, 0.5)).rgb, vec3(2.2));
  else c = pow(uCol, vec3(2.2));
  // as visible as the paint it lies in: weighted by coverage (thin paint is opaque at a high hiding power)
  float cover = 1.0 - exp(-a * uHide);
  float al = uAmt * smoothstep(0.0, 0.35, cover) * (0.55 + 0.45 * hash11(vId + 7.0));
  gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), al);
}
`;
export const RENDER = HEAD + `
uniform sampler2D uY;
uniform vec2 uYRes, uCanvas;
uniform vec3 uView;        // sim px per canvas px, centre (sim px)
uniform float uExport;
uniform float uMedium;     // 0 acrylic (opaque), 1 ink (glaze), 2 light (additive)
uniform float uHide, uBump, uGloss, uLight, uGrain, uWeave, uGlow, uExposure;
uniform vec3 uGround, uBg; // sRGB
uniform vec4 uCursor;      // centre (sim px), radius (sim px), alpha
uniform vec4 uGrade;       // contrast (S-curve), saturation, black point, white point — on the display image
uniform sampler2D uS;      // silicone: r soaked, g heat, a fresh beads
uniform sampler2D uThr;    // pigment threads (premultiplied sRGB, coverage)
uniform float uThrOn;
uniform vec2 uTRes;        // thread layer resolution
uniform vec2 uPool;        // edge pooling amount, width (paint px)
uniform vec2 uSilView;     // show silicone (0..1), show heat glow (view only)

vec3 toLin(vec3 c){ return pow(max(c, 0.0), vec3(2.2)); }
float hgt(vec2 p){
  float a = bl(uY, p / uYRes, uYRes).a;
  float bead = uSilView.x > 0.0 ? bl(uS, p / uYRes, uYRes).a : 0.0;   // fresh silicone sits as glassy beads
  return log(1.0 + 4.0 * a) / 4.0 + 0.10 * uSilView.x * smoothstep(0.0, 1.0, bead);
}
float vnoise(vec2 x){
  vec2 i = floor(x), f = x - i; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + 1.0), f.x), f.y);
}

void main(){
  vec2 fc = gl_FragCoord.xy;
  vec2 sp; float pxs;
  if (uExport > 0.5) { pxs = uYRes.x / uCanvas.x; sp = fc * pxs; }
  else { pxs = uView.x; sp = (fc - 0.5 * uCanvas) * pxs + uView.yz; }
  vec2 d0 = abs(sp - 0.5 * uYRes) - 0.5 * uYRes;
  float sd = length(max(d0, 0.0)) + min(max(d0.x, d0.y), 0.0);
  float mask = clamp(0.5 - sd / pxs, 0.0, 1.0);
  vec3 col = toLin(uBg);
  if (mask > 0.0) {
    vec2 spc = clamp(sp, vec2(0.5), uYRes - 0.5);
    vec4 y = bl(uY, spc / uYRes, uYRes);
    float a = max(y.a, 0.0);
    // canvas weave + pigment granulation (settles in the weave where paint is thin)
    float weave = 0.5 + 0.5 * sin(spc.x * 1.9) * sin(spc.y * 1.9);
    float gr = vnoise(spc * 0.9) * 0.6 + vnoise(spc * 2.7) * 0.4;
    vec3 ground = toLin(uGround) * (1.0 - uWeave * 0.06 * (1.0 - weave));
    float aG = a * (1.0 + uGrain * (gr - 0.5) * 1.6 * (1.0 - smoothstep(0.2, 2.0, a)));
    aG = max(aG, 0.0);
    vec3 odn = y.rgb / max(a, 1e-4);                   // optical density of the mixed pigment
    // edge pooling: pigment gathers where the paint thins at an edge and along borders between colours
    if (uPool.x > 0.0) {
      float w = uPool.y;
      vec4 l = bl(uY, (spc - vec2(w, 0.0)) / uYRes, uYRes), r = bl(uY, (spc + vec2(w, 0.0)) / uYRes, uYRes);
      vec4 b = bl(uY, (spc - vec2(0.0, w)) / uYRes, uYRes), t = bl(uY, (spc + vec2(0.0, w)) / uYRes, uYRes);
      float ga = length(vec2(r.a - l.a, t.a - b.a)) / (2.0 * w);                       // thickness edge
      vec3 nl = l.rgb / max(l.a, 1e-4), nr = r.rgb / max(r.a, 1e-4), nb = b.rgb / max(b.a, 1e-4), nt = t.rgb / max(t.a, 1e-4);
      float gc = length(vec2(length(nr - nl), length(nt - nb))) / (2.0 * w);          // colour border
      float edge = clamp(ga * 6.0 / (0.3 + a) + gc * 1.5, 0.0, 1.0) * smoothstep(0.02, 0.25, a);
      odn *= 1.0 + 1.4 * uPool.x * edge;
    }
    vec3 pig = exp(-odn);                              // mixed pigment colour (linear reflectance)
    vec3 kOD = odn * aG;
    float cover = 1.0 - exp(-aG * uHide);
    vec3 paint;
    if (uMedium < 0.5) paint = mix(ground, pig, cover);
    else if (uMedium < 1.5) paint = ground * exp(-kOD * uHide * 0.5);
    else paint = ground + pig * cover * uGlow + pig * pig * pow(cover, 3.0) * uGlow * 0.6;
    // pigment threads, finer than the paint grid, lie in the paint (so the relief and gloss below apply to them)
    if (uThrOn > 0.5) {
      vec4 th = bl(uThr, spc / uYRes, uTRes);
      if (th.a > 0.002) paint = mix(paint, toLin(th.rgb / th.a), clamp(th.a, 0.0, 1.0));
    }
    // relief
    float e = max(1.0, pxs) * 1.5;
    float gx = (hgt(spc + vec2(e, 0.0)) - hgt(spc - vec2(e, 0.0))) / (2.0 * e);
    float gy = (hgt(spc + vec2(0.0, e)) - hgt(spc - vec2(0.0, e))) / (2.0 * e);
    vec3 n = normalize(vec3(-gx * uBump * 40.0, -gy * uBump * 40.0, 1.0));
    vec3 L = normalize(vec3(cos(uLight), sin(uLight), 1.3));
    vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
    float diff = 0.86 + 0.2 * dot(n, L);
    float wet = smoothstep(0.02, 0.4, a);
    vec4 sil = bl(uS, spc / uYRes, uYRes);
    float sm = uSilView.x * smoothstep(0.03, 0.6, sil.r + sil.a);     // where the silicone is
    float gl = min(1.0, uGloss + 0.55 * sm);                              // silicone is glossier than paint
    float spec = pow(max(dot(n, H), 0.0), mix(12.0, 140.0, gl)) * gl * 0.6 * max(wet, sm);
    vec3 c = paint * diff + spec;
    c = c * (1.0 + 0.10 * sm * vec3(-0.06, 0.02, 0.08)) + vec3(0.55, 0.75, 1.0) * 0.006 * sm;   // a faint cool sheen, not a coat
    if (uExport < 0.5) c += vec3(1.0, 0.32, 0.04) * 0.22 * uSilView.y * smoothstep(0.05, 1.2, sil.g);   // heat glow (view only)
    c *= uExposure;
    col = mix(col, c, mask);
  }
  float alpha = 1.0;
  if (uExport > 0.5) alpha = 1.0;
  col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
  // grade: levels, then a symmetric S-curve (k = 1 is identity), then saturation around the luma
  col = clamp((col - uGrade.z) / max(uGrade.w - uGrade.z, 0.02), 0.0, 1.0);
  vec3 ck = pow(col, vec3(uGrade.x)), cj = pow(1.0 - col, vec3(uGrade.x));
  col = ck / max(ck + cj, 1e-5);
  float lm = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = clamp(mix(vec3(lm), col, uGrade.y), 0.0, 1.0);
  if (uExport < 0.5 && uCursor.w > 0.0) {
    float dr = abs(length(sp - uCursor.xy) - uCursor.z) / pxs;
    col = mix(col, vec3(0.0), uCursor.w * 0.55 * (1.0 - smoothstep(1.0, 2.4, dr)));
    col = mix(col, vec3(1.0), uCursor.w * 0.9 * (1.0 - smoothstep(0.3, 1.1, dr)));
  }
  gl_FragColor = vec4(col, alpha);
}
`;
