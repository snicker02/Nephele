// Nephele — phone layout: docked view with one panel section shown at a time (tabs under the view).
// Desktop layout is untouched. Sections are <section class="sec" data-sec="…"><h2>Label</h2>…</section>.
const MQ = '(max-width: 760px), (max-height: 500px) and (orientation: landscape)';
const KEY = 'nephele.tab';

export function initTabs(onLayoutChange) {
  const panel = document.getElementById('panel');
  const bar = document.getElementById('tabbar');
  const mq = window.matchMedia(MQ);
  const land = window.matchMedia('(orientation: landscape)');

  const sections = () => [...panel.querySelectorAll(':scope > .sec')];
  const visible = (s) => !s.hidden && s.style.display !== 'none';
  const current = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };

  function select(key) {
    const secs = sections().filter(visible);
    const target = secs.find(s => s.dataset.sec === key) || secs[0];
    if (!target) return;
    for (const s of sections()) s.classList.toggle('tabon', s === target);
    for (const b of bar.children) b.classList.toggle('on', b.dataset.sec === target.dataset.sec);
    try { localStorage.setItem(KEY, target.dataset.sec); } catch (e) { /* private mode */ }
    const btn = [...bar.children].find(b => b.dataset.sec === target.dataset.sec);
    if (btn && btn.scrollIntoView && document.body.classList.contains('tabbed')) btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    panel.scrollTop = 0;
  }
  function build() {
    bar.innerHTML = '';
    for (const s of sections()) {
      if (!visible(s)) continue;
      const h = s.querySelector(':scope > h2');
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = h ? h.textContent : s.dataset.sec;
      b.dataset.sec = s.dataset.sec;
      b.addEventListener('click', () => select(s.dataset.sec));
      bar.append(b);
    }
    if (document.body.classList.contains('tabbed')) select(current());
  }
  function apply() {
    const on = mq.matches;
    document.body.classList.toggle('tabbed', on);
    document.body.classList.toggle('land', on && land.matches && window.innerHeight <= 500);
    build();
    if (onLayoutChange) onLayoutChange();
  }
  mq.addEventListener('change', apply);
  land.addEventListener('change', apply);
  window.addEventListener('resize', () => {
    const want = mq.matches && land.matches && window.innerHeight <= 500;
    if (document.body.classList.contains('land') !== want) apply();
  });
  new MutationObserver((muts) => {
    if (muts.some(m => (m.type === 'childList' && m.target === panel) || (m.type === 'attributes' && m.target.parentElement === panel))) build();
  }).observe(panel, { attributes: true, subtree: true, childList: true, attributeFilter: ['hidden', 'style'] });
  apply();
  return { select, build };
}
