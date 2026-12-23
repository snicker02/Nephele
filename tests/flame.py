# Flame import (0.7): a JWildfire / Campfire .flame pours with Campfire's own iterator (campfire/ submodule, in a
# worker). Checks the points land where Campfire draws them (camera centre / scale / roll, y up), the maps' exact
# round trip, live edits, the shelf hand-off, reload, leaving the flame, speed.
# usage: node /tmp/ref.mjs tests/flames/test-roll.flame 160 120 > /tmp/ref.json; python3 tests/flame.py (server on :8765)
import sys, json, math
from playwright.sync_api import sync_playwright
bad = 0
def check(c, m):
    global bad
    print(('ok   ' if c else 'FAIL ') + m); bad += 0 if c else 1
XML = open('tests/flames/test-roll.flame').read()
REF = json.load(open('/tmp/ref.json'))
SHELF = '/home/claude/snicker02.github.io/shared/'
def corr(a, b):
    n = len(a); ma = sum(a) / n; mb = sum(b) / n
    sa = math.sqrt(sum((x - ma) ** 2 for x in a)); sb = math.sqrt(sum((x - mb) ** 2 for x in b))
    return sum((x - ma) * (y - mb) for x, y in zip(a, b)) / (sa * sb or 1)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    ctx = b.new_context(viewport={'width': 1000, 'height': 800})
    for nm in ['bridge.js', 'gradients.js']:
        try: body = open(SHELF + nm).read()
        except Exception: body = ''
        ctx.route('https://snicker02.github.io/shared/' + nm, (lambda body: lambda r: r.fulfill(status=200, content_type='application/javascript', body=body))(body))
    errs = []
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("localStorage.setItem('nephele.seen','1'); localStorage.setItem('Nephele.kit', '{\"level\":\"full\"}'); if (!localStorage.getItem('nephele.settings.v1')) localStorage.setItem('nephele.settings.v1', JSON.stringify({res:512, shape:'1:1'}));")
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_function('window.nephele')
    r = pg.evaluate("""async (XML) => {
      const n = window.nephele, out = {};
      const ok = await n.openFlame(XML, 'test');
      out.ok = ok; out.flameMode = !!n.P.ifs.flameXml; out.maps = n.P.ifs.maps.length;
      out.fv = n.P.ifs.maps.map(m => m.fv); out.v = n.P.ifs.maps.map(m => m.v + ' ' + m.vw.toFixed(2));
      out.info = document.getElementById('flameMeta').textContent; out.infoShown = !document.getElementById('flameInfo').hidden;
      out.cardLine = [...document.querySelectorAll('#maps .fv')].map(e => e.textContent);
      out.palExact = n.P.paletteExact && n.P.paletteExact.length;
      // exact round trip: untouched maps send the flame's own coefficients
      const { syncMaps } = await import('./engine/flamelink.js?v=' + n.version);
      const sm = syncMaps(n.P.ifs.maps, n.flame.info.S);
      out.exact = sm.every((m, i) => m.coefs.every((c, k) => c === n.flame.info.xforms[i].coefs[k]));
      // and the editable form reproduces them closely (what a moved triangle starts from)
      const moved = n.P.ifs.maps.map(m => Object.assign({}, m, { fs: null }));
      out.roundErr = Math.max(...syncMaps(moved, n.flame.info.S).flatMap((m, i) => m.coefs.map((c, k) => Math.abs(c - n.flame.info.xforms[i].coefs[k]))));
      // collect the worker's points (IFS space) into a 120x120 grid over [-1, 1]^2, rows from the top
      n.P.ifs.drift = 0;
      const G = 120, grid = new Float64Array(G * G); let tot = 0;
      const orig = n.flame.msg.bind(n.flame);
      n.flame.msg = (m) => { if (m.type === 'pts' && m.gen === n.flame.gen) { const a = m.buf; for (let i = 0; i < m.n; i++) { const X = a[i * 3], Y = a[i * 3 + 1]; const c = Math.floor((X + 1) / 2 * G), r = Math.floor((1 - Y) / 2 * G); if (c >= 0 && c < G && r >= 0 && r < G) grid[r * G + c]++; tot++; } } orig(m); };
      const t0 = performance.now();
      await new Promise(r => setTimeout(r, 4000));
      out.rate = tot / ((performance.now() - t0) / 1000);
      n.flame.msg = orig;
      out.grid = Array.from(grid);
      out.fps = parseFloat(document.getElementById('stat').textContent);
      // the paint is on the board
      out.histMax = n.hist.maxC;
      return out;
    }""", XML)
    print({k: v for k, v in r.items() if k != 'grid'})
    check(r['ok'] and r['flameMode'] and r['maps'] == 3 and r['infoShown'], 'a .flame opens: flame mode, 3 transforms as maps, flame panel shown')
    check(r['fv'] == ['julian', 'curl 0.8 + linear 0.3', 'dc_gnarly'] and r['cardLine'][0] == 'Pours with: julian', f"each map lists its flame variations ({r['fv']})")
    check(r['v'][0] == 'linear 0.00' and r['v'][1] == 'linear 0.00', 'the force variation falls back to linear when none of Nephele\'s nine is present')
    check(r['palExact'] == 256, 'the flame\'s 256-colour gradient becomes the palette')
    check(r['exact'], 'untouched triangles send the flame\'s exact coefficients')
    check(r['roundErr'] < 1e-9, f"the editable form round-trips the matrices (max error {r['roundErr']:.1e})")
    check(r['rate'] > 150000, f"Campfire's iterator streams {r['rate']/1000:.0f}k points/s from the worker")
    check(r['histMax'] > 0, 'the flame pours paint')
    # the points vs Campfire's own render: the flame's 160x120 frame; Nephele's [-1,1]^2 is its central 120x120
    rw, bw = REF['rw'], REF['b']
    ref = [REF['d'][(row + bw) * rw + (col + 20 + bw)] for row in range(120) for col in range(120)]
    lg = lambda a: [math.log1p(x) for x in a]
    def down(a, k=4):
        G = 120 // k; return [sum(a[(r * k + i) * 120 + c * k + j] for i in range(k) for j in range(k)) for r in range(G) for c in range(G)]
    g, rf = lg(down(r['grid'])), lg(down(ref))
    flip = lg(down([r['grid'][(119 - row) * 120 + col] for row in range(120) for col in range(120)]))
    c0, c1 = corr(g, rf), corr(flip, rf)
    check(c0 > 0.95 and c0 > c1 + 0.1, f'the points land where Campfire draws them: correlation {c0:.3f} (upside down: {c1:.3f})')
    # live edits: moving a triangle moves the paint; a weight change rebuilds
    r2 = pg.evaluate("""async () => {
      const n = window.nephele, out = {};
      const bbox = async () => { const g0 = n.flame.gen; await new Promise(r => setTimeout(r, 700)); const b = n.flame.take(); let sx = 0; for (let i = 0; i < b.n; i++) sx += b.pts[i * 3]; return { gen: g0, mx: sx / b.n }; };
      const a = await bbox();
      n.P.ifs.maps[2].x += 0.5;
      const b2 = await bbox();
      out.shift = b2.mx - a.mx; out.genMoved = n.flame.gen > a.gen;
      n.P.ifs.maps[0].w = 0.05;
      await bbox();
      out.afterW = n.flame.take().n;
      // a new triangle pours as linear; dup keeps its variations
      n.addTriangle(false); n.editor.select(0); n.addTriangle(true);
      await bbox();
      out.n5 = n.P.ifs.maps.length; out.lastFv = [...document.querySelectorAll('#maps .fv')].map(e => e.textContent).slice(-2);
      out.pts = n.flame.take().n;
      return out;
    }""")
    print(r2)
    check(r2['shift'] > 0.05 and r2['genMoved'], f"moving a triangle moves the flame's paint (mean x +{r2['shift']:.3f})")
    check(r2['afterW'] > 1000 and r2['n5'] == 5 and r2['pts'] > 1000, 'weight changes and new triangles rebuild the flame and it keeps pouring')
    check(r2['lastFv'][0].startswith('New transform') and r2['lastFv'][1].startswith('Pours with'), f"new / duplicated triangles: {r2['lastFv']}")
    # editor preview uses the flame's points
    r3 = pg.evaluate("""async () => {
      const n = window.nephele; n.enterEdit();
      await new Promise(r => setTimeout(r, 1500));
      const h = n.editor.prev; let s = 0; for (const c of h.cnt) s += c;
      n.startFlame();
      return s;
    }""")
    check(r3 > 10000, f'the triangle editor previews the flame from Campfire\'s points ({r3:.0f} hits)')
    pg.screenshot(path='/tmp/sh/flame_board.png')
    # reload: the flame comes back from storage
    pg.wait_for_timeout(600)
    pg.reload(); pg.wait_for_function('window.nephele'); pg.wait_for_timeout(3000)
    r4 = pg.evaluate("({ mode: !!window.nephele.P.ifs.flameXml, info: !!window.nephele.flame.info, maps: window.nephele.P.ifs.maps.length, max: window.nephele.hist.maxC, name: document.getElementById('flameName').textContent })")
    check(r4['mode'] and r4['info'] and r4['maps'] == 5 and r4['max'] > 0, f'reload restores the flame and its edits ({r4})')
    # leave: back to a plain IFS, the worker stops
    pg.click('#bFlameLeave'); pg.wait_for_timeout(500)
    r5 = pg.evaluate("({ mode: !!window.nephele.P.ifs.flameXml, worker: !!window.nephele.flame.worker, hidden: document.getElementById('flameInfo').hidden })")
    check(not r5['mode'] and not r5['worker'] and r5['hidden'], 'Leave flame: plain IFS again, the flame worker stops')
    # shelf hand-off: ?shelf=<flame>
    fid = pg.evaluate("SnickerShelf.putFlame(" + json.dumps(XML) + ", { app: 'Campfire' }).then(r => r.id)")
    pg.goto(f'http://localhost:8765/index.html?shelf={fid}'); pg.wait_for_function('window.nephele'); pg.wait_for_timeout(3000)
    r6 = pg.evaluate("({ mode: !!window.nephele.P.ifs.flameXml, name: window.nephele.P.ifs.flameName })")
    check(r6['mode'] and r6['name'] == 'Nephele test roll', f'a flame sent from the shelf opens in Nephele ({r6})')
    # a multi-flame file: picker
    two = XML.replace('</flames>', XML.split('<flames>')[1].replace('Nephele test roll', 'Second'))
    r7 = pg.evaluate("""async (x) => { const n = window.nephele; await n.openFlame(x, 'two'); const s = document.getElementById('flamePick');
      const o = { shown: !s.hidden, opts: s.options.length }; s.value = '1'; s.dispatchEvent(new Event('change')); await new Promise(r => setTimeout(r, 1500)); o.name = n.P.ifs.flameName; return o; }""", two)
    check(r7['shown'] and r7['opts'] == 2 and r7['name'] == 'Second', f'a file with several flames gets a picker ({r7})')
    r8 = pg.evaluate("""async () => { const n = window.nephele; const ok = await n.openFlame('<flames><flame name="x"></flame></flames>', 'bad'); return ok; }""")
    check(r8 is False and pg.evaluate('!!window.nephele.P.ifs.flameXml'), 'a flame with no transforms is refused and the current flame stays')
    check(not errs, 'no page errors ' + str(errs[:3]))
    b.close()
sys.exit(1 if bad else 0)
