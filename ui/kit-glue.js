/* Nephele on snicker-kit, the shared snicker02 desktop controls (its own copy in kit/, with the Simple / My setup / Full setups). Each panel section
   becomes a kit section (a floating palette on desktop, a tab on phones); the kit turns its sliders, toggles, lists
   and colours into compact fields that drive the original inputs, so main.js keeps working as it is.
   MIT License, Copyright (c) 2026 Brad Stefanov (snicker02) */
const $ = (id) => document.getElementById(id);
// shared by the kit glue files: fit a rendered canvas to the size picked in the kit's Export panel and save it
function skFit(src, w, h, smooth) {
  if (src.width === w && src.height === h) return src;
  let cur = src, cw = src.width, ch = src.height;
  if (smooth !== false) {
    while (cw / 2 >= w && ch / 2 >= h) {
      const t = document.createElement('canvas'); t.width = Math.round(cw / 2); t.height = Math.round(ch / 2);
      const g = t.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, t.width, t.height);
      cur = t; cw = t.width; ch = t.height;
    }
  }
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const g = out.getContext('2d'); g.imageSmoothingEnabled = smooth !== false; g.imageSmoothingQuality = 'high';
  g.drawImage(cur, 0, 0, w, h);
  return out;
}
function skSave(canvas, o, base) {
  return new Promise((res, rej) => canvas.toBlob((b) => {
    if (!b) { rej(new Error('encode failed')); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = base + '.' + o.ext;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); res();
  }, o.mime, o.quality));
}

function start() {
  if (!window.SnickerKit) {
    document.body.insertAdjacentHTML('afterbegin', '<p style="padding:30px;font:15px system-ui;color:#ddd;background:#111;margin:0">The shared controls (snicker-kit.js) did not load from snicker02.github.io.</p>');
    return;
  }
  const N = window.nepheleKit;
  // the kit's Export menu covers the PNG size, Shelf and Reset buttons of the old Export section
  const park = document.createElement('div'); park.hidden = true; document.body.append(park);
  park.append($('pngScale').closest('.row'), $('bShelf2').closest('.row'), $('bReset2').closest('.row'));
  const fileSec = document.querySelector('.sec[data-sec="file"]');
  fileSec.querySelector('h2').textContent = 'Video & files';
  fileSec.append(document.querySelector('#panel > .credit'));
  // what Simple and My setup show: every control keeps its own name, and the buttons and lists get one here
  document.querySelectorAll('#panel input, #panel select').forEach((n) => { if (n.dataset.k || n.id) n.dataset.lv = n.dataset.k || n.id; });
  const G = N.pic, B = G.btn, on = 'On the board', TOP = 'Top bar';
  const row = (...bs) => { const d = document.createElement('div'); d.className = 'row'; for (const [t, fn] of bs) { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.addEventListener('click', fn); d.append(b); } return d; };
  const item = (n, id, label) => { if (n) { n.dataset.item = id; n.dataset.itemLabel = label; } }, rowOf = (id) => $(id).closest('.row');
  const pr = row(['Looks as pictures…', () => G.openLooks()], ['Mutation grid…', () => G.openGrid(false)]), cr = row(['Colors as pictures…', () => G.colors.open()]);
  $('scenes').before(pr); $('palStrip').before(cr);
  item(pr, 'looks.buttons', 'Looks as pictures, Mutation grid'); item(cr, 'colors.button', 'Colors as pictures');
  item($('scenes'), 'scenes.list', 'Scenes'); item($('bSurprise2'), 'scenes.surprise', 'Surprise me');
  item(rowOf('bBuild'), 'ifs.build', 'Build flame, from scratch'); item(rowOf('bFlameOpen'), 'ifs.open', 'Open flame'); item($('flameInfo'), 'ifs.flame', 'About the open flame'); item(rowOf('bIfsRand'), 'ifs.buttons', 'Random, Mutate, Fit, Transform'); item($('maps'), 'ifs.maps', 'The transforms');
  item($('gnarlPrev'), 'gnarl.preview', 'Gnarl preview'); item(rowOf('bGnarlRand'), 'gnarl.buttons', 'Random and reset gnarl');
  item($('palStrip'), 'pal.strip', 'Palette strip'); item($('stops'), 'pal.stops', 'Color stops'); item($('irisRow'), 'pal.iris', 'Iris gradients');
  document.querySelectorAll('#panel button').forEach((b) => { if (!b.id || b.closest('[data-item]') || b.closest('#maps')) return; const r = b.closest('.row'); if (r && !r.querySelector('input:not([hidden]):not([type=file]), select')) { if (!r.dataset.item) item(r, 'b.' + b.id, [...r.querySelectorAll('button')].map((x) => x.textContent.replace(/^[^\w]+/, '').trim()).join(', ')); } else if (!r) item(b, 'b.' + b.id, b.textContent.replace(/^[^\w]+/, '').trim()); });
  const toolItems = [...document.querySelectorAll('#tools button')].map((b) => ({ id: 'tool.' + b.dataset.tool, label: b.querySelector('span').textContent, group: 'Tools', tip: b.title.replace(/ \(\d\)$/, ''), els: [b] }));
  const levels = {
    simple: ['top.undo', 'top.export', 'bar.looks', 'bar.colors', 'bar.more', 'bar.evolve', 'bar.surprise', 'bar.play', 'bar.view', 'tool.paint', 'tool.push', 'tool.swirl'],
    labels: { export: 'Save' },
    save: async () => {
      const z = N.size(); if (!z) return; const s = Math.min(4, 3072 / Math.max(z[0], z[1])); kit.toast('Saving…'); await new Promise((r) => setTimeout(r, 40));
      try { const c = N.render(s); await skSave(c, { ext: 'png', mime: 'image/png' }, 'nephele'); kit.toast('Saved ' + c.width + ' × ' + c.height); } catch (e) { kit.toast('Saving did not work: ' + e.message); }
    },
    items: [
      { id: 'bar.looks', label: 'Looks', group: on, tip: 'Every look as a picture', els: [B.looks] },
      { id: 'bar.colors', label: 'Colors', group: on, tip: 'Palettes as pictures', els: [B.colors] },
      { id: 'bar.more', label: 'More like this', group: on, tip: 'Eight variations to pick from', els: [B.more] },
      { id: 'bar.evolve', label: 'Evolve', group: on, tip: 'Change it a little', els: [B.evolve] },
      { id: 'bar.surprise', label: 'Surprise me', group: on, tip: 'A brand-new look', els: [B.surprise] },
      { id: 'bar.play', label: 'Pause', group: on, tip: 'Stop or start the paint', els: [B.play] },
      { id: 'bar.view', label: 'Reset view', group: on, tip: 'Shows once you have moved', els: [B.view] },
      { id: 'hint', label: 'Hint', group: on, tip: 'What the tool does', els: [$('hint')] },
      { id: 'fit', label: 'Fit button', group: on, tip: 'In the corner', els: [$('bFit')] },
      ...toolItems,
      { id: 'top.flame', label: 'Flame', group: TOP, tip: 'Build the flame with triangles', els: [$('bEdit')] }, { id: 'top.play', label: 'Pause', group: TOP, els: [$('bPause')] },
      { id: 'top.clear', label: 'Clear', group: TOP, tip: 'Wipe the paint', els: [$('bClear')] }, { id: 'top.calm', label: 'Calm', group: TOP, tip: 'Stop all motion; the paint stays', els: [$('bCalm')] },
      { id: 'top.stars', label: 'Stars', group: TOP, tip: 'Spatter stars', els: [$('bStars')] }, { id: 'top.rec', label: 'Record', group: TOP, tip: 'Records the board as video', els: [$('bRec')] }
    ],
    note: false,
    onChange: () => { if (window.__kit) N.shown(); }
  };
  const ICONS = { scenes: 'preset', ifs: 'shape', layers: 'layers', flow: 'warp', paint: 'brush', cells: 'sparkle', look: 'light', file: 'render' };
  const sections = [...document.querySelectorAll('#panel > .sec')].map((s) => ({
    id: s.dataset.sec, title: s.querySelector(':scope > h2').textContent.trim(), icon: ICONS[s.dataset.sec] || 'dot', el: s
  }));
  const kit = window.SnickerKit.create({
    app: 'Nephele', version: '1.1.0', levels, state: N.state,
    viewer: $('view'),
    sections,
    presets: false,
    actions: {
      open: () => $('bImg').click(),
      random: () => $('bSurprise').click(),
      reset: () => $('bReset').click(),
      shelf: window.SnickerShelf ? () => $('bShelf').click() : null
    },
    export: {
      formats: ['png', 'jpg', 'webp'], maxSize: 8192,
      source: () => N.size(),
      run: async (o) => {
        const sz = N.size(); if (!sz) { kit.toast('Nothing painted yet'); return; }
        const s = Math.max(1, Math.min(4, Math.ceil(Math.max(o.w / sz[0], o.h / sz[1]) - 1e-6)));
        try { await skSave(skFit(N.render(s), o.w, o.h), o, 'nephele'); kit.toast('Saved ' + o.w + ' × ' + o.h); }
        catch (e) { kit.toast('Export failed: ' + e.message); }
      }
    },
    keys: [['E', 'Build the flame (triangles)'], ['Space', 'Pause / resume'], ['C', 'Wipe the paint'], ['V', 'Calm: stop all motion'], ['S', 'Surprise'], ['X', 'Spatter stars'], ['P', 'Quick PNG']],
    about: 'Liquid paint driven by iterated function systems: the IFS pours the paint, pushes the fluid and folds the painting back into itself. Start from a Scene, build a flame with triangles (Flame), or open a JWildfire / Campfire .flame file under IFS. Created with help from Claude AI.'
  });
  window.__kit = kit;
  ['bEdit', 'bPause', 'bClear', 'bCalm', 'bStars', 'bRec'].forEach((id) => kit.addTop($(id)));
  $('topbar').hidden = true; $('main').hidden = true; setTimeout(() => N.shown(), 60);
}
(function wait(n) { if (window.nepheleKit || n > 200) start(); else setTimeout(() => wait(n + 1), 25); })(0);
