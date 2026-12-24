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
    pg.add_init_script("localStorage.setItem('nephele.seen','1'); localStorage.setItem('Nephele.kit', '{\"level\":\"full\"}'); localStorage.setItem('nephele.settings.v1', JSON.stringify({res:512}));")
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_function('window.nephele')
    pg.evaluate("window.nephele.runScene('Orion glow')"); pg.wait_for_timeout(2500)
    r = pg.evaluate("""async () => {
      const { uniforms, animate } = await import('./engine/ifs.js?v=' + window.nephele.version);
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
      // A: silicone in the paint (brushed in with silicone-loaded paint), no heat, no drops — no cells may appear
      cover(); Y0 = f.readPaint()[((T.yh >> 1) * T.yw + (T.yw >> 1)) * 4 + 3];
      run(180, base({ brushSil: 1 }), (i) => tool('paint', { x: 0.2 + 0.6 * (i % 60) / 60, y: 0.3 + 0.4 * Math.floor(i / 60) / 2, r: 0.2, od: [1, 1, 1] }));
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
      out.Cdrops = disc(f.readSilicone(), f.readPaint(), 0.25);        // default: drops alone pop nothing
      run(120, base(), tool('heat'));
      out.C = disc(f.readSilicone(), f.readPaint(), 0.25);
      run(240, base(), null);   // heat lingers ~1 s, then the cells set
      out.Cset = disc(f.readSilicone(), f.readPaint(), 0.25);
      // D: "drops pop cells on their own" ticked
      cover(); run(60, base({ dropRate: 3 }), drops);
      out.D = disc(f.readSilicone(), f.readPaint(), 0.25);
      // E: silicone over the whole board, heat on one small disc at the left, a moving fluid: no cells outside it
      cover();
      const sE = Object.assign(base(), { turb: 0.35 });
      for (let i = 0; i < 60; i++) { const sp = []; for (let k = 0; k < 16; k++) sp.push([Math.random(), Math.random(), 0.05, 1]); f.step(1/60, sE, U, view, tool('silicone', { silPts: sp })); }
      for (let i = 0; i < 120; i++) f.step(1/60, sE, U, view, tool('heat', { x: 0.3, r: 0.15 }));
      { const S = f.readSilicone(), m = Math.min(T.yw, T.yh); let ins = 0, outs = 0;
        for (let y = 0; y < T.yh; y += 2) for (let x = 0; x < T.yw; x += 2) {
          if (S[(y * T.yw + x) * 4 + 2] <= 1) continue;
          // hot zone (heat above the threshold reaches ~0.18) + one big cell's reach (rim + lacing ~0.11) + drift
          if (Math.hypot(x - 0.3 * T.yw, y - 0.5 * T.yh) / (m / 2) < 0.38) ins++; else outs++;
        }
        out.E = { inside: ins, outside: outs }; }
      const Yf = f.readPaint(); let nan = false; for (let i = 0; i < Yf.length; i++) if (!Number.isFinite(Yf[i])) { nan = true; break; }
      out.nan = nan;
      return out;
    }""")
    print(json.dumps(r))
    check(r['A']['silicone'] > 0.05 and r['A']['maxC'] == 0, f"no automatic cells: silicone brushed into the paint {r['A']['silicone']:.2f}, cell field max {r['A']['maxC']}")
    check(r['C']['cells'] > 4 * max(r['B']['cells'], 0.002), f"silicone + heat makes far more cells than heat alone ({r['C']['cells']*100:.1f}% vs {r['B']['cells']*100:.1f}%)")
    check(r['Cdrops']['maxC'] == 0, f"drops alone pop nothing by default (cell field peak {r['Cdrops']['maxC']:.1f})")
    check(r['D']['maxC'] > 0.5, f"with 'drops pop cells' ticked they do (cell field peak {r['D']['maxC']:.1f})")
    check(r['E']['inside'] > 20 and r['E']['outside'] == 0, f"cells only under the heat gun: {r['E']['inside']} cell pixels in the heated area (+ one cell's reach), {r['E']['outside']} outside")
    check(r['C']['holes'] > 0.03, f"cells open holes in the paint ({r['C']['holes']*100:.1f}% of the heated disc)")
    check(r['Cset']['maxC'] < r['C']['maxC'], 'cells set within a few seconds after the heat stops')
    check(not r['nan'], 'paint stays finite')
    check(not errs, 'no page errors ' + str(errs[:2]))
    b.close()
sys.exit(1 if bad else 0)
