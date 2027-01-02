// © 2026–2027 Ondeck Ventures, LLC. All rights reserved.
// The bar at the top of every page. One logo does both jobs: it lies exactly over the page's big logo at the top, and
// shrinks into the bar as you scroll. With reduced motion it simply appears once the big one has scrolled away.
{
  const nav = document.querySelector('.nav'), slot = nav.querySelector('.nlogo'), img = slot.querySelector('img'), big = document.querySelector('[data-biglogo]');
  const calm = matchMedia('(prefers-reduced-motion:reduce)'); let due = 0;
  const draw = () => {
    due = 0; const b = big.getBoundingClientRect(), s = slot.getBoundingClientRect(), y = Math.max(0, scrollY), top = b.top + scrollY;
    const open = nav.classList.contains('open');   // the open menu covers the big logo, so the small one shows
    if (calm.matches) { const gone = open || b.bottom < s.bottom; big.classList.remove('moved'); img.style.cssText = `opacity:${gone ? 1 : 0}`; nav.style.setProperty('--solid', gone ? 1 : Math.min(1, y / 60)); return; }
    const t = open ? 1 : Math.min(1, y / (top + b.height * .45)), e = t * t * (3 - 2 * t), mix = (a, c) => a + (c - a) * e;
    big.classList.add('moved');
    // drawn at the big size and scaled down, so it stays sharp the whole way
    img.style.cssText = `width:${b.width}px;transform:translate(${mix(b.left - s.left, 0)}px,${mix(b.top - s.top, 0)}px) scale(${mix(1, s.width / b.width)})`;
    nav.style.setProperty('--solid', Math.max(0, Math.min(1, (t - .35) / .5)).toFixed(3));
  };
  const ask = () => { if (!due) due = requestAnimationFrame(draw); };
  draw(); nav.classList.add('on');
  addEventListener('scroll', ask, { passive: true }); addEventListener('resize', ask); addEventListener('load', ask); calm.addEventListener('change', ask);
  new ResizeObserver(ask).observe(big); if (document.fonts) document.fonts.ready.then(ask);

  // small screens: the links open under the bar
  const mb = nav.querySelector('.mb'), set = on => { nav.classList.toggle('open', on); mb.setAttribute('aria-expanded', String(on)); mb.setAttribute('aria-label', on ? 'Close menu' : 'Menu'); ask(); };
  mb.addEventListener('click', () => set(!nav.classList.contains('open')));
  nav.querySelector('ul').addEventListener('click', e => { if (e.target.closest('a')) set(false); });
  document.addEventListener('click', e => { if (!nav.contains(e.target)) set(false); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && nav.classList.contains('open')) { set(false); mb.focus(); } });
  // the link for the part of the page you're in is lit
  if (nav.dataset.page === 'home') {
    const links = [...nav.querySelectorAll('ul a')], spots = links.map(l => l.hash && document.querySelector(l.hash)); let wait = 0;
    const light = () => {
      wait = 0; const line = innerHeight * .4, end = scrollY + innerHeight >= document.documentElement.scrollHeight - 4; let at = 0;
      spots.forEach((s, i) => { if (s && (s.getBoundingClientRect().top <= line || (end && i === spots.length - 1))) at = i; });
      links.forEach((l, i) => { if (i === at) l.setAttribute('aria-current', 'true'); else l.removeAttribute('aria-current'); });
    };
    const soon = () => { if (!wait) wait = requestAnimationFrame(light); }; light(); addEventListener('scroll', soon, { passive: true }); addEventListener('resize', soon);
  }
  // already home: Home and the logo go to the top instead of loading the page again
  if (nav.dataset.page === 'home') for (const a of nav.querySelectorAll('a[href="./"]')) a.addEventListener('click', e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); scrollTo({ top: 0 }); if (location.hash) history.replaceState(null, '', location.pathname + location.search); });
}
