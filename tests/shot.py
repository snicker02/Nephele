# Headless check: load Nephele, optionally run a scene, screenshot.
# usage: shot.py out.png [w h] [scene|none] [seconds] [res] [touch] [theme]
import sys, json, os
from playwright.sync_api import sync_playwright
out = sys.argv[1]; W = int(sys.argv[2]) if len(sys.argv) > 2 else 1440; H = int(sys.argv[3]) if len(sys.argv) > 3 else 900
scene = sys.argv[4] if len(sys.argv) > 4 else 'Orion glow'; secs = float(sys.argv[5]) if len(sys.argv) > 5 else 8
res = int(sys.argv[6]) if len(sys.argv) > 6 else 512; touch = len(sys.argv) > 7 and sys.argv[7] == 'touch'
theme = sys.argv[8] if len(sys.argv) > 8 else 'default'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    ctx = b.new_context(viewport={'width': W, 'height': H}, has_touch=touch, is_mobile=touch, device_scale_factor=1, accept_downloads=True)
    pg = ctx.new_page()
    errs = []
    pg.on('console', lambda m: errs.append(m.type + ': ' + m.text) if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: errs.append('PAGEERROR: ' + str(e)))
    pg.add_init_script(f"localStorage.setItem('nephele.seen','1'); localStorage.setItem('Nephele.kit', '{{\"level\":\"full\"}}'); localStorage.setItem('snicker02.theme','{theme}'); localStorage.setItem('nephele.settings.v1', JSON.stringify({{res:{res}}}));")
    pg.goto('http://localhost:8765/index.html')
    pg.wait_for_function('window.nephele', timeout=20000)
    if scene != 'none':
        pg.evaluate(f"window.nephele.runScene({json.dumps(scene)})")
    pg.wait_for_timeout(int(secs * 1000))
    if os.environ.get('JS'): pg.evaluate(os.environ['JS']); pg.wait_for_timeout(int(os.environ.get('JSWAIT', '600')))
    info = pg.evaluate("({stat: document.getElementById('stat').textContent})")
    pg.screenshot(path=out)
    print(json.dumps(info)); print('\n'.join(errs[:20]))
    b.close()
