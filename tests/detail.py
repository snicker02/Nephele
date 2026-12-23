# Detail (0.6): full-resolution pour, Bleed off by default, pigment threads, edge pooling.
# usage: python3 tests/detail.py  (server on :8765)
import sys, json
from playwright.sync_api import sync_playwright
bad = 0
def check(c, m):
    global bad
    print(('ok   ' if c else 'FAIL ') + m); bad += 0 if c else 1
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': 1000, 'height': 800})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("localStorage.setItem('nephele.seen','1'); localStorage.setItem('Nephele.kit', '{\"level\":\"full\"}'); localStorage.setItem('nephele.settings.v1', JSON.stringify({res:512}));")
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_function('window.nephele')
    r = pg.evaluate("""async () => {
      const { uniforms, animate } = await import('./engine/ifs.js?v=' + window.nephele.version);
      const n = window.nephele, f = n.fluid, T = f.T, gl = f.gl, out = {};
      out.gpuPour = f.gpuPour; out.threadsOk = f.threadsOk; out.E = [T.E.w, T.E.h]; out.Y = [T.yw, T.yh]; out.bleed = n.P.bleed;
      // 1. the pour, at full resolution: high-frequency content of the emitter vs. the same field box-filtered to 2 px
      n.runScene('Fern echo');
      await new Promise(r => setTimeout(r, 2500));
      n.setPaused(true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.E.fb); const e = new Uint8Array(T.yw * T.yh * 4); gl.readPixels(0, 0, T.yw, T.yh, gl.RGBA, gl.UNSIGNED_BYTE, e); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      let hf = 0, tot = 0;
      for (let y = 0; y < T.yh - 1; y += 2) for (let x = 0; x < T.yw - 1; x += 2) {
        const a = (i, j) => e[((y + j) * T.yw + x + i) * 4 + 3];
        const m = (a(0, 0) + a(1, 0) + a(0, 1) + a(1, 1)) / 4;
        hf += Math.abs(a(0, 0) - m) + Math.abs(a(1, 0) - m) + Math.abs(a(0, 1) - m) + Math.abs(a(1, 1) - m); tot += 4 * m;
      }
      out.subpixel = hf / Math.max(1, tot);
      // 3. threads, isolated: a painted board, real flow, white threads at full strength
      const P = n.P, U = uniforms(animate(P.ifs, 0)), view = { c: P.ifs.c, o: P.ifs.o, zoom: P.ifs.zoom };
      const cover = () => { f.clearAll(); const pts = []; for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) pts.push([(x + 0.5) / 12, (y + 0.5) / 12, 0.2, 2.5]); f.splat(pts, [1.8, 2.2, 1.2]); };
      const th = { on: true, count: 65536, amount: 1, life: 10, mode: 3, color: [1, 1, 1], hide: 1.6 };
      const s = Object.assign({}, P, { iters: 20, seed: 0, ifsForce: 0, gnarl: 0, wind: 0, feedback: 0, turb: 1.5, paintKeep: 1, cells: n.cellParams(), threads: th });
      const thr = () => { const d = f.readTarget(T.TH[0]); let k = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0.03) k++; return k / (d.length / 4); };
      // fine: early on, while threads are still separate, measure how wide each one is across the rows (in paint px)
      cover(); for (let i = 0; i < 12; i++) f.step(1 / 60, s, U, view, null);
      { const d = f.readTarget(T.TH[0]), runs = [];
        for (let row = 0; row < T.th; row += 7) { let r = 0; for (let x = 0; x < T.tw; x++) { if (d[(row * T.tw + x) * 4 + 3] > 0.2) r++; else if (r) { runs.push(r); r = 0; } } }
        runs.sort((a, b) => a - b); out.thrWidth = runs.length ? runs[runs.length >> 1] * T.yw / T.tw : 99; out.thrRuns = runs.length; out.thrRes = [T.tw, T.th]; }
      for (let i = 0; i < 168; i++) f.step(1 / 60, s, U, view, null); out.thrFill = thr();
      f.clearAll(); for (let i = 0; i < 120; i++) f.step(1 / 60, s, U, view, null); out.thrEmptyBoard = thr();
      cover(); const s0 = Object.assign({}, s, { threads: Object.assign({}, th, { on: false }) }); for (let i = 0; i < 60; i++) f.step(1 / 60, s0, U, view, null); out.thrOff = thr();
      // 4. edge pooling: one disc of paint, rendered with pooling 0 and 1 — the rim darkens, the middle doesn't
      f.clearAll(); f.splat([[0.5, 0.5, 0.5, 2.0]], [0.4, 1.2, 2.0]);
      const lk = (pool) => Object.assign({ medium: 0, hide: 1.6, bump: 0, gloss: 0, light: 0.8, grain: 0, weave: 0, glow: 1, exposure: 1, ground: [0.95, 0.95, 0.95], bg: [0, 0, 0], contrast: 1, saturation: 1, black: 0, white: 1, threads: false, pool, poolWidth: 1.5 });
      const lum = (px, x, y) => { const i = (y * px.width + x) * 4; return 0.2126 * px.data[i] + 0.7152 * px.data[i + 1] + 0.0722 * px.data[i + 2]; };
      const a0 = f.exportPixels(1, lk(0)), a1 = f.exportPixels(1, lk(1));
      const W = a0.width, cx = W >> 1;
      // find the rim along the middle row: where luminance (pool 0) crosses halfway from paint to ground
      let rim = cx; const L0 = lum(a0, cx, cx), Lg = lum(a0, 2, cx);
      for (let x = cx; x < W; x++) if (lum(a0, x, cx) > (L0 + Lg) / 2) { rim = x - 1; break; }
      out.centreDiff = lum(a1, cx, cx) - lum(a0, cx, cx);
      let best = 0; for (let x = rim - 6; x <= rim + 2; x++) best = Math.min(best, lum(a1, x, cx) - lum(a0, x, cx));
      out.rimDiff = best;
      return out;
    }""")
    print(json.dumps(r))
    check(r['bleed'] == 0, 'Bleed is off by default')
    if r['gpuPour']:
        check(r['E'] == r['Y'], f"the pour is drawn at full paint resolution ({r['E'][0]}×{r['E'][1]})")
        check(r['subpixel'] > 0.08, f"…and carries detail finer than 2 px (sub-2px share {r['subpixel']:.2f}; the old 2-px pour had none)")
    else: print('skip  GPU pour (this GPU cannot blend into float targets)')
    if r['threadsOk']:
        check(r['thrFill'] > 0.5, f"pigment threads fill a painted, moving board ({r['thrFill']*100:.0f}% in 3 s)")
        check(r['thrWidth'] <= 1.0 and r['thrRuns'] > 100, f"threads are finer than the paint grid (median width {r['thrWidth']:.2f} paint px over {r['thrRuns']} crossings; layer {r['thrRes'][0]}×{r['thrRes'][1]})")
        check(r['thrEmptyBoard'] < 0.001, f"no threads where there is no paint ({r['thrEmptyBoard']*100:.2f}%)")
        check(r['thrOff'] < 0.001, 'none when threads are off')
    else: print('skip  threads (no vertex texture fetch / blendable float here)')
    check(r['rimDiff'] < -8 and abs(r['centreDiff']) < 2, f"edge pooling darkens the rim ({r['rimDiff']:.0f} levels) and leaves the middle alone ({r['centreDiff']:+.0f})")
    check(not errs, 'no page errors ' + str(errs[:2]))
    b.close()
sys.exit(1 if bad else 0)
