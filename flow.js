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
let place = null; // puts the page where it should be before anything is measured
function flowAfter(was) {
  place?.(); place = null;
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
{ const d = document.getElementById('sheet'), typed = () => [...d.querySelectorAll('form input, form textarea')].some(e => e.type !== 'file' && e.value !== e.defaultValue);
  const addX = () => { if (!d.firstElementChild || d.querySelector(':scope > .xw')) return; const w = document.createElement('div'); w.className = 'xw'; w.innerHTML = '<button type="button" aria-label="Close"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>'; w.firstChild.onclick = () => d.close(); d.prepend(w); };
  new MutationObserver(addX).observe(d, { childList: true }); addX();
  const outside = e => { const r = d.getBoundingClientRect(); return e.target === d && (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right); }; let down = false, t = null;
  d.addEventListener('pointerdown', e => { down = outside(e); });
  d.addEventListener('click', e => { if (down && outside(e) && !typed()) d.close(); down = false; });
  // From the top strip it always drags; anywhere else only when there's nothing above to scroll to.
  // iPhones settle "scroll or not" on the very first move, so that one has to be claimed straight away.
  d.addEventListener('touchstart', e => {
    const p = e.touches[0], strip = p.clientY - d.getBoundingClientRect().top < 64;
    t = e.touches.length === 1 && !outside({ target: e.target, clientX: p.clientX, clientY: p.clientY }) && (strip || d.scrollTop <= 0) && !e.target.closest('input, select, textarea') ? { x: p.clientX, y: p.clientY, at: Date.now(), dy: 0, dy0: 0, v: 0, on: false, strip } : null;
  }, { passive: true });
  d.addEventListener('touchmove', e => {
    if (!t) return; const y = e.touches[0].clientY - t.y, x = Math.abs(e.touches[0].clientX - t.x);
    if (!t.on && !t.strip && (y < 0 || x > y + 4)) { t = null; return; } // scrolling up the list, or sideways
    if (e.cancelable) e.preventDefault(); if (!t.on && y < 4) return;
    t.on = true; const now = Date.now(); if (now - t.at > 60) { t.v = (y - t.dy0) / (now - t.at); t.at = now; t.dy0 = y; } t.dy = Math.max(0, y); d.style.transform = `translateY(${t.dy}px)`;
  }, { passive: false });
  const up = e => { if (!t) return; const { on, dy, v } = t, fast = Math.max(v, (dy - t.dy0) / Math.max(30, Date.now() - t.at)); t = null; if (!on) return; if (e.type === 'touchend' && !typed() && (dy > 70 || (dy > 24 && v >= 0 && fast > .25))) return d.close(); const was = d.style.transform; d.style.transform = ''; if (!calm.matches) glide(d, { transform: was }); };
  d.addEventListener('touchend', up); d.addEventListener('touchcancel', up);
}
/* ---- changing the order of exercises: cards shrink to their names while one is dragged. Supersets travel together. ---- */
function exBlocks(ex) { const out = []; ex.forEach((x, i) => { if (i && ex[i - 1].link) out[out.length - 1].push(i); else out.push([i]); }); return out; }
function moveEx(i, d) { const a = S.active, b = exBlocks(a.ex), at = b.findIndex(x => x.includes(i)), to = Math.max(0, Math.min(b.length - 1, at + d)); b.splice(to, 0, b.splice(at, 1)[0]); a.ex = b.flat().map(j => a.ex[j]); commit(); }
let ord = null;
document.addEventListener('pointerdown', e => {
  const g = e.target.closest('.ogrip'); if (!g || e.button) return; const i = +g.closest('[data-ex]').dataset.ex;
  ord = { i, x: e.clientX, y: e.clientY, py: e.clientY, on: false }; g.setPointerCapture(e.pointerId);
});
document.addEventListener('pointermove', e => {
  if (!ord) return; ord.py = e.clientY; if (ord.on || Math.hypot(e.clientX - ord.x, e.clientY - ord.y) < 6) return;
  ord.on = true; document.activeElement?.blur?.(); const cards = [...document.querySelectorAll('.lift')]; cards.forEach(c => c.classList.add('mini'));
  const own = cards[ord.i], off = () => own.getBoundingClientRect().top - (ord.py - 30); // keep the card under the finger as the rest shrink
  document.getElementById('app').style.paddingBottom = '100vh'; scrollBy(0, off()); if (off() < -1) cards[0].style.marginTop = -off() + 'px';
  ord.b = exBlocks(S.active.ex).map(ix => { const el = ix.map(j => cards[j]), top = el[0].getBoundingClientRect().top + scrollY, end = el[el.length - 1].getBoundingClientRect().bottom + scrollY; return { el, top, h: end - top }; });
  ord.from = ord.to = exBlocks(S.active.ex).findIndex(x => x.includes(ord.i)); const me = ord.b[ord.from]; me.el.forEach(c => c.classList.add('lift1')); ord.grab = own.getBoundingClientRect().top + scrollY - me.top + 30;
  ord.step = me.h + (parseFloat(getComputedStyle(own).marginBottom) || 0); requestAnimationFrame(ordDraw);
});
function ordDraw() {
  if (!ord?.on) return; const { b, from, py, grab, step } = ord, me = b[from], last = b[b.length - 1], edge = py < 110 && b[0].top - scrollY < 90 ? -9 : py > innerHeight - 150 && last.top + last.h - scrollY > innerHeight - 170 ? 9 : 0; if (edge) scrollBy(0, edge);
  const top = Math.max(b[0].top - 20, Math.min(last.top + last.h - me.h + 20, py + scrollY - grab)), mid = top + me.h / 2;
  ord.to = b.filter((q, i) => i !== from && (i < from ? q.top + q.h / 2 < mid : q.top + q.h / 2 - step < mid)).length;
  b.forEach((q, i) => { const y = i === from ? top - me.top : i > from && i <= ord.to ? -step : i < from && i >= ord.to ? step : 0; q.el.forEach(c => { c.style.transform = y ? `translateY(${y}px)` : ''; }); });
  requestAnimationFrame(ordDraw);
}
function ordEnd(e) {
  if (!ord) return; const { on, i, from, to, py } = ord, x = S.active?.ex[i]; ord = null; if (!on || !x) return;
  place = () => { document.getElementById('app').style.paddingBottom = ''; const c = document.querySelectorAll('.lift')[S.active.ex.indexOf(x)]; if (c) scrollBy(0, c.getBoundingClientRect().top - Math.max(90, Math.min(py - 30, innerHeight - 330))); };
  moveEx(i, e.type === 'pointerup' ? to - from : 0);
}
document.addEventListener('pointerup', ordEnd); document.addEventListener('pointercancel', ordEnd);
