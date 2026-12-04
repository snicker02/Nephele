# Cells: none appear on their own (silicone in the pour and brush, no tools), heat alone makes few,
# silicone + heat gun makes many, and they open holes in the paint.  usage: python3 tests/cells.py  (server on :8765)
import sys, json
from playwright.sync_api import sync_playwright
bad = 0
def check(c, m):
    global bad
    print(('ok   ' if c else 'FAIL ') + m); bad += 0 if c else 1
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': 900, 'height': 700})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("localStorage.setItem('nephele.seen','1'); localStorage.setItem('nephele.settings.v1', JSON.stringify({res:512}));")
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_function('window.nephele')
    pg.evaluate("window.nephele.runScene('Orion glow')"); pg.wait_for_timeout(2500)
    r = pg.evaluate("""async () => {
      const { uniforms, animate } = await import('./engine/ifs.js?v=0.5.0');
      const n = window.nephele, f = n.fluid, T = f.T; n.setPaused(true);
      const P = n.P, U = uniforms(animate(P.ifs, 0)), view = { c: P.ifs.c, o: P.ifs.o, zoom: P.ifs.zoom * P.ifs.zoomMul };
      const base = (extra) => Object.assign({}, P, { iters: 20, seed: 0, ifsForce: 0, turb: 0, gnarl: 0, wind: 0, feedback: 0, paintKeep: 1, cells: Object.assign(n.cellParams(), extra || {}) });
      const cover = () => {   // an even coat of dark paint over the board, calm fluid
        f.clearAll();
        const pts = []; for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) pts.push([(x + 0.5) / 12, (y + 0.5) / 12, 0.2, 2.5]);
        f.splat(pts, [1.8, 2.2, 1.2]);
      };
      const disc = (S, Y, r0) => {   // stats in the tool disc (uv centre .5,.5)
        let cells = 0, holes = 0, N = 0, maxC = 0;
        const m = Math.min(T.yw, T.yh), R = r0 * m / 2;
        for (let y = 0; y < T.yh; y += 2) for (let x = 0; x < T.yw; x += 2) {
          if (Math.hypot(x - T.yw / 2, y - T.yh / 2) > R) continue;
          const i = (y * T.yw + x) * 4; N++;
          if (S[i + 2] > 1) cells++;
          maxC = Math.max(maxC, S[i + 2]);
          if (Y[i + 3] < 0.6 * Y0) holes++;
        }
        return { cells: cells / N, holes: holes / N, maxC };
      };
      let Y0 = 0;
      const tool = (type, extra) => Object.assign({ type, x: 0.5, y: 0.5, r: 0.25, strength: type === 'heat' ? 1.5 : 0.6, vx: 0, vy: 0, od: [0, 0, 0], silPts: [] }, extra || {});
      const run = (steps, s, t) => { for (let i = 0; i < steps; i++) f.step(1 / 60, s, U, view, typeof t === 'function' ? t(i) : t); };
      const out = {};
      // A: silicone everywhere in the paint, nothing else — no cells may appear
      cover(); Y0 = f.readPaint()[((T.yh >> 1) * T.yw + (T.yw >> 1)) * 4 + 3];
      run(180, base({ seedSil: 1, brushSil: 1 }), null);
      let S = f.readSilicone(); let mx = 0; for (let i = 2; i < S.length; i += 4) mx = Math.max(mx, S[i]);
      let sil = 0; for (let i = 0; i < S.length; i += 4) sil = Math.max(sil, S[i]);
      out.A = { maxC: mx, silicone: sil };
      // B: heat gun only, no silicone
      cover(); run(120, base(), tool('heat'));
      out.B = disc(f.readSilicone(), f.readPaint(), 0.25);
      // C: silicone drops, then the heat gun
      cover();
      const drops = (i) => tool('silicone', { silPts: i % 5 ? [] : [[0.5 + (Math.random() - 0.5) * 0.2, 0.5 + (Math.random() - 0.5) * 0.2, 0.06, 1.5]] });
      run(60, base(), drops);
      out.Cdrops = disc(f.readSilicone(), f.readPaint(), 0.25);
      run(120, base(), tool('heat'));
      out.C = disc(f.readSilicone(), f.readPaint(), 0.25);
      run(240, base(), null);   // heat lingers ~1 s, then the cells set
      out.Cset = disc(f.readSilicone(), f.readPaint(), 0.25);
      const Yf = f.readPaint(); let nan = false; for (let i = 0; i < Yf.length; i++) if (!Number.isFinite(Yf[i])) { nan = true; break; }
      out.nan = nan;
      return out;
    }""")
    print(json.dumps(r))
    check(r['A']['silicone'] > 0.05 and r['A']['maxC'] == 0, f"no automatic cells: silicone in the paint {r['A']['silicone']:.2f}, cell field max {r['A']['maxC']}")
    check(r['C']['cells'] > 4 * max(r['B']['cells'], 0.002), f"silicone + heat makes far more cells than heat alone ({r['C']['cells']*100:.1f}% vs {r['B']['cells']*100:.1f}%)")
    check(r['Cdrops']['maxC'] > 0.5, f"silicone drops pop cells where they land (cell field peak {r['Cdrops']['maxC']:.1f})")
    check(r['C']['holes'] > 0.03, f"cells open holes in the paint ({r['C']['holes']*100:.1f}% of the heated disc)")
    check(r['Cset']['maxC'] < r['C']['maxC'], 'cells set within a few seconds after the heat stops')
    check(not r['nan'], 'paint stays finite')
    check(not errs, 'no page errors ' + str(errs[:2]))
    b.close()
sys.exit(1 if bad else 0)
