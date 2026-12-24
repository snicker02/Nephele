# Layout / theme / export check in headless Chrome.  usage: python3 tests/layout.py [outdir]
# Serves nothing itself: run `python3 -m http.server 8765` in the app folder first.
import sys, json, re
from playwright.sync_api import sync_playwright
out = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
THEMES = ['default', 'dark', 'grey', 'midnight', 'light', 'sepia', 'contrast']
VIEWS = [('phone', 390, 844, True), ('phone-land', 844, 390, True), ('desktop', 1440, 900, False)]
bad = 0
def check(c, msg):
    global bad
    print(('ok   ' if c else 'FAIL ') + msg)
    if not c: bad += 1
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    for name, W, H, touch in VIEWS:
        for theme in (THEMES if name == 'phone' else ['default', 'light']):
            ctx = b.new_context(viewport={'width': W, 'height': H}, has_touch=touch, is_mobile=touch, device_scale_factor=1, accept_downloads=True)
            pg = ctx.new_page()
            errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'ERR_' not in m.text and 'Failed to load resource' not in m.text else None)
            pg.add_init_script(f"localStorage.setItem('nephele.seen','1'); localStorage.setItem('Nephele.kit', '{{\"level\":\"full\"}}'); localStorage.setItem('snicker02.theme','{theme}'); localStorage.setItem('nephele.settings.v1', JSON.stringify({{res:512}}));")
            pg.goto('http://localhost:8765/index.html')
            pg.wait_for_function('window.nephele')
            pg.evaluate("window.nephele.runScene('Orion glow')")
            pg.wait_for_timeout(2500)
            info = pg.evaluate("""() => {
              const r = id => document.getElementById(id).getBoundingClientRect();
              const secs = [...document.querySelectorAll('#panel > .sec')].filter(s => getComputedStyle(s).display !== 'none');
              return { tabbed: document.body.classList.contains('tabbed'), land: document.body.classList.contains('land'),
                view: r('view'), tabbar: r('tabbar'), panel: r('panel'), tabs: document.querySelectorAll('#tabbar button').length,
                visible: secs.length, docW: document.documentElement.scrollWidth, cw: document.getElementById('gl').width };
            }""")
            if name == 'phone':
                check(info['tabbed'] and not info['land'], f'{name}/{theme}: tabbed portrait')
                check(0.44 * H <= info['view']['height'] <= 0.54 * H, f"{name}/{theme}: docked view {info['view']['height']:.0f}px of {H}")
                check(abs(info['tabbar']['top'] - info['view']['bottom']) < 2, f'{name}/{theme}: tab bar under the view')
                check(info['visible'] == 1 and info['tabs'] == 8, f"{name}/{theme}: one section open of {info['tabs']} tabs")
            elif name == 'phone-land':
                check(info['tabbed'] and info['land'], f'{name}: tabbed landscape')
                check(abs(info['panel']['width'] - 300) < 2 and info['view']['left'] < 1, f"{name}: view left, 300px column right")
            else:
                check(not info['tabbed'] and info['visible'] == 8, f'{name}/{theme}: desktop shows all sections')
            check(info['docW'] <= W + 1, f"{name}/{theme}: no sideways page scroll ({info['docW']})")
            check(info['cw'] > 10, f'{name}/{theme}: canvas sized from its box')
            if name == 'phone':
                # switch tab and check it is remembered
                pg.click('#tabbar button:nth-child(3)')
                sel = pg.evaluate("localStorage.getItem('nephele.tab')")
                check(sel == 'layers', f'{name}/{theme}: tab remembered ({sel})')
            pg.screenshot(path=f'{out}/{name}-{theme}.png')
            if theme == 'default':
                # one paint stroke (mouse on desktop; touch-emulated pointer on phones via mouse API is fine for pointer events)
                v = info['view']
                cx, cy = v['left'] + v['width'] / 2, v['top'] + v['height'] / 2
                pg.mouse.move(cx - 40, cy); pg.mouse.down(); pg.mouse.move(cx + 40, cy + 20, steps=8); pg.mouse.up()
                with pg.expect_download() as dl:
                    pg.evaluate("document.getElementById('bPng').click()")
                fn = dl.value.suggested_filename
                check(re.fullmatch(r'Nephele \d{10}\.png', fn) is not None, f'{name}: PNG named {fn}')
            check(not errs, f'{name}/{theme}: no errors {errs[:3]}')
            ctx.close()
    # video: WebM and MP4 names
    ctx = b.new_context(viewport={'width': 1000, 'height': 700}, accept_downloads=True)
    pg = ctx.new_page()
    pg.add_init_script("localStorage.setItem('nephele.seen','1'); localStorage.setItem('Nephele.kit', '{\"level\":\"full\"}'); localStorage.setItem('nephele.settings.v1', JSON.stringify({res:512}));")
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_function('window.nephele')
    for fmt in ['webm', 'mp4']:
        pg.select_option('#recFmt', fmt)
        pg.click('#bRec2'); pg.wait_for_timeout(1500)
        try:
            with pg.expect_download(timeout=15000) as dl:
                pg.click('#bRec2')
            fn = dl.value.suggested_filename
            check(re.fullmatch(r'Nephele \d{10}\.' + fmt, fn) is not None, f'video {fmt}: {fn}')
        except Exception as e:
            check(False, f'video {fmt}: no download ({pg.evaluate("document.getElementById(\'toast\').textContent")})')
    ctx.close()
    b.close()
sys.exit(1 if bad else 0)
