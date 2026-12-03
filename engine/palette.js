// Nephele — pigments and palettes.
// Paint is stored as optical density (OD = -ln reflectance, linear light), premultiplied by the amount of
// paint, so advection and mixing are linear and mix like pigment (subtractive), exactly as in Chysis.

export function srgb2lin(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
export function lin2srgb(c) { return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; }
export function rgb2od(rgb) { return rgb.map(c => -Math.log(Math.min(0.9995, Math.max(0.004, srgb2lin(c))))); }
export function od2rgb(od) { return od.map(k => lin2srgb(Math.exp(-Math.max(0, k)))); }

export function hex2rgb(h) {
  const m = /^#?([0-9a-f]{6})$/i.exec(h || '');
  const n = m ? parseInt(m[1], 16) : 0xffffff;
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}
export function rgb2hex(r, g, b) {
  const c = v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
  return '#' + c(r) + c(g) + c(b);
}

// Built-in palettes: gradient stops {t, c}. The IFS colour coordinate walks along the gradient.
const S = (...cs) => cs.map((c, i) => ({ t: cs.length === 1 ? 0 : i / (cs.length - 1), c }));
export const PALETTES = {
  'Orion': S('#1b1f6b', '#6b2fa0', '#e0457b', '#ffb36b', '#fff4dc'),
  'Carina': S('#10304f', '#1f7a8c', '#e8b04b', '#d9502f', '#fbefd5'),
  'Pillars': S('#2b1a12', '#7a4a2b', '#c98b4a', '#7fb8a8', '#eaf4ee'),
  'Veil': S('#0e2a47', '#1f8fb3', '#7fe0d0', '#f06292', '#ffe7f0'),
  'Crab': S('#3b0d0d', '#b83a1e', '#f0a33c', '#5fb2c9', '#f4f4f4'),
  'Helix': S('#081c3a', '#1b6ca8', '#33c4b3', '#f2c14e', '#e8505b'),
  'Ink wash': S('#0b1d2e', '#2c4a6e', '#5d8aa8', '#a9c6d6'),
  'Sumi': S('#111111', '#3a3a3a', '#7a6f62'),
  'Gnarl bark': S('#2a1d10', '#5e3b1d', '#a46b35', '#d9b77a', '#f2ead3'),
  'Absinthe': S('#0c2b1c', '#1e7a3e', '#9bd34a', '#f3f08a'),
  'Fire opal': S('#3a0a2a', '#a3134c', '#f2542d', '#f5b841', '#fff7d6'),
  'Ice': S('#0b1a33', '#3d6fb0', '#9fd3ff', '#ffffff'),
};

// 256-entry sRGB LUT (0..1 triplets) from stops; interpolated in linear light
export function buildLut(stops, n = 256) {
  const st = (stops && stops.length ? stops : PALETTES.Orion).slice().sort((a, b) => a.t - b.t);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    let j = 0;
    while (j < st.length - 1 && st[j + 1].t < t) j++;
    const a = st[j], b = st[Math.min(j + 1, st.length - 1)];
    const f = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
    const ca = hex2rgb(a.c).map(srgb2lin), cb = hex2rgb(b.c).map(srgb2lin);
    out[i] = [0, 1, 2].map(k => lin2srgb(ca[k] + (cb[k] - ca[k]) * f));
  }
  return out;
}

export function randomPalette(rand = Math.random) {
  const n = 3 + Math.floor(rand() * 3);
  const h0 = rand();
  const cs = [];
  for (let i = 0; i < n; i++) {
    const h = (h0 + i * (0.12 + rand() * 0.2)) % 1;
    const l = 0.12 + 0.8 * (i / (n - 1));
    const s = 0.45 + rand() * 0.5;
    cs.push(hsl(h, s, l));
  }
  return S(...cs);
}
function hsl(h, s, l) {
  const f = (n) => { const k = (n + h * 12) % 12; const a = s * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return rgb2hex(f(0), f(8), f(4));
}
