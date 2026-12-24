# Flame editor check: build a flame from scratch by dragging triangles, then Start.  usage: editor.py outdir [w h touch]
import sys, json
from playwright.sync_api import sync_playwright
out = sys.argv[1]; W = int(sys.argv[2]) if len(sys.argv) > 2 else 1440; H = int(sys.argv[3]) if len(sys.argv) > 3 else 900
touch = len(sys.argv) > 4 and sys.argv[4] == 'touch'
bad = 0
def check(c, m):
    global bad
    print(('ok   ' if c else 'FAIL ') + m); bad += 0 if c else 1
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': W, 'height': H}, has_touch=touch, is_mobile=touch, device_scale_factor=1)
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    pg.route('**/kit/*', lambda r: r.abort())   # the plain panel: these tests press its buttons
    pg.add_init_script("localStorage.setItem('nephele.seen','1'); localStorage.setItem('nephele.settings.v1', JSON.stringify({res:512}));")
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_function('window.nephele')
    pg.click('#bBuildNew' if not touch else '#bEdit')
    if touch: pg.click('#eNew')
    pg.wait_for_timeout(300)
    check(pg.evaluate('window.nephele.editing'), 'edit mode on')
    check(pg.evaluate('window.nephele.P.ifs.maps.length') == 1, 'from scratch: one transform')
    off = pg.evaluate("(() => { const r = document.getElementById('gl').getBoundingClientRect(); return [r.left, r.top]; })()")
    def tri(i):
        return pg.evaluate(f"""(async () => {{ const {{ mapMatrix }} = await import('./engine/ifs.js?v=' + window.nephele.version);
          const e = window.nephele.editor; return e.tri(mapMatrix(window.nephele.P.ifs.maps[{i}])); }})()""")
    def drag(a, bpt, button='left'):
        pg.mouse.move(off[0] + a[0], off[1] + a[1]); pg.mouse.down(button=button)
        pg.mouse.move(off[0] + bpt[0], off[1] + bpt[1], steps=10); pg.mouse.up(button=button)
    # three transforms: shrink each by dragging X and Y corners halfway, then move them apart (Sierpinski)
    for k in range(3):
        if k: pg.click('#eAdd')
        t = tri(k)
        O, X, Y = t['O'], t['X'], t['Y']
        drag(X, [(O[0] + X[0]) / 2, (O[1] + X[1]) / 2])
        t = tri(k); O, Y = t['O'], t['Y']
        drag(Y, [(O[0] + Y[0]) / 2, (O[1] + Y[1]) / 2])
        t = tri(k); O, X, Y = t['O'], t['X'], t['Y']
        cen = [(O[0] + X[0] + Y[0]) / 3, (O[1] + X[1] + Y[1]) / 3]
        dx = [[-90, 60], [90, 60], [0, -90]][k]
        drag(cen, [cen[0] + dx[0], cen[1] + dx[1]])
    maps = pg.evaluate('window.nephele.P.ifs.maps')
    check(len(maps) == 3 and all(abs(m['s'] - 0.5) < 0.02 for m in maps), 'triangles halved: scales ' + ', '.join('%.3f' % m['s'] for m in maps))
    # rotate the third with the right button
    t = tri(2); cen = [(t['O'][0] + t['X'][0] + t['Y'][0]) / 3, (t['O'][1] + t['X'][1] + t['Y'][1]) / 3]
    drag(cen, [cen[0] + 40, cen[1] + 40], button='right')
    check(abs(pg.evaluate('window.nephele.P.ifs.maps[2].rot')) > 5, 'right-drag rotates: %.1f°' % pg.evaluate('window.nephele.P.ifs.maps[2].rot'))
    check(pg.evaluate('window.nephele.P.ifs.maps[2].s') > 0.45, 'rotation keeps the scale')
    pg.wait_for_timeout(1500)
    pg.locator('#view').screenshot(path=f'{out}/edit.png')
    check(pg.evaluate("document.querySelectorAll('#maps .map.sel').length") == 1, 'selected transform card highlighted')
    pg.click('#eStart')
    check(not pg.evaluate('window.nephele.editing'), 'Start leaves edit mode')
    pg.wait_for_timeout(9000)
    pg.locator('#view').screenshot(path=f'{out}/started.png')
    check(not errs, 'no errors ' + str(errs[:3]))
    b.close()
sys.exit(1 if bad else 0)
