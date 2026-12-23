# GPU vs CPU parity for the gnarl field: runs the FORCE pass alone for every inner × outer × layout combination
# and compares the velocity it writes with engine/gnarl.js.  usage: python3 tests/gnarl.py  (server on :8765)
import sys, json
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': 900, 'height': 700})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("localStorage.setItem('nephele.seen','1'); localStorage.setItem('Nephele.kit', '{\"level\":\"full\"}'); localStorage.setItem('nephele.settings.v1', JSON.stringify({res:512}));")
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_function('window.nephele')
    res = pg.evaluate("""async () => {
      const { gnarlForce, INNER, OUTER, LAYOUT } = await import('./engine/gnarl.js?v=' + window.nephele.version);
      const { uniforms } = await import('./engine/ifs.js?v=' + window.nephele.version);
      const n = window.nephele; n.setPaused(true);
      const f = n.fluid, T = f.T, [wx, wy] = f.world();
      const view = { c: [0, 0], o: [0, 0], zoom: 1 };
      const U = uniforms([]);
      const out = [];
      for (let i = 0; i < INNER.length; i++) for (let o = 0; o < OUTER.length; o++) for (let L = 0; L < LAYOUT.length; L++) {
        const s = Object.assign({}, n.P, { ifsForce: 0, turb: 0, wind: 0, gnarl: 1, gnarlInner: i, gnarlOuter: o, gnarlLayout: L,
          gnarlScale: 2.7, gnarlA: 2.3, gnarlB: 3.1, gnarlC: 1.2, gnarlAngle: 30, gnarlPetals: 5, gnarlOct: 2, gnarlLac: 2.1, gnarlWob: 0, gnarlFlow: 0.4 });
        f.calm();
        const dt = 0.01;
        f.applyForces(dt, s, U, view, null);
        const V = f.readVelocity();
        if (!V) return { error: 'no float readback' };
        const k = Math.min(T.vw, T.vh) * 0.5 * dt;
        const drift = [f.time * s.gnarlFlow * 0.31, f.time * s.gnarlFlow * 0.17];
        let bad = 0, N = 0, maxe = 0;
        for (let y = 3; y < T.vh; y += 13) for (let x = 5; x < T.vw; x += 13) {
          const w = [((x + 0.5) / T.vw * 2 - 1) * wx, ((y + 0.5) / T.vh * 2 - 1) * wy];
          const e = gnarlForce(w, s, drift);
          const g = [V[(y * T.vw + x) * 4] / k, V[(y * T.vw + x) * 4 + 1] / k];
          const err = Math.hypot(g[0] - e[0], g[1] - e[1]);
          N++; if (err > 2e-3) bad++; maxe = Math.max(maxe, err);
        }
        out.push([INNER[i], OUTER[o], LAYOUT[L], bad / N]);
      }
      return out;
    }""")
    if isinstance(res, dict): print('FAIL', res); sys.exit(1)
    worst = max(r[3] for r in res)
    # tan / sawtooth / sign() jump discontinuities: a sample right on a jump may land on either side in float32
    ok = all(r[3] <= 0.03 for r in res)
    for r in sorted(res, key=lambda r: -r[3])[:5]: print('   worst %-9s %-12s %-14s %.2f%% off' % (r[0], r[1], r[2], r[3] * 100))
    print(('ok   ' if ok else 'FAIL ') + f'{len(res)} gnarl combinations: GPU matches engine/gnarl.js (worst {worst*100:.2f}% of samples off)')
    print(('ok   ' if not errs else 'FAIL ') + 'no page errors ' + str(errs[:2]))
    b.close()
    sys.exit(0 if ok and not errs else 1)
