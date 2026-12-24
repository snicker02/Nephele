# Paint from an image shows only the image: laying one turns Fractal paint off (no pour / feedback adds paint),
# the IFS still stirs it, and Clear brings the fractal back.  usage: python3 tests/image.py [outdir]  (server on :8765)
import sys, os, json, tempfile
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
out = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
bad = 0
def check(c, m):
    global bad
    print(('ok   ' if c else 'FAIL ') + m); bad += 0 if c else 1
# a test picture: colour bands and a disc
im = Image.new('RGB', (600, 600)); d = ImageDraw.Draw(im)
for i in range(6): d.rectangle([0, i * 100, 600, i * 100 + 100], fill=[(220, 60, 40), (240, 200, 60), (60, 160, 90), (40, 110, 200), (120, 60, 170), (230, 230, 220)][i])
d.ellipse([170, 170, 430, 430], fill=(20, 20, 30))
path = os.path.join(tempfile.mkdtemp(), 'bands.png'); im.save(path)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': 1200, 'height': 860})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/kit/*', lambda r: r.abort())   # the plain panel: these tests press its buttons
    pg.add_init_script("localStorage.setItem('nephele.seen','1'); localStorage.setItem('nephele.settings.v1', JSON.stringify({res:512}));")
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_function('window.nephele')
    pg.evaluate("window.nephele.runScene('Orion glow')"); pg.wait_for_timeout(3000)
    total = "(() => { const Y = window.nephele.fluid.readPaint(); let a = 0; for (let i = 3; i < Y.length; i += 4) a += Y[i]; return a; })()"
    pg.evaluate("window.nephele.fluid.clearAll(); window.nephele.P.paintKeep = 0.99")   # a strong fade, as a scene or the slider can set
    pg.set_input_files('#imgFile', path)
    try: pg.wait_for_function('window.nephele.P.fractalPaint === false', timeout=8000)   # the image decodes asynchronously
    except Exception: pass
    check(pg.evaluate('window.nephele.P.fractalPaint') is False, 'laying an image switches Fractal paint off')
    check(pg.evaluate("document.querySelector('[data-k=fractalPaint]').checked") is False, 'the Layers checkbox shows it')
    pg.evaluate("window.nephele.setPaused(true)"); a0 = pg.evaluate(total)
    sample = "(() => { const Y = window.nephele.fluid.readPaint(), o = []; for (let i = 0; i < Y.length; i += 4 * 97) o.push(Y[i], Y[i + 1], Y[i + 2]); return o; })()"   # the whole board, sparsely
    snap0 = pg.evaluate(sample)
    pg.evaluate("window.nephele.setPaused(false)"); pg.wait_for_timeout(4000); pg.evaluate("window.nephele.setPaused(true)")
    a1 = pg.evaluate(total)
    snap1 = pg.evaluate(sample)
    moved = max(abs(x - y) for x, y in zip(snap0, snap1))
    check(a1 <= a0 * 1.002, f'no fractal paint added while the image is on the board (paint {a0:.0f} → {a1:.0f})')
    check(a1 >= a0 * 0.995, f'the image does not fade, even with Paint stays at 0.99 (paint {a0:.0f} → {a1:.0f} in 4 s)')
    check(moved > 1e-3, f'the IFS forces still stir the image (largest change {moved:.3f})')
    pg.locator('#gl').screenshot(path=f'{out}/image_only.png')
    # tick it back on: the pour adds paint again
    pg.click('#tabbar button:nth-child(3)') if pg.evaluate("document.body.classList.contains('tabbed')") else None
    pg.evaluate("window.nephele.P.paintKeep = 0.9997; document.querySelector('[data-k=fractalPaint]').click()")
    pg.evaluate("window.nephele.setPaused(false)"); pg.wait_for_timeout(3000); pg.evaluate("window.nephele.setPaused(true)")
    a2 = pg.evaluate(total)
    # on (default Paint stays): the pour over the attractor adds paint again
    check(a2 > a1 * 1.001, f'ticking Fractal paint back on pours again (paint {a1:.0f} → {a2:.0f})')
    pg.evaluate("document.querySelector('[data-k=fractalPaint]').click()")
    pg.click('#bClear')
    check(pg.evaluate('window.nephele.P.fractalPaint') is True, 'Clear brings the fractal paint back')
    check(not errs, 'no page errors ' + str(errs[:2]))
    b.close()
sys.exit(1 if bad else 0)
