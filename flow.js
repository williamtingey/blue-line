// Motion: screens ease in, things that move slide to their new place, and sheets come up from the bottom.
const calm = matchMedia('(prefers-reduced-motion: reduce)'), EASE = 'cubic-bezier(.22,.8,.26,1)';
const ORDER = ['today', 'ahead', 'plan', 'gym', 'progress', 'food', 'me'], MAIN = ['today', 'plan', 'gym', 'progress', 'food', 'me'], TRAIN = ['plan', 'gym', 'progress'];
const PARTS = '.days .dd, .days .it, .list > li, .ev > li, #app > .card, #app > button, .sr';
let seen = null, moved = {}; // the last screen drawn, and sessions that have just changed day
const glide = (e, from, o) => e.animate(from, { duration: 320, easing: EASE, fill: 'backwards', ...o });
function partKey(e) {
  const b = e.querySelector('.ib'), x = e.closest('[data-ex]');
  if (e.matches('.dd')) return 'd' + e.parentElement.dataset.d;
  if (b) return `s${b.dataset.d}${b.dataset.k}`;
  if (e.matches('.sr')) return `r${x?.querySelector('.name')?.textContent}${e.dataset.set}`;
  return e.className.split(' ')[0] + (e.querySelector('b, h3, .name, .evb')?.textContent || e.textContent).slice(0, 60);
}
function parts() { // every piece on screen by name, with a number for repeats
  const n = {}, m = new Map(); for (const e of document.querySelectorAll(PARTS)) { const k = partKey(e); n[k] = (n[k] || 0) + 1; m.set(k + '#' + n[k], e); } return m;
}
const screenNow = () => ({ tab, wk: wkAt, sub: `${drAt}|${S.active?.mode || ''}` });
function flowBefore() {
  if (calm.matches || document.hidden) return null;
  const at = new Map(), pop = new Set(); for (const [k, e] of parts()) { at.set(k, e.getBoundingClientRect()); if (e.matches('.done')) pop.add(k); }
  return { at, pop, bars: [...document.querySelectorAll('#app .bar i')].map(e => e.style.width) };
}
function flowAfter(was) {
  const old = seen, now = seen = screenNow(), swap = moved; moved = {}; if (!was) return;
  const same = old && old.tab === now.tab, bars = [...document.querySelectorAll('#app .bar i')];
  if (!same || old.sub !== now.sub) { // a different screen
    const inner = !same && old && !(MAIN.includes(old.tab) && MAIN.includes(now.tab)), both = old && TRAIN.includes(old.tab) && TRAIN.includes(now.tab);
    const side = !old || same ? 0 : inner ? (MAIN.includes(now.tab) ? -1 : 1) : Math.sign(ORDER.indexOf(now.tab) - ORDER.indexOf(old.tab));
    let i = 0; for (const e of document.querySelectorAll('#app > *')) { if (both && e.matches('h1, .seg')) continue; if (i > 8) break; glide(e, { opacity: 0, transform: `translate(${side * 22}px, ${side ? 0 : 14}px)` }, { delay: i++ * 28 }); }
    bars.forEach(e => glide(e, { width: 0 }, { duration: 600, delay: 120 })); return;
  }
  if (old.wk !== now.wk) { // another week
    const s = Math.sign(now.wk - old.wk); document.querySelectorAll('.wks, .days li').forEach((e, i) => glide(e, { opacity: 0, transform: `translateX(${s * 30}px)` }, { delay: i * 22 })); return;
  }
  const by = new Map(), H = innerHeight;
  for (const [k, e] of parts()) {
    const a = was.at.get(swap[k] || k), b = e.getBoundingClientRect(); if (b.bottom < -200 || b.top > H + 200) { continue; }
    if (!a) { glide(e, { opacity: 0, transform: 'scale(.94)' }); continue; }
    const p = by.get(e.parentElement.closest(PARTS)) || [0, 0], x = a.left - b.left, y = a.top - b.top; by.set(e, [x, y]); // a list inside a card only moves by the difference
    if (Math.abs(x - p[0]) + Math.abs(y - p[1]) > 1) { if (swap[k]) { e.style.position = 'relative'; e.style.zIndex = 2; } glide(e, { transform: `translate(${x - p[0]}px, ${y - p[1]}px)` }); }
    if (e.matches('.sr.done') && !was.pop.has(k)) e.querySelector('.tick')?.animate([{ transform: 'scale(.7)' }, { transform: 'scale(1.14)' }, { transform: 'none' }], { duration: 300, easing: 'ease-out' });
  }
  bars.forEach((e, i) => was.bars[i] != null && was.bars[i] !== e.style.width && glide(e, { width: was.bars[i] }, { duration: 500 }));
}
// Closing a sheet: the real one closes straight away, and a picture of it slides down.
{ const d = document.getElementById('sheet'), shut = d.close.bind(d), show = d.showModal.bind(d); let ghost = null;
  d.showModal = () => { ghost?.remove(); ghost = null; show(); };
  d.close = () => {
    if (!d.open) return; const top = d.scrollTop;
    if (!calm.matches && !document.hidden) {
      const g = d.cloneNode(true), a = d.querySelectorAll('input, select'); g.querySelectorAll('input, select').forEach((e, i) => { e.value = a[i].value; }); g.querySelectorAll('[id]').forEach(e => e.removeAttribute('id')); g.removeAttribute('id');
      ghost?.remove(); const o = ghost = document.createElement('div'); o.className = 'ghost'; o.inert = true; o.setAttribute('aria-hidden', 'true'); o.append(g); document.body.append(o); g.scrollTop = top;
      o.animate({ backgroundColor: ['#0009', '#0000'] }, { duration: 220, fill: 'forwards' }); g.animate({ transform: [d.style.transform || 'none', 'translateY(100%)'] }, { duration: 220, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'forwards' }).onfinish = () => { o.remove(); if (ghost === o) ghost = null; };
    }
    d.style.transform = ''; shut();
  };
}
// Ways out of any sheet: an X that stays in view, a swipe down, or a tap outside. The last two don't throw away something half typed.
{ const d = document.getElementById('sheet'), typed = () => [...d.querySelectorAll('input:not(#q), textarea')].some(e => e.type !== 'file' && e.value !== e.defaultValue);
  const addX = () => { if (!d.firstElementChild || d.querySelector(':scope > .xw')) return; const w = document.createElement('div'); w.className = 'xw'; w.innerHTML = '<button type="button" aria-label="Close"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>'; w.firstChild.onclick = () => d.close(); d.prepend(w); };
  new MutationObserver(addX).observe(d, { childList: true }); addX();
  const outside = e => { const r = d.getBoundingClientRect(); return e.target === d && (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right); }; let down = false, t = null;
  d.addEventListener('pointerdown', e => { down = outside(e); });
  d.addEventListener('click', e => { if (down && outside(e) && !typed()) d.close(); down = false; });
  d.addEventListener('touchstart', e => { const p = e.touches[0]; t = e.touches.length === 1 && d.scrollTop <= 0 && !outside({ target: e.target, clientX: p.clientX, clientY: p.clientY }) && !e.target.closest('input, select, textarea') ? { x: p.clientX, y: p.clientY, at: Date.now(), dy: 0, on: false } : null; }, { passive: true });
  d.addEventListener('touchmove', e => {
    if (!t) return; const y = e.touches[0].clientY - t.y, x = Math.abs(e.touches[0].clientX - t.x);
    if (!t.on) { if (y < -4 || x > 10) { t = null; return; } if (y < 6) return; t.on = true; }
    if (e.cancelable) e.preventDefault(); t.dy = Math.max(0, y); d.style.transform = `translateY(${t.dy}px)`;
  }, { passive: false });
  const up = e => { if (!t) return; const { on, dy, at } = t; t = null; if (!on) return; if (e.type === 'touchend' && !typed() && (dy > 110 || (dy > 40 && dy / (Date.now() - at) > .5))) return d.close(); const was = d.style.transform; d.style.transform = ''; if (!calm.matches) glide(d, { transform: was }); };
  d.addEventListener('touchend', up); d.addEventListener('touchcancel', up);
}
