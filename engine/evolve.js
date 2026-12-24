// Nephele — changed copies of a painting's settings (Evolve, More like this) and brand-new ones (Surprise me).
// A look is what main.js lookNow() returns: every setting that shapes the painting, with its palette and its IFS.
// Brad Stefanov (snicker02), MIT.
import { mutate, fit, randomIfs, makeIfs, IFS_PRESETS, VARIATIONS } from './ifs.js?v=1.1.0';
import { PALETTES, randomPalette, rgb2hex } from './palette.js?v=1.1.0';
import { INNER, OUTER, LAYOUT } from './gnarl.js?v=1.1.0';
import { any, nudge } from '../ui/onpicture.js?v=1.1.0';

const may = (p) => Math.random() < p, clone = (o) => JSON.parse(JSON.stringify(o));
// [setting, lowest, highest, step] a change may take it to: narrower than the sliders, where the paint stays good
const FLOW = [['ifsForce', 0, 1.2, 0.01], ['ifsSwirl', -1, 1, 0.01], ['wind', 0, 1.2, 0.01], ['turb', 0.03, 0.6, 0.01], ['turbScale', 0.8, 3.5, 0.05], ['curl', 1, 20, 0.1]];
const POUR = [['seed', 0.5, 1.8, 0.01], ['contrast', 0.9, 1.8, 0.05]];
const GNARL = [['gnarl', 0.3, 1.4, 0.01], ['gnarlScale', 1, 6, 0.05], ['gnarlA', 0.5, 4.5, 0.01], ['gnarlB', 0.5, 4.5, 0.01], ['gnarlC', 0.4, 2, 0.01], ['gnarlAngle', 0, 180, 1]];

// a palette of dark inks (Sumi) can't be seen on a dark board: it goes on paper
const lum = (h) => { const n = parseInt(h.slice(1), 16); return (0.3 * (n >> 16) + 0.59 * (n >> 8 & 255) + 0.11 * (n & 255)) / 255; };
export function onPaper(o) { if (+o.medium !== 1 && Math.max(...o.palette.map((s) => lum(s.c))) < 0.5) Object.assign(o, { medium: 1, ground: '#efe8da', hide: 2, bleed: 0.1 }); return o; }
function repaint(o) {   // other colors
  const n = any(Object.keys(PALETTES)); o.paletteExact = null;
  if (may(0.65)) { o.palette = clone(PALETTES[n]); o.palName = n; onPaper(o); } else { o.palette = randomPalette(); o.palName = 'Custom'; }
}
/** s: how far, 0.1 to 1; aspect of the board, so the attractor still fits it */
export function breedLook(l, s, aspect) {
  const o = clone(l), f = o.ifs, go = (list, p, r) => { for (const [k, lo, hi, st] of list) if (may(p)) o[k] = nudge(o[k], Math.min(lo, o[k]), Math.max(hi, o[k]), st, r); };
  o.fractalPaint = true;
  if (!f.flameXml) {   // a JWildfire flame keeps its transforms: its framing is its own
    mutate(f, 0.12 + 0.5 * s); o.ifsName = 'Custom';
    if (may(0.25 * s)) { const m = any(f.maps); m.v = any(VARIATIONS); m.vw = m.v === 'linear' ? 0 : +(0.2 + Math.random() * 0.6).toFixed(2); }
    if (may(0.3 * s)) f.sym = f.sym > 1 && may(0.3) ? 1 : 2 + Math.floor(Math.random() * 5);
    if (may(0.12 * s)) f.mirror = !f.mirror;
    const at = f.o; fit(f, aspect); f.o = at; f.fitted = true;
  }
  if (may(0.3 * s)) for (const m of f.maps) m.col = Math.random();
  if (may(0.25 + 0.45 * s)) repaint(o);
  go(FLOW, 0.35 + 0.3 * s, 0.5 * s); go(POUR, 0.25 + 0.2 * s, 0.35 * s);
  if (o.gnarl > 0) {
    go(GNARL, 0.35 + 0.3 * s, 0.4 * s);
    if (may(0.35 * s)) o.gnarlInner = Math.floor(Math.random() * INNER.length); if (may(0.25 * s)) o.gnarlOuter = Math.floor(Math.random() * OUTER.length);
    if (may(0.3 * s)) o.gnarlLayout = Math.floor(Math.random() * LAYOUT.length); if (o.gnarlLayout === 1 && may(0.5)) o.gnarlPetals = 2 + Math.floor(Math.random() * 9);
  } else if (may(0.2 * s)) { o.gnarl = 0.7; go(GNARL, 0.8, 0.6); o.gnarlLayout = Math.floor(Math.random() * LAYOUT.length); }
  if (o.feedback > 0 && may(0.4)) o.feedback = nudge(o.feedback, 0.1, 2, 0.01, 0.3 * s);
  return o;
}
/** base: every setting of a look at its usual value; scenes: the looks that ship, as functions of nothing */
export function surpriseLook(base, scenes, aspect) {
  let o;
  if (may(0.5)) o = any(scenes)(); else {
    const n = any(Object.keys(IFS_PRESETS)), dark = may(0.7), R = Math.random;
    o = { ...clone(base), ifs: { ...makeIfs(n), ...(may(0.55) ? randomIfs() : {}), drift: +(0.1 + R() * 0.4).toFixed(2), zoomMul: 1, fitted: true }, ifsName: 'Custom',
      medium: dark ? (may(0.7) ? 0 : 2) : 1, ground: dark ? rgb2hex(R() * 0.06, R() * 0.06, 0.03 + R() * 0.08) : rgb2hex(0.9 + R() * 0.08, 0.88 + R() * 0.08, 0.82 + R() * 0.1), feedback: may(0.25) ? +(R() * 0.8).toFixed(2) : 0, gnarl: may(0.4) ? 0.7 : 0, seed: 1.1 };
    fit(o.ifs, aspect);
  }
  repaint(o); return breedLook(o, 0.8, aspect);
}
