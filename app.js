'use strict';
const KEY = 'blueline-v1';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const fmt = n => String(Math.round(n * 10) / 10);

/* ---- dates: local YYYY-MM-DD strings, weeks start Monday ---- */
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const D = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const add = (s, n) => { const d = D(s); d.setDate(d.getDate() + n); return iso(d); };
const today = () => iso(new Date());
const monday = s => add(s, -((D(s).getDay() + 6) % 7));
const gap = (a, b) => Math.round((D(b) - D(a)) / 864e5);
const nice = s => D(s).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

/* ---- starting goals: edit them in the app, or here before first run ---- */
function seed() {
  return {
    v: 1, start: today(),
    goals: [{ id: 'marathon', name: 'Sydney Marathon', date: '2027-08-29', ms: [
      { id: 'm1', name: 'Lock in an entry', date: '2027-01-31' },
      { id: 'm2', name: 'Run 3 times a week, 4 weeks straight', date: '2027-03-21' },
      { id: 'm3', name: '10 km long run', date: '2027-03-14', km: 10 },
      { id: 'm4', name: '15 km long run', date: '2027-04-18', km: 15 },
      { id: 'm5', name: 'Half marathon distance', date: '2027-05-16', km: 21.1 },
      { id: 'm6', name: '25 km long run', date: '2027-06-20', km: 25 },
      { id: 'm7', name: '30 km long run', date: '2027-08-01', km: 30 },
      { id: 'm8', name: 'Race day', date: '2027-08-29', km: 42.1 }] }],
    targets: [{ id: 'run', name: 'Running', unit: 'km', goal: 12 }, { id: 'gym', name: 'Gym', unit: 'sessions', goal: 5 }], runDays: 3,
    habits: [{ id: 'move', name: 'Move for 20 minutes', freq: 5, days: {} }, { id: 'sleep', name: 'In bed on time', freq: 5, days: {} }],
    logs: [], workouts: [], challenges: {}, backup: null
  };
}
// [small version, full version]. Either one counts.
const CHALLENGES = [
  ['Say hi to someone at work you haven\'t met', 'Ask them to grab a coffee'],
  ['Look up a local run club', 'Turn up to one session'],
  ['Ask one question in a meeting', 'Share an opinion before you\'re asked'],
  ['Eat one meal out alone, no phone', 'Do it somewhere you\'d normally book with mates'],
  ['Give someone a genuine compliment', 'Give one to a stranger'],
  ['Message a friend you\'ve lost touch with', 'Ring them instead'],
  ['Try a gym exercise you\'ve been avoiding', 'Ask someone for tips on your form'],
  ['Order something you can\'t pronounce', 'Ask the staff what they\'d get'],
  ['Go to an event for half an hour', 'Go to one where you know nobody'],
  ['Tell one person about your marathon goal', 'Ask someone to train with you'],
  ['Say no to one thing you don\'t want to do', 'Say it without giving an excuse'],
  ['Ask for feedback on something you made', 'Ask what they would change first'],
  ['Run a route you\'ve never run', 'Invite someone along'],
  ['Invite one person to something', 'Organise something for a small group'],
  ['Write down three things that went well', 'Tell someone about one of them'],
  ['Learn one song, trick or joke', 'Show it to someone']
];

// Garmin connection: kept apart from S so the sync code never ends up in a backup file.
const GKEY = 'blueline-garmin';
let G = {};
try { G = JSON.parse(localStorage.getItem(GKEY)) || {}; } catch { /* set up again below */ }
if (!G.code) G.code = [...crypto.getRandomValues(new Uint8Array(20))].map(x => x.toString(16).padStart(2, '0')).join('');
const saveG = () => { try { localStorage.setItem(GKEY, JSON.stringify(G)); } catch { /* storage full */ } };
saveG();
let S, tab = 'today', lift = '';
try { S = JSON.parse(localStorage.getItem(KEY)); } catch { /* unreadable: start fresh below */ }
if (!S || S.v !== 1) S = seed();
const weekly = () => { if (!S.runDays) { S.runDays = 3; const g = S.targets.find(y => y.id === 'gym'); if (g) g.goal = 5; } }; // once, for data from before run days existed: 5 gym, 3 runs
weekly();
if (!S.v2) { S.v2 = 1; if (!S.habits.some(h => /creatine/i.test(h.name))) S.habits.unshift({ id: 'creatine', name: 'Take creatine', freq: 7, since: today(), days: {} }); } // once: starts the daily checklist
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); clearTimeout(save.t); save.t = setTimeout(() => { keepMorning(); keepBackup(); }, 3000); } catch { toast('Could not save. Your phone storage may be full.'); }
}
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('show'), 2600); }

/* ---- calculations ---- */
function weekTotal(id, mon) {
  const end = add(mon, 7), inWk = x => x.date >= mon && x.date < end;
  let n = S.logs.filter(l => l.t === id && inWk(l)).reduce((a, l) => a + l.v, 0);
  if (id === 'gym') n += S.workouts.filter(inWk).length;
  return n;
}
// Optional week-by-week running plan, kept in your data: { 'Monday date': [km for the week, long run km] }
const planned = (x, mon) => x.id === 'run' && S.plan?.[mon] || null;
const goalFor = (x, mon) => planned(x, mon)?.[0] || x.goal;
const longIn = mon => Math.max(0, ...S.logs.filter(l => l.t === 'run' && l.date >= mon && l.date < add(mon, 7)).map(l => l.v));
function runWeeks() { // [weeks in a row now, best ever]
  const wk = new Set(S.logs.filter(l => l.t === 'run').map(l => monday(l.date))), now = monday(today());
  let best = 0, cur = 0, w = wk.has(now) ? now : add(now, -7);
  while (wk.has(w)) { cur++; w = add(w, -7); }
  for (const m of wk) if (!wk.has(add(m, -7))) { let n = 0, d = m; while (wk.has(d)) { n++; d = add(d, 7); } best = Math.max(best, n); }
  return [cur, best];
}
const habitWeek = (h, mon) => [0, 1, 2, 3, 4, 5, 6].filter(i => h.days[add(mon, i)]).length;
function streak(h) {
  let n = 0;
  if (h.freq >= 7) { let d = today(); if (!h.days[d]) d = add(d, -1); while (h.days[d]) { n++; d = add(d, -1); } return [n, 'day']; }
  let w = monday(today()); if (habitWeek(h, w) < h.freq) w = add(w, -7);
  while (habitWeek(h, w) >= h.freq) { n++; w = add(w, -7); }
  return [n, 'week'];
}
function tickDistances(km, date) { // one long run can tick off distance milestones
  const hit = [];
  for (const g of S.goals) for (const m of g.ms) if (m.km && !m.done && km >= m.km) { m.done = date; hit.push(m.name); }
  return hit;
}
function challenge() {
  const mon = monday(today()), c = S.challenges[mon] || {};
  const n = CHALLENGES.length, base = Math.round(gap('2026-12-28', mon) / 7);
  return { mon, c, text: CHALLENGES[(((base + (c.swap || 0) * 5) % n) + n) % n] };
}

/* ---- Garmin sync ---- */
let syncing = false;
async function sync(manual) {
  if (!G.url || syncing || (!manual && (!navigator.onLine || Date.now() - (G.last || 0) < 18e5))) return;
  syncing = true; if (manual) toast('Syncing with Garmin');
  const began = Date.now();
  try {
    const since = G.last ? add(iso(new Date(G.last)), -14) : '', got = [];
    for (let start = 0, more = true; more && start < 5000; start += 100) {
      const res = await fetch(`${G.url}/runs?start=${start}${since ? '&since=' + since : ''}`, { headers: { Authorization: 'Bearer ' + G.code } });
      const o = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(o.runs)) throw new Error(o.error || 'That address isn\'t your Garmin sync.');
      got.push(...o.runs); more = o.more;
    }
    const hidden = new Set(S.hidden || []), hit = []; let n = 0;
    for (const x of got) {
      if (hidden.has(x.id)) continue;
      let l = S.logs.find(y => y.gid === x.id);
      if (!l) { // a run you typed in yourself becomes the Garmin one
        l = S.logs.find(y => y.t === 'run' && !y.gid && y.date === x.date && Math.abs(y.v - x.km) <= Math.max(0.5, x.km * 0.1));
        if (!l) { l = { id: uid(), t: 'run' }; S.logs.push(l); } n++;
      }
      Object.assign(l, { gid: x.id, date: x.date, v: x.km, sec: x.sec, hr: x.hr });
      if (x.date >= S.start) hit.push(...tickDistances(x.km, x.date));
    }
    try {
      const o = await call('/recovery?date=' + today()); S.rec = { ...S.rec, ...o.days };
      for (const d of Object.keys(S.rec)) if (d < add(today(), -60)) delete S.rec[d];
      G.miss = o.missing?.length ? o.missing.join(', ') : ''; } catch (e) { G.miss = e.message; }
    G.last = began; delete G.err; saveG(); save(); bg();
    await note(); saveG();
    bg(); fill();
    if (manual || n) toast(hit.length ? `Milestone: ${hit.join(', ')}` : n ? `${n} new ${n === 1 ? 'run' : 'runs'} from Garmin` : 'Garmin is up to date');
  } catch (e) {
    G.err = e instanceof TypeError ? 'Couldn\'t reach your Garmin sync. Check the address and your connection.' : e.message; saveG();
    if (manual) { render(); toast(G.err); }
  } finally { syncing = false; }
}
const longest = x => { if (x.id !== 'run') return ''; const l = S.logs.filter(y => y.t === 'run').reduce((a, b) => !a || b.v > a.v ? b : a, null); return l ? ` Longest run: ${fmt(l.v)} km, ${nice(l.date)} ${l.date.slice(0, 4)}.` : ''; };
/* ---- coach ---- */
let chat = [], thinking = false;
async function call(path, body) {
  const res = await fetch(G.url + path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + G.code, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
  const o = await res.json().catch(() => ({})); if (!res.ok) throw new Error(o.error || 'Your Garmin sync needs updating.'); return o;
}
const runT = () => S.targets.find(y => y.id === 'run') || { id: 'run', goal: 0 };
const gymToday = () => S.workouts.some(w => w.date === today()) || S.logs.some(l => l.t === 'gym' && l.date === today());
// What the coach rules need, from your data. Used for today's call, the weekly review and the morning message.
const gymAll = () => [...S.workouts.map(w => ({ date: w.date, group: Coach.workoutGroup(w.ex), ex: w.ex })), ...S.logs.filter(l => l.t === 'gym').map(l => ({ date: l.date, group: l.g || null, n: l.v }))].sort((a, b) => a.date < b.date ? 1 : -1);
const inputs = () => ({ day: today(), rec: S.rec, runs: S.logs.filter(l => l.t === 'run'), runGoal: runT().goal, runDays: S.runDays || 0, plan: S.plan, gymGoal: S.targets.find(y => y.id === 'gym')?.goal ?? null, gym: gymAll(), fix: S.fix, events: allEvents() });
const todayCall = () => Coach.day(inputs());
/* ---- quick add, to-dos and plans you type in yourself ---- */
// S.events: same shape as calendar events plus an id. S.todos: [{ id, t, d (date or null), done (date) }]
function allEvents() {
  const cal = G.cal?.events || [], k = x => x.t.toLowerCase() + x.d + (x.s || ''), have = new Set(cal.map(k));
  return [...cal, ...(S.events || []).filter(x => !have.has(k(x)))].sort((a, b) => a.d + (a.s || '') < b.d + (b.s || '') ? -1 : 1);
}
function tidy() { for (const m in S.fix || {}) if (m < monday(today())) delete S.fix[m]; const old = add(today(), -30); if (S.events) S.events = S.events.filter(x => x.ed >= old); if (S.todos) S.todos = S.todos.filter(x => !x.done || x.done >= old); }
let kind = null; // set when you tap a different type under the box
function readQuick() { const v = $('#qa')?.value.trim(); if (!v) return null; const q = parseQuick(v, today()); if (kind) q.kind = kind; return q; }
function quickHint() {
  const e = $('#qh'); if (!e) return; const q = readQuick(); if (!q) { e.innerHTML = ''; return; }
  const x = toEvent(q, today()), when = d => d === today() ? 'today' : d === add(today(), 1) ? 'tomorrow' : nice(d);
  const say = q.kind === 'drink' ? `A night of drinking, ${q.d === today() ? 'tonight' : 'last night'}` : q.kind === 'food' ? `${q.t}. Estimates the calories` : q.kind === 'todo' ? `${q.t}${q.d ? `, ${when(q.d)}` : ''}${q.time ? ` ${Coach.hour(q.time)}` : ''}` : `${x.t}, ${when(x.d)}${x.ed > x.d && x.all ? ` to ${nice(x.ed)}` : ''}${x.s ? ` ${Coach.hour(x.s)}` : ', all day'}`;
  e.innerHTML = `<p>${esc(say)}</p><div class="seg" role="group" aria-label="Add as">${[['food', 'Food'], ['event', 'Plan'], ['todo', 'To-do']].map(([k, n]) => `<button type="button" data-a="kind" data-k="${k}" aria-pressed="${q.kind === k}">${n}</button>`).join('')}</div>`;
}
function quickSave() {
  const q = readQuick(); if (!q) return; kind = null; $('#qa').value = '';
  if (q.kind === 'food') { estimate(q.t); return; }
  if (q.kind === 'drink') { setDrink(q.d, 1); return toast(`Logged. ${nightsN(drNights(today().slice(0, 4)))} this year`); }
  if (q.kind === 'todo') (S.todos ??= []).push({ id: uid(), t: q.time ? `${q.t}, ${Coach.hour(q.time)}` : q.t, d: q.d }); else (S.events ??= []).push({ id: uid(), ...toEvent(q, today()) });
  commit(); toast(q.kind === 'todo' ? (q.d && q.d > today() ? `To-do added for ${nice(q.d)}` : 'To-do added') : `Added for ${q.d === today() || !q.d ? 'today' : nice(q.d)}`);
}
const quickForm = () => `<div class="box">${looking ? '<p role="status" class="mute" style="padding:14px 8px">Working out the calories</p>' : `<div id="qh" aria-live="polite"></div><form class="add" id="qf"><input id="qa" maxlength="200" placeholder="Add anything" aria-label="Add food, a plan or a to-do" autocomplete="off" enterkeyhint="done"><button type="button" data-a="photo" aria-label="Photo of your food">${icon('camera')}</button><button class="main" aria-label="Add">${icon('plus')}</button></form>`}</div>`;
const soon = () => allEvents().filter(x => x.ed >= today());
let allTodos = false;
const openTodos = () => (S.todos || []).filter(x => !x.done).sort((a, b) => (a.d || '9') < (b.d || '9') ? -1 : 1), dueTodos = () => openTodos().filter(x => !x.d || x.d <= today());
/* ---- today: one list ---- */
// big: training. tick: [action, attributes, done?]. act: what a tap on the words does. side: text instead of a tick.
function li(t, sub, o) {
  const on = o.tick?.[2], words = `<span class="${o.big ? 'bigt' : ''}">${esc(t)}</span>${sub ? `<small class="num">${esc(sub)}</small>` : ''}`;
  return `<li class="${on ? 'on' : ''}">${o.act ? `<button class="tx" ${o.act}>${words}</button>` : `<div class="tx">${words}</div>`}${o.tick ? `<button class="ck ${on ? 'on' : ''}" data-a="${o.tick[0]}" ${o.tick[1]} aria-pressed="${!!on}" aria-label="${on ? 'Undo' : 'Done'}: ${esc(t)}">${on ? icon('ok') : ''}</button>` : o.side ? `<span class="side num">${esc(o.side)}</span>` : ''}</li>`;
}
// Weekdays: gym in the morning, run in the afternoon. Weekends: one thing, whenever suits.
const isWeek = d => D(d).getDay() % 6 > 0, partOf = d => isWeek(d) ? ['Morning. ', 'Afternoon. '] : ['', ''];
function trainRows(r, call) {
  const t = today(), out = []; let n = 0, done = 0;
  if (S.active?.mode === 'live') out.push(li(S.active.name || 'Workout', 'In progress. Tap to go back to it', { big: 1, act: 'data-a="tab" data-id="gym"' }));
  const runs = S.logs.filter(l => l.t === 'run' && l.date === t), lifts = S.workouts.filter(w => w.date === t), typed = S.logs.filter(l => l.t === 'gym' && l.date === t);
  for (const l of runs) { n++; done++; out.push(li(`${fmt(l.v)} km run`, pace(l).slice(2), { big: 1, tick: ['undoRun', `data-id="${l.id}"`, 1] })); }
  for (const w of lifts) { n++; done++; out.push(li(titleOf(w), `${Object.keys(w.ex).length} exercises`, { big: 1, act: `data-a="past" data-k="${esc(w.key)}"`, tick: ['past', `data-k="${esc(w.key)}"`, 1] })); }
  for (const l of typed) { n++; done++; out.push(li('Gym', '', { big: 1, tick: ['undoGym', `data-id="${l.id}"`, 1] })); }
  const see = k => `data-a="sess" data-d="${t}" data-k="${k}"`, away = r.away ? 'Optional, you\'re away. ' : '';
  const when = partOf(t), todo = [() => {
    if (r.gym && S.active?.mode !== 'live') { n++; const L = r.g.lifts || []; out.push(li(r.gym, away + when[0] + (L.length ? `${L.length} ${L.length === 1 ? 'exercise' : 'exercises'}, starting with ${L[0].name.replace(/ \(.*/, '').toLowerCase()}` : 'Pick a routine or start empty'), { big: 1, act: see('gym'), tick: ['gymDone', `data-g="${r.g.group || ''}"`] })); }
  }, () => {
    if (r.km) { n++; out.push(li(`${runName(r)}, ${fmt(r.km)} km`, away + when[1] + (r.pace && !r.race ? `${Coach.clock(r.pace)} /km or slower, about ${mm(r.km * r.pace)}` : 'At a pace where you can chat'), { big: 1, act: see('run'), tick: ['didRun', `data-v="${r.km}"`] })); }
  }]; for (const f of isWeek(t) ? todo : todo.reverse()) f();
  if (!out.length) out.push(li(call.ready.level === 'tired' ? 'Rest today' : 'Rest day', call.ready.level === 'tired' ? 'A walk or some stretching is plenty. Skip the gym too.' : call.s.text, { big: 1 }));
  return { html: out.join(''), n, done };
}
const link = (id, name, value, sub) => `<button class="lnk" data-a="tab" data-id="${id}"><span><b>${esc(name)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><span class="val num">${esc(value || '')}</span>${icon('next')}</button>`;
const back = (title, to) => `<div class="bk"><button data-a="tab" data-id="${to || 'me'}">${icon('back')}${to === 'today' ? 'Today' : to === 'plan' ? 'Train' : 'Me'}</button></div><h1>${title}</h1>`;
const trainTop = on => `<h1>Train</h1><div class="seg" role="group" aria-label="View">${[['plan', 'Plan'], ['gym', 'Gym'], ['progress', 'Progress']].map(([k, n]) => `<button data-a="tab" data-id="${k}" aria-pressed="${k === on}">${n}</button>`).join('')}</div>`;
/* ---- daily checklist: habits, ticked from Today ---- */
const daily = () => S.habits.filter(h => h.freq >= 7), born = h => h.since || S.start;
function fullDay(d) { const a = daily().filter(h => born(h) <= d); return a.length ? a.every(h => h.days[d]) : null; }
function allStreak() { let n = 0, d = today(); if (!fullDay(d)) d = add(d, -1); while (fullDay(d)) { n++; d = add(d, -1); } return n; }
/* ---- nights you drink. S.drinks: { date of the evening: 1 } ---- */
let drAt = null; // month on screen, YYYY-MM
const drNights = y => Object.keys(S.drinks || {}).filter(d => d.startsWith(y)).length, tonight = () => new Date().getHours() < 5 ? add(today(), -1) : today(); // before 5 am still counts as last night out
const drFrom = () => [S.drinkFrom, ...Object.keys(S.drinks || {})].filter(Boolean).sort()[0];
const nightsN = n => `${n} ${n === 1 ? 'night' : 'nights'}`;
function setDrink(d, on) { S.drinks ??= {}; S.drinkFrom ??= today(); on ? S.drinks[d] = 1 : delete S.drinks[d]; commit(); }
function drinksView() {
  const t = today(), y = t.slice(0, 4), n = drNights(y), now = tonight(), last = add(now, -1), at = drAt || t.slice(0, 7), first = at + '-01', days = new Date(+at.slice(0, 4), +at.slice(5), 0).getDate(), lead = (D(first).getDay() + 6) % 7, prev = drNights(+y - 1), past = Object.keys(S.drinks || {}).filter(d => d <= now).sort().pop(), dry = past ? gap(past, now) - (S.drinks[now] ? 0 : 1) : 0, sl = Coach.drinkSleep(S.rec, S.drinks || {}, drFrom() || t, t);
  const b = (d, name) => `<button data-a="drink" data-d="${d}" aria-pressed="${!!S.drinks?.[d]}" class="${S.drinks?.[d] ? 'main' : ''}">${S.drinks?.[d] ? icon('ok') : ''}${name}</button>`, mon = (k, o) => D(k + '-01').toLocaleDateString(undefined, o);
  return back('Drinks') + `<section class="card"><p class="big1 num">${n}</p><p class="num">${n === 1 ? 'night' : 'nights'} in ${y}${S.drinkCap ? `, out of a limit of ${S.drinkCap}` : ''}</p>${S.drinkCap ? `<div class="bar"><i style="width:${Math.min(100, n / S.drinkCap * 100)}%"></i></div>` : ''}
      <p class="mute num" style="margin-top:8px">${[dry > 1 ? `${dry} nights since your last drink` : '', prev ? `${nightsN(prev)} in ${y - 1}` : ''].filter(Boolean).join('. ')}</p><p style="margin-top:14px;font-weight:600">Did you drink?</p><div class="btns" style="margin-top:8px">${b(last, 'Last night')}${b(now, 'Tonight')}</div></section>
    ${sl ? `<section class="card"><h3>Your sleep</h3><p class="num">After a night of drinking, your sleep score is about ${Math.abs(sl.diff)} points ${sl.diff < 0 ? 'lower' : 'higher'} (${nightsN(sl.drank)} against ${sl.dry} without).</p></section>` : ''}
    <section class="card"><div class="wkh"><button class="icon" data-a="drMon" data-v="-1" aria-label="Month before">${icon('back')}</button><div><h3>${mon(at, { month: 'long', year: 'numeric' })}</h3><p class="mute num">${nightsN(drNights(at))}</p></div><button class="icon" data-a="drMon" data-v="1" aria-label="Month after" ${at >= t.slice(0, 7) ? 'disabled' : ''}>${icon('next')}</button></div>
      <div class="cal"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span>${'<i></i>'.repeat(lead)}${[...Array(days)].map((_, i) => { const d = add(first, i); return `<button class="num ${d === t ? 'now' : ''}" data-a="drink" data-d="${d}" aria-pressed="${!!S.drinks?.[d]}" aria-label="${nice(d)}" ${d > t ? 'disabled' : ''}>${i + 1}</button>`; }).join('')}</div><p class="mute" style="margin-top:10px">Tap a date to change it. It means the evening, so a late night on Saturday goes on Saturday.</p></section>
    <section class="card"><h3>${y} by month</h3><div class="mos num">${[...Array(12)].map((_, i) => { const k = `${y}-${String(i + 1).padStart(2, '0')}`; return `<button data-a="drTo" data-k="${k}" ${k > t.slice(0, 7) ? 'disabled' : ''}><span>${mon(k, { month: 'short' })}</span><b>${k > t.slice(0, 7) ? '–' : drNights(k)}</b></button>`; }).join('')}</div></section>
    <div class="btns" style="margin:0 6px"><button data-a="drCap">${S.drinkCap ? 'Change limit' : 'Set a limit for the year'}</button></div><p class="mute" style="margin:14px 6px">The AI coach doesn't see this. It's only on your phone and in your own backup.</p>`;
}
/* ---- body photos: kept in this phone's own storage, never uploaded, backed up or shown to the AI ---- */
let shots = null, shotsOpen = false, cmp = [null, null];
const shotDB = (mode, f) => new Promise((ok, no) => { const r = indexedDB.open('blueline-photos', 1); r.onupgradeneeded = () => r.result.createObjectStore('p', { keyPath: 'id' }); r.onerror = () => no(r.error); r.onsuccess = () => { const t = r.result.transaction('p', mode), q = f(t.objectStore('p')); t.oncomplete = () => { r.result.close(); ok(q.result); }; t.onabort = t.onerror = () => { r.result.close(); no(t.error); }; }; });
async function loadShots() { try { const a = await shotDB('readonly', s => s.getAll()); shots?.forEach(x => URL.revokeObjectURL(x.url)); shots = a.sort((x, y) => x.date < y.date ? -1 : x.date > y.date ? 1 : x.id < y.id ? -1 : 1).map(x => ({ ...x, url: URL.createObjectURL(new Blob([x.buf], { type: 'image/jpeg' })) })); } catch { shots = []; toast('Couldn\'t open your photos'); } bg(); }
function shotsCard() {
  let h = '<section class="card">';
  if (!shotsOpen) return h + '<p>See how you change over time. Photos are hidden until you open them.</p><p class="mute" style="margin-top:8px">They stay on this phone only. They\'re not uploaded, not in your backup, and the AI never sees them.</p><div class="btns"><button class="main" data-a="shots">Open photos</button></div></section>';
  if (!shots) return h + '<p role="status">Opening</p></section>';
  const pick = (x, i) => shots.find(s => s.id === cmp[i]) || (i ? shots[shots.length - 1] : shots[0]);
  if (shots.length > 1) { const a = [pick(0, 0), pick(0, 1)]; h += `<div class="cmp">${a.map((x, i) => `<div><img src="${x.url}" alt="Photo from ${nice(x.date)}"><select data-cmp="${i}" aria-label="${i ? 'Second' : 'First'} photo">${shots.map(s => `<option value="${s.id}" ${s.id === x.id ? 'selected' : ''}>${nice(s.date).replace(/^\w+,? /, '')} ${s.date.slice(0, 4)}</option>`).join('')}</select></div>`).join('')}</div>`; const n = gap(a[0].date, a[1].date); if (n) h += `<p class="mute num" style="margin-top:8px">${Math.abs(n)} days apart</p>`; }
  h += shots.length ? `<div class="grid">${[...shots].reverse().map(x => `<button data-a="shot" data-id="${x.id}" aria-label="Photo from ${nice(x.date)}"><img src="${x.url}" alt="" loading="lazy"><small class="num">${nice(x.date).replace(/^\w+,? /, '')}</small></button>`).join('')}</div>` : '<p class="mute">No photos yet. Every 2 to 4 weeks is plenty. Use the same spot, light and time of day so they compare fairly.</p>';
  return h + '<div class="btns"><button class="main" data-a="addShot">Add photo</button><button data-a="shots">Hide</button></div><p class="mute" style="margin-top:12px">Only on this phone. Deleting the app deletes them, so save any you want to keep to your camera roll.</p></section>';
}
/* ---- calendar: read-only, refreshed when you open the app ---- */
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone, nowHM = () => new Date().toTimeString().slice(0, 5), calPath = x => `/calendar?day=${today()}&tz=${encodeURIComponent(zone())}${x || ''}`;
const gotCal = o => { G.cal = { on: o.on, bad: o.bad, events: o.events || [], at: Date.now() }; saveG(); bg(); };
async function loadCal(fresh) {
  if (!G.url || (!fresh && (!navigator.onLine || Date.now() - (G.cal?.at || 0) < 6e5))) return;
  try { gotCal(await call(calPath(fresh ? '&fresh=1' : ''))); if (fresh) toast(G.cal.on ? 'Calendar is up to date' : 'No calendar connected yet'); } catch (e) { if (G.cal?.on || fresh) { G.cal = { ...G.cal, err: e instanceof TypeError ? 'Couldn\'t reach your calendar.' : e.message }; saveG(); bg(); } if (fresh) toast(G.cal.err); }
}
const evTime = (x, d) => x.all || (x.d < d && x.ed > d) ? 'All day' : x.d < d ? `Until ${Coach.hour(x.e)}` : Coach.hour(x.s);
const evRow = (x, d) => `<li><span class="num">${evTime(x, d)}</span>${x.id ? `<button class="evb" data-a="editEv" data-id="${x.id}">${esc(x.t)}</button>` : `<span>${esc(x.t)}</span>`}</li>`;
function calCard() {
  if (!G.url) return '';
  const c = G.cal || {}, n = c.events?.length || 0, err = c.bad ? 'The CALENDAR_URL in Cloudflare isn\'t a private calendar link.' : c.err;
  return `<div class="card"><h3>Calendar</h3>${err ? `<p style="color:var(--bad);margin-top:4px">${esc(err)}</p>` : ''}${c.on ? `<p class="mute num">Connected, read-only. ${n} ${n === 1 ? 'event' : 'events'} in the next six months. Your coach sees their names and times.</p><div class="btns"><button class="main" data-a="calGet">Refresh</button><button data-a="calAdd">Add another</button><button class="text" data-a="calOff">Disconnect</button></div>`
    : `<p class="mute">Shows your events and plans training around them. It can't change your calendar.</p><ol class="mute" style="padding-left:20px;margin:8px 0"><li>On a computer, open Google Calendar, then Settings.</li><li>Under "Settings for my calendars", pick your calendar.</li><li>Copy "Secret address in iCal format". Anyone with it can read your calendar, so don't share it.</li><li>In Cloudflare, add it as a secret named CALENDAR_URL, next to your Garmin key. Or paste it here.</li></ol><div class="btns"><button class="main" data-a="calGet">Check connection</button><button data-a="calAdd">Paste link</button></div>`}</div>`;
}
/* ---- automatic backup, to your own Cloudflare account ---- */
if (!G.id) { G.id = uid() + uid(); saveG(); }
const installed = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches, FIVE = 3e5;
async function squash(text, way) {
  const S2 = way === 'un' ? window.DecompressionStream : window.CompressionStream, b = way === 'un' ? text : new TextEncoder().encode(text);
  if (!S2) return b; return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new S2('gzip'))).arrayBuffer());
}
let backing = false;
async function keepBackup(now) { // on by itself in the home screen app; a browser tab has to ask, so it can't replace the phone's copy
  if (!G.url || backing || !(now || installed() || G.bkOn)) return;
  const wait = FIVE - (Date.now() - (G.bk || 0)); if (!now && wait > 0) { clearTimeout(keepBackup.t); keepBackup.t = setTimeout(keepBackup, wait + 1000); return; }
  if (G.other && !now) return; if (!now && !S.logs.length && !S.workouts.length && !S.food) return; // nothing worth keeping yet
  backing = true;
  try {
    const q = new URLSearchParams({ id: G.id, day: today(), runs: S.logs.filter(l => l.t === 'run').length, workouts: S.workouts.length }); if (now === 'take' || G.take) q.set('take', '1');
    const res = await fetch(`${G.url}/backup?${q}`, { method: 'POST', headers: { Authorization: 'Bearer ' + G.code, 'Content-Type': 'application/octet-stream' }, body: await squash(JSON.stringify(S)) }), o = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(o.error || 'The backup didn\'t work.');
    if (o.mine) { G.bk = Date.now(); delete G.take; delete G.other; delete G.bkErr; if (now) { G.bkOn = 1; toast('Backed up'); } } else { G.other = o.list?.[0] || {}; if (now) toast('There\'s already a backup from another phone or browser'); }
  } catch (e) { G.bkErr = e instanceof TypeError ? 'Couldn\'t reach Cloudflare. It will try again.' : e.message; if (now) toast(G.bkErr); }
  backing = false; saveG(); if (tab === 'data') bg();
}
const ago = ts => `${iso(new Date(ts)) === today() ? 'today' : nice(iso(new Date(ts)))} at ${new Date(ts).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
function backupCard() {
  const o = G.other;
  return `<div class="card"><h3>Backup</h3>${G.url ? (o ? `<p style="margin-top:6px;font-weight:600">There's a backup from another phone or browser${o.at ? `, saved ${ago(o.at)} with ${o.workouts} workouts and ${o.runs} runs` : ''}.</p><p class="mute">Restore it to carry on here, or back up this one instead. The old copies are kept.</p><div class="btns"><button class="main" data-a="cloud">Restore it</button><button data-a="bkTake">Use this one instead</button></div>`
    : `<p class="mute num">${G.bk ? `Backed up ${ago(G.bk)}.` : 'Not backed up yet.'} ${installed() || G.bkOn ? 'It saves by itself to your own Cloudflare account, and keeps two weeks of copies plus one a month.' : 'Open Blue Line from your home screen and it backs up by itself.'}</p>${G.bkErr ? `<p style="color:var(--bad)">${esc(G.bkErr)}</p>` : ''}<div class="btns"><button class="main" data-a="bkNow">Back up now</button><button data-a="cloud">Restore</button></div>`) : '<p class="mute">Everything is stored only on this phone. Connect Garmin below and it will back up by itself.</p>'}
    <details><summary>Use a file instead</summary><p class="mute">${S.backup ? 'Last saved to a file ' + nice(S.backup) : 'Keep your own copy outside Cloudflare.'}</p><div class="btns"><button data-a="backup">Save to a file</button><button data-a="restore">Restore from a file</button></div></details></div>`;
}
function replaceAll(text, after) {
  let o; try { o = JSON.parse(text); } catch { /* handled below */ }
  if (!o || o.v !== 1 || !['goals', 'targets', 'habits', 'logs', 'workouts'].every(k => Array.isArray(o[k]))) throw new Error('That isn\'t a Blue Line backup.');
  const d = $('#sheet'); if (d.open) d.close();
  d.innerHTML = `<h3>Replace everything in the app?</h3><p class="mute">The backup has ${o.logs.length} logs and ${o.workouts.length} workouts. What's in the app now will be lost.</p><div class="btns"><button class="main" id="yes">Replace</button><button id="no">Cancel</button></div>`;
  d.showModal(); $('#no').onclick = () => d.close();
  $('#yes').onclick = () => { S = { ...seed(), ...o }; if (!o.runDays) { delete S.runDays; weekly(); } delete G.last; after?.(); saveG(); d.close(); commit(); toast('Backup restored'); };
}
async function cloudList() {
  try {
    const { list } = await call('/backup?id=' + G.id), d = $('#sheet'); if (!list.length) return toast('No backups yet');
    d.innerHTML = `<h3>Restore a backup</h3><div class="picks">${list.map(x => `<button data-day="${esc(x.day)}"><span>${ago(x.at)}</span><span class="mute num">${x.workouts} workouts, ${x.runs} runs</span></button>`).join('')}</div><div class="btns"><button id="no">Cancel</button></div>`;
    d.showModal(); d.scrollTop = 0; $('#no').onclick = () => d.close();
    d.querySelectorAll('[data-day]').forEach(b => b.onclick = async () => {
      try {
        const res = await fetch(`${G.url}/backup?day=${b.dataset.day}`, { headers: { Authorization: 'Bearer ' + G.code } }); if (!res.ok) throw new Error((await res.json()).error);
        let bytes = new Uint8Array(await res.arrayBuffer()); if (bytes[0] === 31 && bytes[1] === 139) bytes = await squash(bytes, 'un');
        replaceAll(new TextDecoder().decode(bytes), () => { if (G.other) { G.take = 1; G.bkOn = 1; delete G.other; } });
      } catch (e) { toast(e instanceof TypeError ? 'Couldn\'t connect. Try again.' : e.message); }
    });
  } catch (e) { toast(e instanceof TypeError ? 'Couldn\'t connect. Try again.' : e.message); }
}
/* ---- training plan: what's next, then week by week ---- */
let wkAt = 0, pick0 = {}; // weeks from now, and the sessions on screen so a tap can open them
const planWeeks = () => Object.keys(S.plan || {}).sort(), lastWk = () => { const k = planWeeks(), now = monday(today()); return k.length && k[k.length - 1] > now ? gap(now, k[k.length - 1]) / 7 : 3; };
const whenIs = d => { const n = gap(today(), d); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : nice(d); };
const mm = s => { const m = Math.round(s / 300) * 5; return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
const runName = r => r.race ? 'Race day' : r.long ? 'Long run' : 'Easy run';
function runSub(r) { return [`${fmt(r.km)} km`, r.pace && !r.race ? `${Coach.clock(r.pace)} /km or slower` : '', r.pace && !r.race ? `about ${mm(r.km * r.pace)}` : ''].filter(Boolean).join(', '); }
function dayItems(r, d) { // what was done on this day, and what's still to do
  const t = today(), out = S.logs.filter(l => l.t === 'run' && l.date === d).map(l => ({ k: 'run', t: `${fmt(l.v)} km run`, s: pace(l).slice(2), done: 1 }));
  for (const w of S.workouts.filter(w => w.date === d)) out.push({ k: 'gym', t: titleOf(w), s: `${Object.keys(w.ex).length} exercises`, done: 1 });
  for (const l of S.logs.filter(l => l.t === 'gym' && l.date === d)) out.push({ k: 'gym', t: 'Gym', done: 1 });
  if (d >= t && r) { const away = r.away ? 'Optional, you\'re away. ' : ''; const when = partOf(d), add1 = [() => { if (r.gym) out.push({ k: 'gym', t: r.gym, s: away + when[0] + (r.g.lifts?.length ? r.g.lifts.slice(0, 2).map(l => l.name.replace(/ \(.*/, '')).join(', ') + (r.g.lifts.length > 2 ? ` and ${r.g.lifts.length - 2} more` : '') : ''), open: 'gym' }); }, () => { if (r.km) out.push({ k: r.long ? 'long' : 'run', t: runName(r), s: away + when[1] + runSub(r), open: 'run' }); }]; for (const f of isWeek(d) ? add1 : add1.reverse()) f(); }
  if (!out.length) out.push({ k: 'rest', t: d < t ? 'Nothing logged' : 'Rest' });
  return out;
}
/* ---- weeks you arrange yourself. S.fix: { monday: { date: { run: [km, 1 if long], gym: group } } } ---- */
function ownWeek(mon) { // the first change copies the suggested week, from today on, and then it's left alone
  if (S.fix?.[mon]) return S.fix[mon];
  const w = {}; for (const r of Coach.project({ ...inputs(), rec: {} }, add(mon, 6))) if (r.d >= mon && (r.km || r.gym)) w[r.d] = { ...(r.km && { run: [r.km, r.long ? 1 : 0] }), ...(r.gym && { gym: r.g.group || 'Gym' }) };
  return (S.fix ??= {})[mon] = w;
}
const didThat = (d, k) => k === 'run' ? S.logs.some(l => l.t === 'run' && l.date === d) : gymAll().some(g => g.date === d);
const GYM = { Push: 'Push day', Pull: 'Pull day', Legs: 'Leg day', Gym: 'Gym' };
function heads(w) { // a gentle note when legs land somewhere awkward
  for (const d in w) if (w[d].gym === 'Legs') { if (w[d].run) return ' Legs and a run on one day is a lot, so do the run first.'; if (w[add(d, 1)]?.run?.[1]) return ' That puts legs the day before your long run.'; } return '';
}
function moveSess(from, to, k) {
  if (from === to) return; if (to < today()) return toast('That day has passed'); if (didThat(to, k)) return toast(k === 'run' ? 'You\'ve already run that day' : 'You\'ve already done gym that day');
  const w = ownWeek(monday(from)), a = (w[from] ??= {}), b = (w[to] ??= {}), x = a[k], y = b[k]; if (!x) return render(); // swaps if both days have one
  b[k] = x; if (y) a[k] = y; else delete a[k]; commit(); toast(`${y ? 'Swapped with' : 'Moved to'} ${nice(to)}.${heads(w)}`);
}
const daysLeft = mon => [0, 1, 2, 3, 4, 5, 6].map(i => add(mon, i)).filter(d => d >= today());
const pickDay = (d, k) => form(`Move ${k === 'run' ? 'run' : 'gym'}`, [{ n: 'd', label: 'To', opts: daysLeft(monday(d)).map(x => [x, whenIs(x)]), v: d }], o => moveSess(d, o.d, k));
let drag = null, dropped = 0;
function dragStart(e) {
  const g = e.target.closest('.grip'); if (!g || e.button) return; const el = g.closest('.it');
  drag = { g, el, d: g.dataset.d, k: g.dataset.k, x: e.clientX, y: e.clientY, sy: scrollY, px: e.clientX, py: e.clientY, on: false }; g.setPointerCapture(e.pointerId);
}
function dragDraw() {
  if (!drag?.on) return; const { el, px, py, x, y, sy } = drag, edge = py < 90 ? -9 : py > innerHeight - 150 ? 9 : 0; if (edge) scrollBy(0, edge);
  el.style.transform = `translate(${(px - x) * .25}px, ${py - y + scrollY - sy}px) scale(1.02)`;
  const li = document.elementsFromPoint(innerWidth / 2, py).map(q => q.closest('.days li')).find(Boolean); drag.to = li?.dataset.d >= today() ? li.dataset.d : null;
  document.querySelectorAll('.days li').forEach(q => q.classList.toggle('over', q.dataset.d === drag.to && drag.to !== drag.d)); requestAnimationFrame(dragDraw);
}
function dragMove(e) { if (!drag) return; drag.px = e.clientX; drag.py = e.clientY; if (!drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) { drag.on = true; drag.el.classList.add('lift1'); requestAnimationFrame(dragDraw); } }
function dragEnd(e) {
  if (!drag) return; const { on, el, d, k, to } = drag; drag = null; el.classList.remove('lift1'); el.style.transform = ''; document.querySelectorAll('.days .over').forEach(q => q.classList.remove('over'));
  if (on) { dropped = Date.now(); if (e.type === 'pointerup' && to) moveSess(d, to, k); }
}
document.addEventListener('pointerdown', dragStart); document.addEventListener('pointermove', dragMove); document.addEventListener('pointerup', dragEnd); document.addEventListener('pointercancel', dragEnd);
function planTop() {
  const t = today(), now = monday(t); wkAt = Math.max(-8, Math.min(wkAt, lastWk()));
  const mon = add(now, wkAt * 7), all = Coach.project(inputs(), add(mon, 6) > add(t, 7) ? add(mon, 6) : add(t, 7)), by = Object.fromEntries(all.map(r => [r.d, r])); pick0 = by;
  const ks = planWeeks(), at = ks.indexOf(mon), goal = goalFor(runT(), mon), ran = weekTotal('run', mon), x = S.targets.find(y => y.id === 'gym');
  let h = '';
  const km = all.filter(r => r.d >= mon && r.d <= add(mon, 6)).reduce((a, r) => a + r.km, 0), evs = allEvents(), ev = d => Coach.onDay(evs, d);
  h += `<section class="card wkc"><div class="wkh"><button class="icon" data-a="wk" data-v="-1" aria-label="Week before" ${wkAt <= -8 ? 'disabled' : ''}>${icon('back')}</button><div><h3>${at >= 0 ? `Week ${at + 1} of ${ks.length}` : wkAt === 0 ? 'This week' : wkAt < 0 ? `${-wkAt} ${wkAt === -1 ? 'week' : 'weeks'} ago` : 'Coming up'}</h3><p class="mute num">${nice(mon).replace(/^\w+,? /, '')} to ${nice(add(mon, 6)).replace(/^\w+,? /, '')}</p></div><button class="icon" data-a="wk" data-v="1" aria-label="Week after" ${wkAt >= lastWk() ? 'disabled' : ''}>${icon('next')}</button></div>
    <p class="num wks">${wkAt <= 0 ? `${fmt(ran)} of ${fmt(goal)} km` : `${fmt(km)} km`}${x ? `, ${wkAt <= 0 ? `${weekTotal('gym', mon)} of ${x.goal}` : all.filter(r => r.d >= mon && r.d <= add(mon, 6) && r.gym).length} gym` : ''}</p>${wkAt <= 0 ? `<div class="bar ${ran >= goal ? 'ok' : ''}"><i style="width:${Math.min(100, ran / goal * 100)}%"></i></div>` : ''}
    <ul class="days">${[0, 1, 2, 3, 4, 5, 6].map(i => { const d = add(mon, i), its = dayItems(by[d], d); return `<li data-d="${d}" class="${d === t ? 'now' : ''}"><div class="dd"><span>${'Mon Tue Wed Thu Fri Sat Sun'.split(' ')[i]}</span><b class="num">${D(d).getDate()}</b></div><div class="its">${its.map(q => q.open ? `<div class="it ${q.k}"><button class="ib" data-a="sess" data-d="${d}" data-k="${q.open}"><b>${esc(q.t)}</b>${q.s ? `<small class="num">${esc(q.s)}</small>` : ''}</button><button class="grip" data-a="mv" data-d="${d}" data-k="${q.open}" aria-label="Move ${esc(q.t)}. Drag it, or tap to pick a day">${icon('grip')}</button></div>` : `<div class="it ${q.k} ${q.done ? 'done' : ''}"><span><b>${esc(q.t)}</b>${q.s ? `<small class="num">${esc(q.s)}</small>` : ''}</span>${q.done ? icon('ok') : ''}</div>`).join('')}${ev(d).slice(0, 3).map(e => `<p class="mute dev">${evTime(e, d)}: ${esc(e.t)}</p>`).join('')}</div></li>`; }).join('')}</ul>
    ${wkAt >= 0 ? `<p class="mute" style="margin-top:10px">${S.fix?.[mon] ? 'You\'ve arranged this week yourself.' : 'Drag the dots to move a session.'}</p>` : ''}<div class="btns">${wkAt >= 0 ? `<button data-a="addSess" data-d="${mon}">Add session</button>` : ''}${S.fix?.[mon] ? `<button data-a="unfix" data-d="${mon}">Use suggested week</button>` : ''}<button data-a="days">${S.runDays ? `${S.runDays} runs, ` : ''}${x ? `${x.goal} gym ` : ''}a week</button>${wkAt ? '<button data-a="wk" data-v="0">Back to this week</button>' : ''}${S.plan?.[mon] ? `<button class="text" data-a="editWeek" data-id="${mon}">Change this week's distance</button>` : ''}</div></section>`;
  if (ks.length > 3) { const w = 320 / ks.length, top = Math.max(...ks.map(k => S.plan[k][0]));
    h += `<section class="card"><h3>The whole plan</h3><p class="mute">Each bar is a week. Tap one to see it.</p><svg class="chart" viewBox="0 0 320 96" role="img" aria-label="Weekly distance from ${fmt(S.plan[ks[0]][0])} km to a peak of ${fmt(top)} km">${ks.map((k, i) => { const H = S.plan[k][0] / top * 74, L = (S.plan[k][1] || 0) / top * 74; return `<g opacity="${k < now ? .4 : 1}"><rect x="${i * w + 1}" y="${78 - H}" width="${w - 2}" height="${H}" rx="2" fill="var(${k === mon ? '--line' : '--rule'})"/>${L ? `<rect x="${i * w + 1}" y="${78 - L}" width="${w - 2}" height="${L}" rx="2" fill="var(${k === mon ? '--line' : '--mute'})" opacity=".55"/>` : ''}</g><rect class="hit" x="${i * w}" y="0" width="${w}" height="80" data-a="wkTo" data-d="${k}"/>`; }).join('')}<text x="0" y="93">${nice(ks[0]).replace(/^\w+,? /, '')}</text><text x="320" y="93" text-anchor="end">Race week</text></svg><p class="mute">Darker part: the long run. Biggest week: ${fmt(top)} km.</p></section>`; }
  else if (raceGoal()) h += `<section class="card"><h3>No marathon plan yet</h3><p class="mute">Build one from your recent runs to ${esc(raceGoal().name)}. It gets a bit longer most weeks, with easier weeks and a taper before the race.</p><div class="btns"><button class="main" data-a="build">Build my plan</button></div></section>`;
  return h;
}
const raceGoal = () => S.goals.filter(g => g.date > add(today(), 56) && /marathon/i.test(g.name)).sort((a, b) => a.date < b.date ? -1 : 1)[0];
function sessSheet(r, k) {
  const d = $('#sheet'), isToday = r.d === today(); const at = whenIs(r.d) + (r.away ? '. Optional, you\'re away' : ''), n = fmt(r.km || 0); let h = '';
  if (k === 'run') {
    const first = s => s.match(/^.*?[.](?= |$)/)?.[0] || s;
    h += `<div class="fh run">${art('run')}<p>${at}</p><h2>${runName(r)}</h2><p class="huge num" style="font-size:calc(min(100vw,560px)*${[0, .35, .27, .25, .21][Math.min(4, n.length)]})">${n} km</p><p class="say num">${r.pace && !r.race ? `${Coach.clock(r.pace)} /km or slower,<br>about ${mm(r.km * r.pace)}` : 'At a pace where you can chat'}</p></div><ol class="stp">${Coach.steps(r).map(s => `<li><b>${s[0]}</b><span>${s[1]}</span></li>`).join('')}</ol>
      <p style="margin-top:14px">${r.race ? esc(r.text) : 'You should be able to talk in full sentences the whole way. If you can\'t, slow down. Slower is always fine.'}</p><p class="mute" style="margin-top:10px">Record it on your Garmin and it ticks itself off when it syncs.</p>`;
  } else h += `<div class="fh lift"><p>${at}</p><h2>${esc(r.gym)}</h2>${r.g.light ? '<p>Go a bit lighter than usual.</p>' : r.g.date && gap(r.g.date, today()) > 28 ? '<p>It\'s been a while, so start well below these weights.</p>' : ''}</div>${r.g.lifts?.length ? `<ul class="ms">${r.g.lifts.map(l => `<li class="row" style="padding:11px 0"><span>${esc(l.name)}</span><b class="num">${esc(l.best)}</b></li>`).join('')}</ul><p class="mute">Best sets from ${nice(r.g.date)}. Try for one more rep or a little more weight.</p>` : '<p class="mute">Pick a routine on the Gym tab, or start an empty workout.</p>'}`;
  d.innerHTML = h + `<div class="btns">${k === 'gym' && isToday ? `<button class="main" id="gogym">Start workout</button>` : ''}<button id="mvs">Move</button><button id="no">Close</button><button class="text" id="rms">Remove</button></div>`;
  d.showModal(); d.scrollTop = 0; $('#no').onclick = () => d.close(); $('#mvs').onclick = () => { d.close(); pickDay(r.d, k); }; $('#rms').onclick = () => { d.close(); delete ownWeek(monday(r.d))[r.d]?.[k]; commit(); toast('Removed. You can put the suggested week back on the Train tab.'); }; if ($('#gogym')) $('#gogym').onclick = () => { d.close(); acts[r.g.group ? 'startGroup' : 'startEmpty']({ dataset: { g: r.g.group || '' } }); };
}
/* ---- weekly review ---- */
const lastWeek = () => Coach.week({ ...inputs(), mon: add(monday(today()), -7), food: Object.fromEntries(Object.keys(S.food || {}).map(d => [d, eaten(d)])), weight: S.weight, stepGoal: stepGoal() });
let writing = false;
async function weekNote() { // the AI's few sentences, written once per week
  const w = lastWeek(); if (!G.url || writing || !w.any || S.weekNote?.mon === w.mon) return;
  writing = true;
  try { S.weekNote = { mon: w.mon, text: (await call('/coach', { facts: { week_review: { running_km: w.km, planned_km: w.goal, runs: w.runs, longest_run_km: w.longest, usual_running_km: w.usualKm, gym_sessions: w.gym, gym_goal: w.gymGoal, average_sleep_hours: w.sleep, usual_sleep_hours: w.usualSleep, nights_under_6_hours: w.short, average_steps: w.steps, usual_steps: w.usualSteps, average_kcal_eaten: w.kcal, average_kcal_burned: w.cal, weight_change_kg: w.kgChange, patterns_found: w.patterns, focus_for_this_week: w.tip.join(': ') }, next_week_plan: planned(runT(), monday(today()))?.[0] }, question: 'Sum up my last week in 2 or 3 short sentences, under 60 words: what went well, what slipped, and how the numbers connect. Agree with focus_for_this_week. Don\'t claim one thing caused another.' })).text }; save(); } catch { /* the review works without it */ }
  writing = false; if (tab === 'week') bg();
}
async function fill() { // once: fetch older nights so the review has more than two weeks to compare
  if (G.filled) return;
  try { for (const i of [1, 2, 3]) S.rec = { ...(await call('/recovery?date=' + add(today(), -14 * i))).days, ...S.rec }; G.filled = 1; saveG(); save(); bg(); } catch { /* next sync tries again */ }
}
/* ---- morning message ---- */
const snapshot = () => { const from = add(today(), -60), wk = monday(today()), x = inputs(); return { runGoal: x.runGoal, runDays: x.runDays, fix: Object.fromEntries(Object.entries(S.fix || {}).filter(([d]) => d >= wk).sort().slice(0, 12)), gymGoal: x.gymGoal, hidden: (S.hidden || []).slice(-200), events: (S.events || []).filter(x => x.ed >= today()).slice(0, 60).map(({ id, ...x }) => x), todos: openTodos().slice(0, 30).map(x => ({ t: x.t, d: x.d })), weeks: Object.fromEntries(Object.entries(S.plan || {}).filter(([d]) => d >= wk).sort().slice(0, 40)), runs: x.runs.filter(l => l.date >= from).sort((a, b) => a.date < b.date ? 1 : -1).slice(0, 80).map(l => ({ gid: l.gid, date: l.date, v: l.v, sec: l.sec })), gym: x.gym.slice(0, 40).map(g => ({ date: g.date, group: g.group, n: g.n })) }; };
const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const phoneSub = async () => (await navigator.serviceWorker.ready).pushManager.getSubscription();
let sentPlan = '';
async function keepMorning() { // keeps the plan behind the message up to date
  if (!G.morning || !G.url || !canPush()) return;
  try {
    const plan = snapshot(), tz = Intl.DateTimeFormat().resolvedOptions().timeZone, now = JSON.stringify([G.morning, tz, plan]); if (now === sentPlan) return;
    const sub = Notification.permission === 'granted' && await phoneSub(), o = sub ? await call('/morning', { sub: sub.toJSON(), time: G.morning, tz, plan }) : { on: false };
    if (o.on) sentPlan = now; else { delete G.morning; G.mstop = 1; saveG(); bg(); }
  } catch { /* offline: next time */ }
}
// This phone's address for notifications, asking permission the first time. Returns null after explaining why not.
async function getSub() {
  if (!canPush()) return void toast(/iPhone|iPad/.test(navigator.userAgent) ? 'Open Blue Line from your home screen first' : 'This browser doesn\'t support notifications');
  if (await Notification.requestPermission() !== 'granted') return void toast('Notifications are off. Allow them for Blue Line in your phone\'s settings.');
  const { key } = await call('/morning'), reg = await navigator.serviceWorker.ready, raw = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  let sub = await reg.pushManager.getSubscription(); const old = sub?.options?.applicationServerKey;
    if (sub && old && String(new Uint8Array(old)) !== String(raw)) { await sub.unsubscribe(); sub = null; }
  return sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
}
async function setMorning(time, test) {
  try {
    const sub = await getSub(); if (!sub) return; toast(test ? 'Sending' : 'Turning on');
    await call('/morning', { take: true, test, sub: sub.toJSON(), time, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, plan: snapshot() });
    G.morning = time; delete G.mstop; saveG(); bg(); toast(test ? 'Sent. It should arrive in a few seconds.' : `On. Next one at ${clock12(time)}.`);
  } catch (e) { toast(e instanceof TypeError ? 'Couldn\'t connect. Try again.' : e.message); }
}
const clock12 = t => new Date(2000, 0, 1, ...t.split(':').map(Number)).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
/* ---- rest timer on a locked phone ---- */
const restOn = () => G.url && canPush() && (G.restOn ?? (G.morning ? 1 : 0)) && Notification.permission === 'granted';
let told = null; // the rest the server knows about
async function restSend(o) { try { const sub = o.off ? null : await phoneSub(); if (!o.off && !sub) return; await fetch(G.url + '/rest', { method: 'POST', keepalive: true, headers: { Authorization: 'Bearer ' + G.code, 'Content-Type': 'application/json' }, body: JSON.stringify(o.off ? o : { ...o, sub: sub.toJSON() }) }); } catch { /* the in-app timer still works */ } }
function restWatch() { // called by the timer: keeps the server in step with the rest on screen
  const a = S.active, end = a?.mode === 'live' && a.restEnd || 0, left = (end - Date.now()) / 1000;
  if (!restOn()) return;
  if (end && left > 4 && told !== end) { told = end; restSend({ id: Date.now(), secs: Math.round(left * 10) / 10, body: nextSet() }); }
  else if (told && (!end || (!document.hidden && left <= 3))) { told = null; if (!end || left > 0) restSend({ off: 1, id: Date.now() }); } // skipped, or you're already looking at it
}
async function restCard(show) { // a quiet card on the lock screen while you rest
  try {
    const reg = await navigator.serviceWorker.ready, end = S.active?.restEnd;
    if (show) { if (restOn() && S.active?.mode === 'live' && end - Date.now() > 8000) await reg.showNotification(`Resting until ${new Date(end).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' })}`, { body: nextSet(), tag: 'resting', silent: true, icon: 'icon-192.png', data: { tab: 'gym' } }); }
    else for (const tag of ['rest', 'resting']) for (const n of await reg.getNotifications({ tag })) n.close();
  } catch { /* not supported */ }
}
async function restTurnOn() { try { const sub = await getSub(); if (!sub) return; G.restOn = 1; saveG(); bg(); toast('On. It buzzes when your rest ends, even if your phone is locked.'); } catch (e) { toast(e instanceof TypeError ? 'Couldn\'t connect. Try again.' : e.message); } }
const restSettings = () => !G.url ? '' : `<div class="card"><h3>Rest timer</h3><p class="mute">${restOn() ? 'On. When your rest ends you get a notification, even if your phone is locked or you\'re in another app.' : 'Get a notification when your rest ends, even if your phone is locked or you\'re in another app.'}</p><div class="btns">${restOn() ? '<button class="main" data-a="restTry">Try it</button><button class="text" data-a="restOff">Turn off</button>' : '<button class="main" data-a="restOn">Turn on</button>'}</div></div>`;
function morningCard() {
  if (!G.url) return '';
  return `<div class="card"><h3>Morning message</h3><p class="mute">${G.morning ? `On, every day at ${clock12(G.morning)}. If your sleep hasn't synced yet, it waits up to an hour. Your week ahead comes on Sundays at 6 pm.` : 'One notification a day with how you slept and what to do today, plus your week ahead on Sundays at 6 pm.'}</p>${G.mstop && !G.morning ? '<p style="margin-top:8px;font-weight:600">This stopped. Turn it on again to keep getting it.</p>' : ''}
    <p class="mute" style="margin-top:8px">To write it, a copy of your running plan, recent run distances, gym days, to-dos and the plans you've added is kept in your own Cloudflare account.</p><div class="btns">${G.morning ? '<button class="main" data-a="mTest">Send one now</button><button data-a="mSet">Change time</button><button class="text" data-a="mOff">Turn off</button>' : '<button class="main" data-a="mSet">Turn on</button>'}</div></div>`;
}
function facts(full) { // full: everything the PT review needs
  const pr = ptFacts(), bl = baseline();
  const t = today(), mon = monday(t), { ready, s, gym } = todayCall(), x = S.targets.find(y => y.id === 'run') || { id: 'run', goal: 0 }, pl = m => { const p = planned(x, m); return p ? { km: p[0], long_run_km: p[1] || 'none' } : { km: x.goal }; };
  const race = S.goals.filter(g => g.date >= t).sort((a, b) => a.date < b.date ? -1 : 1)[0], rw = runWeeks();
  return { today: nice(t), call: { recovery: ready.level, because: ready.why, do_today: s.title, detail: s.text, max_km_today: s.km, gym_today: gym ? gym.title + (gym.light ? ', lighter than usual' : '') + (gym.date && gap(gym.date, t) > 28 ? ', first in over 4 weeks so start light' : '') : gymToday() ? 'already done' : 'no gym session' },
    food_today: { kcal_eaten_so_far: eaten(t) || 'nothing logged', protein_g: protein(t) || undefined, daily_target: S.kcal || undefined, kcal_burned_so_far: S.rec?.[t]?.cal || undefined, usual_kcal_burned: burned() || undefined }, weight_7_day_average_kg: weightAvg(t) || undefined, maintenance_kcal_from_own_data: bl.ready ? { kcal: bl.kcal, plus_or_minus: bl.give, weight_change_kg_a_week: bl.perWeek } : 'not enough data yet', steps: stepWeek().avg ? { so_far_today: stepWeek().now, daily_average: stepWeek().avg, target: stepGoal() } : undefined,
    last_7_nights: [...Array(7)].map((_, i) => add(t, -i)).filter(d => S.rec?.[d]).map(d => ({ date: d, sleep_score: S.rec[d].sleep, hours_slept: S.rec[d].hours, hrv: S.rec[d].hrv, resting_hr: S.rec[d].rhr })),
    this_week: { run_so_far_km: +fmt(weekTotal('run', mon)), plan: pl(mon), gym_sessions: weekTotal('gym', mon) }, next_week_plan: pl(add(mon, 7)), gym_goal_sessions_a_week: S.targets.find(x => x.id === 'gym')?.goal,
    gym_review: { sessions_last_4_weeks: pr.sessions, longest_recent_break_days: pr.longest_break_days, sets_a_week_by_muscle: pr.sets, lift_trends_last_5_weeks_vs_before: pr.trends.slice(0, full ? 8 : 4).map(t => `${t.name}: ${t.now} ${t.unit} now, ${t.before} before`), main_focus: pr.focus.map(f => f.join(': ')) }, routines: full ? (S.routines || []).slice(0, 6).map(r => r.name + ': ' + r.ex.map(x => `${x.n} x${x.sets.length}`).join(', ')) : undefined,
    last_gym_sessions: byNewest().slice(0, full ? 5 : 3).map(w => ({ date: w.date, name: titleOf(w), sets: fullOf(w).slice(0, 7).map(([n, s]) => n + ': ' + working(s).slice(0, 5).map(x => setText(n, x)).join('; ')) })), weeks_running_in_a_row: rw[0], best_streak_weeks: rw[1],
    recent_runs: S.logs.filter(l => l.t === 'run').sort((a, b) => a.date < b.date ? 1 : -1).slice(0, 8).map(l => ({ date: l.date, km: +fmt(l.v), pace: pace(l).slice(2) || undefined, avg_hr: l.hr || undefined })), calendar_next_7_days: allEvents().length ? [...Array(7)].flatMap((_, i) => { const d = add(t, i); return Coach.onDay(allEvents(), d).slice(0, 5).map(x => `${nice(d)}, ${evTime(x, d)}: ${x.t}`); }).slice(0, 20) : undefined, goal: race && { name: race.name, days_away: gap(t, race.date) } };
}
async function note() { // one AI update per day, refreshed when a new run or last night's sleep arrives
  const last = S.logs.filter(l => l.t === 'run').sort((a, b) => a.date < b.date ? 1 : -1)[0], key = [today(), last?.gid || last?.id, S.rec?.[today()]?.sleep].join('|');
  if (S.note?.key === key) return;
  try { S.note = { key, date: today(), text: (await call('/coach', { facts: facts() })).text }; delete G.ai; save(); } catch (e) { G.ai = e.message; }
}
/* ---- food and weight ---- */
const meals = d => S.food?.[d] || [];
const eaten = d => meals(d).reduce((a, m) => a + m.k, 0);
const protein = d => meals(d).reduce((a, m) => a + (m.p || 0), 0);
const big = n => Math.round(n).toLocaleString();
function burned() { const v = Object.keys(S.rec || {}).filter(d => d < today() && d >= add(today(), -14)).map(d => S.rec[d].cal).filter(c => c > 1200 && c < 8000); return v.length >= 3 ? Math.round(v.reduce((a, b) => a + b) / v.length / 50) * 50 : 0; }
function weightAvg(d) { const v = [...Array(7)].map((_, i) => S.weight?.[add(d, -i)]).filter(Boolean); return v.length ? Math.round(v.reduce((a, b) => a + b) / v.length * 10) / 10 : 0; }
/* ---- steps, from Garmin ---- */
const stepGoal = () => S.stepGoal || 8000;
function stepWeek() { // last 7 full days, so a half-finished today doesn't drag the average down
  const days = [...Array(7)].map((_, i) => add(today(), i - 7)), v = days.map(d => S.rec?.[d]?.steps || 0), got = v.filter(Boolean);
  return { days, v, avg: got.length ? Math.round(got.reduce((a, b) => a + b) / got.length / 100) * 100 : 0, now: S.rec?.[today()]?.steps || 0 };
}
function stepsCard() {
  const w = stepWeek(); if (!w.avg && !w.now) return '';
  const days = [...w.days.slice(1), today()], ok = w.avg >= stepGoal();
  return `<div class="card"><div class="row"><div><h3>Steps</h3><p class="mute num">${big(w.now)} so far today${w.avg ? `. Averaging ${big(w.avg)} a day${ok ? ', on target' : ''}` : ''}</p></div><button data-a="steps">Edit</button></div>${bars(days, days.map(d => S.rec?.[d]?.steps || 0), stepGoal(), 'Steps', days.map(nice), 'steps')}</div>`;
}
const baseline = () => Coach.baseline(Object.entries(S.weight || {}).map(([d, k]) => [gap(d, today()), k]), Object.keys(S.food || {}).map(d => [gap(d, today()), eaten(d)]));
function baselineCard() {
  const b = baseline(), g = burned(), n = b.need, bit = (v, t) => Math.min(v, t) + ' of ' + t;
  if (!b.ready) return `<h2>Your baseline</h2><section class="card"><p>${b.odd ? 'Your food and weight don\'t add up yet, which usually means some meals are missing. Log full days and it will sort itself out.' : 'This is how much you can eat to stay the same weight. It works it out from your own food and weight, so it needs about two weeks of both.'}</p>
    ${b.odd ? '' : `<p class="mute num" style="margin-top:12px">Full days of food: ${bit(b.meals, n.meals)}<br>Weigh-ins: ${bit(b.weights, n.weights)}<br>Days between first and last weigh-in: ${bit(b.span, n.span)}</p>`}${g ? `<p class="mute num" style="margin-top:12px">Until then, your Garmin's guess is about ${big(g)} a day.</p>` : ''}</section>`;
  const way = Math.abs(b.perWeek) < 0.1 ? 'your weight held steady' : `your weight went ${b.perWeek > 0 ? 'up' : 'down'} ${fmt(Math.abs(b.perWeek))} kg a week`;
  return `<h2>Your baseline</h2><section class="card"><p class="num" style="font:700 2rem/1.1 var(--head)">${big(b.kcal)} kcal</p><p class="mute num">a day to stay the same weight, give or take ${big(b.give)}</p>
    <p class="num" style="margin-top:12px">You logged about ${big(b.eaten)} a day over the last 4 weeks and ${way}.${g ? ` Your Garmin says you burn ${big(g)}.` : ''}</p>${b.kcal >= 1800 && S.kcal !== b.kcal ? `<div class="btns"><button data-a="useBase" data-v="${b.kcal}">Use as my daily target</button></div>` : ''}</section>`;
}
let looking = false;
function mealForm(m, info) { // m: a saved meal to edit, or a new estimate
  const d = m.date || today();
  form(m.id ? 'Edit meal' : 'Add meal', [{ n: 'n', label: 'Meal', v: m.n }, { n: 'k', label: 'Calories' + (info ? ` (${info})` : ''), type: 'number', step: 1, min: 1, max: 6000, v: m.k }, { n: 'p', label: 'Protein, g (optional)', type: 'number', opt: 1, min: 0, max: 400, v: m.p || '' }, { n: 'date', label: 'Date', type: 'date', v: d, max: today() }], o => {
    if (m.id) S.food[d] = meals(d).filter(x => x.id !== m.id);
    S.food ??= {}; (S.food[o.date] ??= []).push({ id: m.id || uid(), n: o.n, k: Math.round(+o.k), p: Math.round(+o.p) || 0 }); commit(); toast(m.id ? 'Saved' : 'Added');
  }, m.id && (() => { S.food[d] = meals(d).filter(x => x.id !== m.id); commit(); }));
}
async function estimate(text, image) {
  if (looking) return;
  if (!G.url) { mealForm({ n: text }); return; }
  looking = true; render();
  try {
    const o = await call('/food', { text, image });
    looking = false; render();
    if (!o.food) { toast('That doesn\'t look like food. Try another photo or describe it.'); return; }
    mealForm({ n: o.name, k: o.kcal, p: o.protein }, `a rough guess, likely ${big(o.low)} to ${big(o.high)}`);
  } catch (e) { looking = false; render(); toast(e instanceof TypeError ? 'Couldn\'t reach the coach. Add it by hand.' : e.message); mealForm({ n: text }); }
}
async function shrink(file, big) { // a small JPEG is plenty for an estimate, and drops location data
  const url = URL.createObjectURL(file);
  try {
    const im = new Image(); im.src = url; await im.decode();
    const k = Math.min(1, (big ? 1400 : 896) / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    if (big) return (await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85))).arrayBuffer();
    return c.toDataURL('image/jpeg', 0.75);
  } finally { URL.revokeObjectURL(url); }
}
async function ask(q) {
  if (!q || thinking) return; thinking = true; const history = chat.flatMap(c => c.a ? [{ role: 'user', content: c.q }, { role: 'assistant', content: c.a }] : []); const c = { q }; chat.push(c); render();
  try { c.a = (await call('/coach', { facts: facts(), question: q, history })).text; } catch (e) { c.err = e instanceof TypeError ? 'Couldn\'t reach the coach. Check your connection.' : e.message; }
  thinking = false; render();
}
const pace = l => { if (!l.sec || !l.v) return ''; const p = Math.round(l.sec / l.v); return `, ${Math.floor(p / 60)}:${String(p % 60).padStart(2, '0')} /km`; };

/* ---- views ---- */
const ICON = { train: '<path d="M3 10v4M6.5 7v10M17.5 7v10M21 10v4M6.5 12h11"/>', me: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20c1-4.5 14-4.5 15 0"/>', today: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', food: '<path d="M4 11h16a8 8 0 0 1-16 0zM9 21h6M9 7V4M14 7V4"/>', coach: '<path d="M4 5h16v11h-9l-4.5 4v-4H4z"/>', plan: '<path d="M6 21V4h12l-3 4.5 3 4.5H6"/>', gym: '<path d="M3 10v4M6.5 7v10M17.5 7v10M21 10v4M6.5 12h11"/>',
  gear: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/>', plus: '<path d="M12 5v14M5 12h14"/>', go: '<path d="M5 12h14M13 6l6 6-6 6"/>', grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/>', back: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>', ok: '<path d="M5 13l5 5 9-11"/>', camera: '<path d="M4 8h3.5L9 5.5h6L16.5 8H20v11H4z"/><circle cx="12" cy="13" r="3.4"/>', up: '<path d="M12 19V5M6 11l6-6 6 6"/>', warn: '<path d="M12 4l9 16H3zM12 10v4M12 17v.1"/>' };
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
const ART = {
  run: '<circle cx="292" cy="58" r="46" fill="#ffc93c"/><path d="M0 210V108C66 70 124 124 190 94 250 66 300 46 362 74V210z" fill="#3e5bf2"/><path d="M0 210V162C80 126 150 176 220 148 280 124 320 124 362 136V210z" fill="#1b2fb0"/>'
};
const art = k => `<svg class="art" viewBox="0 0 362 210" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${ART[k]}</svg>`;
const cap = t => t[0].toUpperCase() + t.slice(1);
const views = {
  gym: () => gymView(),
  today() {
    const t = today(), call = todayCall(), { ready, s, gym } = call, r = Coach.project(inputs(), t)[0], rec = S.rec?.[t] || {}, low = ready.level === 'tired' || ready.level === 'ok'; pick0 = { ...pick0, [t]: r };
    const hm = h => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; }, slept = rec.hours ? `You slept ${hm(rec.hours)}` : rec.sleep ? `Sleep score ${rec.sleep}` : '';
    const tr = trainRows(r, call), now = nowHM(), ev = Coach.onDay(allEvents(), t).filter(x => x.all || x.ed > t || x.e > now || x.s >= now), tip = s.km || gym ? Coach.fit(allEvents(), t, now, s.km, !!gym) : '';
    const due = dueTodos(), later = openTodos().filter(x => x.d > t), did = (S.todos || []).filter(x => x.done === t), show = allTodos ? [...due, ...later] : due.slice(0, 5), hid = due.length + later.length - show.length, hs = [...S.habits].sort((a, b) => b.freq - a.freq);
    const n = tr.n + due.length + did.length + daily().length, done = tr.done + did.length + daily().filter(h => h.days[t]).length;
    const todo = x => li(x.t, x.d && x.d !== t ? (x.d < t ? 'From ' + nice(x.d) : nice(x.d)) : '', { act: `data-a="editTodo" data-id="${x.id}"`, tick: ['todo', `data-id="${x.id}"`, x.done] });
    let h = `<header class="dayh"><h1>${D(t).toLocaleDateString(undefined, { weekday: 'long' })}</h1>${low && ready.why.length ? `<p class="warn">${icon('warn')}${esc(slept || cap(ready.why[0]))}. ${ready.level === 'tired' ? 'Take it easy today' : 'Go a bit easier'}</p>` : ''}<p class="mute num">${D(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}${!low && slept ? `. ${slept}${ready.level === 'good' ? ', so you\'re good to go' : ''}` : ''}${n ? `. ${done === n ? 'All done' : `${done} of ${n} done`}` : ''}</p></header>`;
    h += `<ul class="list">${tr.html}${ev.slice(0, 5).map((x, i) => li(x.t, tip.startsWith(`You've got ${x.t} at `) ? cap(tip.replace(/^.*?, so /, '').replace(/^it's/, 'It\'s')) : '', { side: evTime(x, t), act: x.id ? `data-a="editEv" data-id="${x.id}"` : '' })).join('')}${show.map(todo).join('')}${hs.map(x => { const [k, u] = streak(x); return li(x.name, x.freq < 7 ? `${habitWeek(x, monday(t))} of ${x.freq} this week` : k > 1 ? `${k} ${u}s in a row` : '', { act: `data-a="editHabit" data-id="${x.id}"`, tick: ['habit', `data-id="${x.id}" data-d="${t}"`, !!x.days[t]] }); }).join('')}${did.slice(-4).map(todo).join('')}</ul>`;
    if (hid > 0 || allTodos) h += `<button class="text" data-a="moreTodos">${allTodos ? 'Show less' : `${hid} more to-${hid === 1 ? 'do' : 'dos'}`}</button>`;
    const tm = Coach.project(inputs(), add(t, 1))[1], k = eaten(t), lw = add(monday(t), -7);
    h += `<nav class="lnks" aria-label="More">${link('food', 'Food', k ? `${big(k)} kcal` : 'Nothing yet')}${link('plan', 'Tomorrow', [tm.gym, tm.km ? `${fmt(tm.km)} km` : ''].filter(Boolean).join(', ') || 'Rest')}${link('drinks', 'Drinks', `${nightsN(drNights(t.slice(0, 4)))} this year`)}${D(t).getDay() === 0 ? link('ahead', 'Your week ahead') : ''}${S.weekSeen !== lw && lastWeek().any ? link('week', 'Last week\'s review') : ''}</nav>`;
    return h + quickForm();
  },
  me() {
    const t = today(), r = S.rec?.[t] || {}, w = Object.keys(S.weight || {}).sort(), st = stepWeek(), g = S.goals.filter(x => x.date >= t).sort((a, b) => a.date < b.date ? -1 : 1)[0], n = allStreak(), { ready } = todayCall();
    return `<h1>Me</h1><nav class="lnks" aria-label="Me">${link('coach', 'Coach', r.hours ? `${fmt(r.hours)} h sleep` : '', { good: 'You look recovered', ok: 'You look a little tired', tired: 'You look tired', unknown: 'Sleep, recovery and questions' }[ready.level])}${lastWeek().any ? link('week', 'Last week\'s review') : ''}${link('goals', 'Goals', g ? `${gap(t, g.date)} days` : '', g?.name)}${link('events', 'Coming up', (x => x ? nice(x.d < t ? t : x.d) : '')(soon()[0]), soon()[0]?.t || 'Plans and trips')}${link('habits', 'Habits', n > 1 ? `${n}-day streak` : '')}${link('body', 'Weight', w.length ? `${fmt(weightAvg(w[w.length - 1]))} kg` : 'Not logged')}${st.avg || st.now ? link('steps', 'Steps', st.avg ? `${big(st.avg)} a day` : big(st.now)) : ''}${link('drinks', 'Drinks', `${nightsN(drNights(t.slice(0, 4)))} this year`)}${link('photos', 'Body photos', '', 'Only on this phone')}${link('data', 'Settings', '', G.url ? (G.bk ? `Backed up ${ago(G.bk)}` : 'Not backed up yet') : 'Connect Garmin')}</nav>`;
  },
  events() {
    const t = today(), ev = soon(); let m = '';
    return back('Coming up') + (ev.length ? `<ul class="list">${ev.slice(0, 120).map(x => { const d = x.d < t ? t : x.d, mo = D(d).toLocaleDateString(undefined, { month: 'long', year: d.slice(0, 4) === t.slice(0, 4) ? undefined : 'numeric' }), head = mo === m ? '' : `<li class="mo"><h2>${m = mo}</h2></li>`; return head + li(x.t, `${nice(x.d)}${x.ed > x.d && x.all ? ` to ${nice(x.ed)}` : ''}${x.s ? `, ${Coach.hour(x.s)}` : ''}`, { side: gap(t, d) === 0 ? 'Today' : gap(t, d) === 1 ? 'Tomorrow' : `${gap(t, d)} days`, act: x.id ? `data-a="editEv" data-id="${x.id}"` : '' }); }).join('')}</ul>` : '<div class="card"><p>Nothing coming up. Add a plan from Today, like "dinner Thursday 7".</p></div>') + (G.cal?.on ? '' : `<nav class="lnks">${link('data', 'Connect your calendar', '', 'To see those events here too')}</nav>`);
  },
  drinks: () => drinksView(),
  photos: () => back('Body photos') + shotsCard(),
  steps: () => back('Steps') + (stepsCard() || '<div class="card"><p>No steps from Garmin yet.</p></div>'),
  food() {
    const t = today(), k = eaten(t), p = protein(t), b = burned(), days = [...Array(7)].map((_, i) => add(t, i - 6)), list = meals(t), w = Object.keys(S.weight || {}).sort();
    const count = {}; for (const d of Object.keys(S.food || {})) if (d >= add(t, -45)) for (const m of S.food[d]) { const c = count[m.n] ??= { c: 0, m }; c.c++; c.m = m; }
    const again = Object.values(count).filter(x => !list.some(m => m.n === x.m.n)).sort((a, c) => c.c - a.c).slice(0, 4);
    const out = S.rec?.[t]?.cal || 0, most = Math.max(k, out, b, 1), two = days.map(d => S.rec?.[d]?.cal || (d === t ? 0 : b)), full = days.slice(0, 6).filter(d => eaten(d) >= 1000 && S.rec?.[d]?.cal > 1200), avg = f => Math.round(full.reduce((a, d) => a + f(d), 0) / full.length / 50) * 50;
    let h = `<h1>Food</h1><section class="kcal">${out ? `<div class="vs num"><div><p>Eaten</p><p class="huge">${big(k)}</p><div class="bar"><i style="width:${k / most * 100}%"></i></div></div><div><p>Burned so far</p><p class="huge">${big(out)}</p><div class="bar"><i style="width:${out / most * 100}%"></i></div></div></div>
      <p class="num" style="margin-top:14px;font-weight:600">${Math.abs(k - out) < 50 ? 'About even so far' : k > out ? `${big(k - out)} more eaten than burned so far` : `${big(out - k)} more burned than eaten so far`}</p>
      <p class="num">${b ? `You usually burn about ${big(b)} by the end of the day. ` : ''}${p ? `${p} g protein. ` : ''}${S.kcal ? `Target ${big(S.kcal)}.` : ''}</p><p style="font-size:.9rem;margin-top:6px">Garmin, ${nice(iso(new Date(G.last || Date.now())))} ${new Date(G.last || Date.now()).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</p>`
      : `<p class="huge num">${big(k)}</p><p class="num">kcal today${S.kcal ? ` of ${big(S.kcal)}` : ''}${p ? `, ${p} g protein` : ''}</p>${S.kcal ? `<div class="bar"><i style="width:${Math.min(100, k / S.kcal * 100)}%"></i></div>` : ''}
      ${b ? `<p class="num" style="margin-top:12px">You burn about ${big(b)} a day, going by your Garmin.</p>` : ''}`}<button class="text" style="color:inherit;text-decoration:underline;margin-bottom:-10px" data-a="kcal">${S.kcal ? 'Change target' : 'Set a daily target'}</button></section>`;
    h += `<section class="card">${looking ? '<p role="status" style="padding:12px 0">Working out the calories</p>' : `<form class="add" id="eatf"><input id="ate" maxlength="300" placeholder="What did you eat?" aria-label="What did you eat?" autocomplete="off" enterkeyhint="send"><button type="button" data-a="photo" aria-label="Add a photo">${icon('camera')}</button><button class="main" aria-label="Estimate calories">${icon('up')}</button></form>`}
      ${again.length ? `<div class="chips">${again.map(x => `<button data-a="again" data-n="${esc(x.m.n)}">${esc(x.m.n)}</button>`).join('')}</div>` : ''}<button class="text" data-a="byHand">Type the calories yourself</button></section>`;
    if (list.length) h += `<section class="card">${list.map(m => `<div class="row item"><div><h3>${esc(m.n)}</h3><p class="mute num">${big(m.k)} kcal${m.p ? `, ${m.p} g protein` : ''}</p></div><button class="text" data-a="meal" data-id="${m.id}" aria-label="Edit ${esc(m.n)}">Edit</button></div>`).join('')}</section>`;
    if (days.some(eaten)) h += `<section class="card"><h3>Last 7 days</h3><p class="mute num">${full.length ? `On full days you ate about ${big(avg(eaten))} and burned ${big(avg(d => S.rec[d].cal))}. ` : ''}Bars are what you ate.${two.some(Boolean) ? ' The dashed line is what Garmin says you burned.' : S.kcal ? ' The dashed line is your target.' : ''}</p>${bars(days, days.map(eaten), two.some(Boolean) ? two : S.kcal || null, 'Calories', days.map(nice), 'kcal', 'eaten')}</section>`;
    return h;
  },
  body() {
    const w = Object.keys(S.weight || {}).sort(), pts = w.map(d => [d, S.weight[d]]).slice(-180);
    return `${back('Weight')}<section class="card"><div class="row"><div><p class="num" style="font:700 2rem/1.1 var(--head)">${w.length ? fmt(weightAvg(w[w.length - 1])) + ' kg' : 'Not logged yet'}</p><p class="mute">${w.length ? `7-day average. Last logged ${nice(w[w.length - 1])}.` : 'The average matters more than any one day.'}</p></div><button data-a="weigh">Log</button></div>${pts.length > 1 ? line(pts, 'kg') : ''}</section>` + baselineCard();
  },
  coach() {
    if (!G.url) return `${back('Coach')}<div class="card"><p>Connect Garmin first. The coach uses your runs and sleep.</p><div class="btns"><button class="main" data-a="tab" data-id="data">Open settings</button></div></div>`;
    const { ready } = todayCall(), r = S.rec?.[today()] || {}, st = [['Sleep', r.sleep], ['Hours', r.hours], ['HRV', r.hrv], ['Resting HR', r.rhr]].filter(x => x[1]);
    return `${back('Coach')}<section class="card"><h3>${{ good: 'You look recovered', ok: 'You look a little tired', tired: 'You look tired', unknown: 'No sleep data for last night yet' }[ready.level]}</h3>
      ${st.length ? `<dl class="stats num">${st.map(x => `<div><dt>${x[0]}</dt><dd>${x[1]}</dd></div>`).join('')}</dl>` : ''}${S.note?.date === today() ? `<p style="margin-top:16px;white-space:pre-wrap;overflow-wrap:anywhere">${esc(S.note.text)}</p>` : G.ai ? `<p class="mute" style="margin-top:12px">${esc(G.ai)}</p>` : ''}</section>
      <div aria-live="polite">${chat.map(c => `<p class="msg you">${esc(c.q)}</p><p class="msg it">${c.a ? esc(c.a) : c.err ? `<span style="color:var(--bad)">${esc(c.err)}</span>` : 'Thinking'}</p>`).join('')}</div>
      ${chat.length ? '' : `<div class="chips" style="margin:0 0 14px">${['What should I focus on at the gym?', 'Am I running enough?', 'What should I eat tonight?'].map(q => `<button data-a="askq" data-q="${q}">${q}</button>`).join('')}</div>`}
      <form class="add" id="askf"><input id="ask" maxlength="500" placeholder="Ask your coach" aria-label="Ask your coach" autocomplete="off" enterkeyhint="send"><button class="main" aria-label="Send" ${thinking ? 'disabled' : ''}>${icon('up')}</button></form>`;
  },
  ahead() {
    const w = Coach.ahead(inputs()), sun = D(today()).getDay() === 0, n = x => `${x} gym ${x === 1 ? 'session' : 'sessions'}`;
    let h = `${back(sun ? 'Week ahead' : 'Next 7 days', 'today')}<section class="kcal"><h2 class="tipt" style="margin-top:0">${w.off >= 4 ? `You're away ${w.off === 7 ? 'all week' : `${w.off} days`}` : w.km ? `${fmt(w.km)} km of running` : w.gym ? cap(n(w.gym)) : 'No training planned'}</h2><p class="num">${w.off >= 4 ? 'Training is optional. Do what suits the trip.' : [w.long ? `Long run on ${w.long.day}, ${fmt(w.long.km)} km.` : '', w.km && w.gym ? `${cap(n(w.gym))}.` : ''].filter(Boolean).join(' ')}</p></section><section class="card">`;
    h += w.days.map(r => `<div class="evday"><h3>${nice(r.d)}</h3><p class="num">${[r.gym, r.km ? `${r.long ? 'Long run' : 'Easy run'}, ${fmt(r.km)} km` : ''].filter(Boolean).map(esc).join('. ') || 'Rest'}${r.away && (r.km || r.gym) ? '. Optional, you\'re away' : ''}</p>${r.events.length ? `<ul class="ev">${r.events.slice(0, 5).map(x => evRow(x, r.d)).join('')}</ul>` : ''}${r.events.length > 5 ? `<p class="mute">${r.events.length - 5} more</p>` : ''}</div>`).join('');
    return h + `</section><p class="mute" style="margin:0 8px 14px">This is a guide. It changes each day with your sleep and what you've actually done.</p>${G.cal?.on ? '' : '<button class="text" data-a="tab" data-id="data">Connect your calendar to see events here</button>'}${lastWeek().any ? `<nav class="lnks">${link('week', 'Last week\'s review')}</nav>` : ''}`;
  },
  week() {
    const w = lastWeek(), end = add(w.mon, 6), than = (v, u, unit, tol) => v == null || u == null ? '' : Math.abs(v - u) <= tol ? 'About your usual' : `Usually ${u > 99 ? big(u) : fmt(u)}${unit}`;
    const row = (name, value, sub) => `<div class="row item"><div><h3>${name}</h3>${sub ? `<p class="mute num">${sub}</p>` : ''}</div><p class="num wk">${value}</p></div>`, list = a => a.filter(Boolean).join('. ');
    let h = `${back('Last week')}<p class="mute" style="margin:-12px 6px 14px">${nice(w.mon)} to ${nice(end)}</p>`;
    if (!w.any) return h + '<div class="card"><p>Nothing was logged last week, so there\'s nothing to review yet.</p></div>';
    h += `<section class="kcal"><p style="font-weight:600">This week's focus</p><h2 class="tipt">${esc(w.tip[0])}</h2><p>${esc(w.tip[1])}</p></section><section class="card">`
      + row('Running', `${fmt(w.km)} km`, list([w.goal ? `Plan was ${fmt(w.goal)} km` : '', w.runs ? `${w.runs} ${w.runs === 1 ? 'run' : 'runs'}, longest ${fmt(w.longest)} km` : '']))
      + (w.gymGoal != null || w.gym ? row('Gym', `${w.gym}`, w.gymGoal ? `Goal was ${w.gymGoal} ${w.gymGoal === 1 ? 'session' : 'sessions'}` : '') : '')
      + row('Sleep', w.sleep ? `${fmt(w.sleep)} h` : '–', w.sleep ? list(['Average a night', than(w.sleep, w.usualSleep, ' h', 0.2), w.short ? `${w.short} ${w.short === 1 ? 'night' : 'nights'} under 6 h` : '']) : 'Not enough nights from Garmin')
      + (w.steps ? row('Steps', big(w.steps), list(['Average a day', than(w.steps, w.usualSteps, '', 500)])) : '')
      + row('Food', w.kcal ? big(w.kcal) : '–', w.kcal ? list([`Average kcal eaten, from ${w.foodDays} full days`, w.cal ? `Burned about ${big(w.cal)}` : '']) : `${w.foodDays} full ${w.foodDays === 1 ? 'day' : 'days'} logged. It needs 3`)
      + (w.kgChange != null ? row('Weight', `${w.kgChange > 0 ? '+' : w.kgChange < 0 ? '−' : ''}${fmt(Math.abs(w.kgChange))} kg`, 'Against the week before. Mostly water from week to week') : '') + '</section>';
    h += `<h2>How it connects</h2><section class="card">${w.patterns.length ? w.patterns.map(p => `<p class="num" style="padding:6px 0">${esc(p)}</p>`).join('') + '<p class="mute" style="margin-top:8px">These are links in your data, not proof of cause.</p>' : `<p>${w.nightsTotal < 14 ? `No patterns yet. It has ${w.nightsTotal} ${w.nightsTotal === 1 ? 'night' : 'nights'} of sleep to go on and needs a few weeks.` : 'Nothing stands out yet between your sleep and your runs, food or steps. It will show here when something clearly does.'}</p>`}</section>`;
    return h + (S.weekNote?.mon === w.mon ? `<h2>Your coach</h2><section class="card"><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(S.weekNote.text)}</p></section>` : writing ? '<p class="mute" role="status" style="margin:0 6px">Your coach is writing a summary</p>' : '');
  },
  plan: () => trainTop('plan') + planTop(),
  goals() {
    const t = today(), mon = monday(t), ch = challenge(), next = S.goals.filter(g => g.date >= t).sort((a, b) => a.date < b.date ? -1 : 1)[0];
    let h = back('Goals');
    if (next) { const left = gap(t, next.date); h += `<section class="card race"><p class="num"><span class="big">${left}</span> ${left === 1 ? 'day' : 'days'} to ${esc(next.name)}</p>${track(next)}</section>`; }
    h += `<h2>This week</h2>` + S.targets.map(x => {
      const v = weekTotal(x.id, mon), goal = goalFor(x, mon), ok = v >= goal, pl = planned(x, mon), rw = x.id === 'run' ? runWeeks() : [0];
      return `<div class="card"><div class="row"><div><h3>${esc(x.name)}</h3><p class="mute num">${fmt(v)} of ${fmt(goal)} ${esc(x.unit)}${ok ? ', done' : ''}${pl?.[1] ? `. Long run ${fmt(pl[1])} km${longIn(mon) >= pl[1] ? ', done' : ''}` : ''}</p>${rw[0] > 1 ? `<p class="mute num">${rw[0]} weeks in a row, best ${rw[1]}</p>` : ''}</div><button data-a="log" data-id="${x.id}" aria-label="Log ${esc(x.name)}">Log</button></div><div class="bar ${ok ? 'ok' : ''}"><i style="width:${Math.min(100, v / goal * 100)}%"></i></div></div>`;
    }).join('');
    h += `<h2>This week's challenge</h2><div class="card">`;
    if (ch.c.done) h += `<h3>${esc(ch.text[ch.c.done === 'full' ? 1 : 0])}</h3><p class="mute">Done. New one on Monday.</p><div class="btns"><button data-a="chal" data-v="">Undo</button></div>`;
    else if (ch.c.skip) h += `<h3>Skipped this week</h3><p class="mute">That's fine. New one on Monday.</p><div class="btns"><button data-a="chal" data-v="">Bring it back</button></div>`;
    else h += `<h3>${esc(ch.text[0])}</h3><p class="mute">Feeling bold? ${esc(ch.text[1])}.</p><div class="btns"><button class="main" data-a="chal" data-v="small">Did it</button><button data-a="chal" data-v="full">Did the bold one</button><button class="text" data-a="chal" data-v="swap">Swap</button><button class="text" data-a="chal" data-v="skip">Skip</button></div>`;
    h += `</div><h2>Goals</h2>` + S.goals.map(g => `<section class="card"><div class="row"><div><h3>${esc(g.name)}</h3><p class="mute num">${nice(g.date)}, ${g.ms.filter(m => m.done).length} of ${g.ms.length} milestones</p></div><button data-a="editGoal" data-id="${g.id}">Edit</button></div>
      <ul class="ms">${[...g.ms].sort((a, b) => a.date < b.date ? -1 : 1).map(m => `<li class="row"><label><input type="checkbox" data-a="ms" data-g="${g.id}" data-id="${m.id}" ${m.done ? 'checked' : ''}><span><span class="${m.done ? 'ok' : ''}">${esc(m.name)}</span><br><span class="mute">${m.done ? 'Done ' + nice(m.done) : (m.date < today() ? 'Was due ' : 'By ') + nice(m.date)}</span></span></label><button class="text" data-a="editMs" data-g="${g.id}" data-id="${m.id}" aria-label="Edit ${esc(m.name)}">Edit</button></li>`).join('')}</ul>
      <button class="text" data-a="editMs" data-g="${g.id}">Add milestone</button></section>`).join('') + `<button data-a="editGoal">Add long-term goal</button>`;
    h += `<h2>Weekly targets</h2>` + S.targets.map(x => `<div class="card row"><div><h3>${esc(x.name)}</h3><p class="mute num">${x.id === 'run' && S.plan ? 'Set by your plan, then ' : ''}${fmt(x.goal)} ${esc(x.unit)} a week</p></div><button data-a="editTarget" data-id="${x.id}">Edit</button></div>`).join('') + `<button data-a="editTarget">Add weekly target</button>`;
    return h;
  },
  habits() {
    const t = today(), mon = monday(t);
    return back('Habits') + `<p class="mute" style="margin:-10px 6px 14px">Tick them off on Today. Missed one? Tap the day here.</p>` + S.habits.map(x => { const [n, u] = streak(x);
      return `<div class="card"><div class="row"><div><h3>${esc(x.name)}</h3><p class="mute num">${habitWeek(x, mon)} of ${x.freq} days${n ? `, ${n}-${u} streak` : ''}</p></div><button data-a="editHabit" data-id="${x.id}">Edit</button></div>
        <div class="week">${[0, 1, 2, 3, 4, 5, 6].map(i => { const d = add(mon, i), on = !!x.days[d]; return `<button class="${on ? 'on' : ''} ${d === t ? 'today' : ''}" data-a="habit" data-id="${x.id}" data-d="${d}" aria-pressed="${on}" ${d > t ? 'disabled' : ''} aria-label="${nice(d)}">${'MTWTFSS'[i]}<br>${D(d).getDate()}</button>`; }).join('')}</div></div>`; }).join('') + `<button data-a="editHabit">Add habit</button>`;
  },
  progress() {
    const wk = [...Array(12)].map((_, i) => add(monday(today()), (i - 11) * 7));
    let h = `${trainTop('progress')}<p class="mute" style="margin:-8px 6px 14px">Last 12 weeks. Tap a bar for the number.</p>`;
    h += S.targets.map(x => `<div class="card"><h3>${esc(x.name)}</h3><p class="mute">${esc(x.unit)} a week. The dashed line is your target.${longest(x)}</p>${bars(wk, wk.map(w => weekTotal(x.id, w)), wk.map(w => goalFor(x, w)), x.name, null, x.unit)}</div>${x.id === 'run' ? `<div class="card"><h3>Longest run each week</h3><p class="mute">km</p>${bars(wk, wk.map(longIn), null, 'Longest run', null, 'km')}</div>` : ''}`).join('');
    h += S.habits.filter(x => Object.keys(x.days).length).map(x => `<div class="card"><h3>${esc(x.name)}</h3><p class="mute">Days a week</p>${bars(wk, wk.map(w => habitWeek(x, w)), x.freq, x.name, null, 'days')}</div>`).join('');
    const cd = Object.values(S.challenges).filter(c => c.done);
    if (cd.length) h += `<div class="card"><h3>Challenges</h3><p class="mute num">${cd.length} done, ${cd.filter(c => c.done === 'full').length} of them bold</p></div>`;
    const count = {}; S.workouts.forEach(w => Object.entries(w.ex).forEach(([n, s]) => { count[n] = (count[n] || 0) + 1; }));
    const names = Object.keys(count).filter(n => count[n] > 1).sort((a, b) => count[b] - count[a]);
    h += `<h2>Lifts</h2>`;
    if (names.length) {
      if (!names.includes(lift)) lift = names[0];
      const all = S.workouts.filter(w => w.ex[lift]).sort((a, b) => a.key < b.key ? -1 : 1);
      const help = /assisted/i.test(lift), body = !help && all.filter(w => !w.ex[lift][0]).length > all.length / 2;
      const pts = all.filter(w => help || body || w.ex[lift][0] > 0).map(w => { const x = w.ex[lift]; return [w.date, help ? x[0] : body ? x[1] : x[2], x]; });
      const best = pts.reduce((a, b) => (help ? b[1] < a[1] || (b[1] === a[1] && b[2][1] > a[2][1]) : b[1] > a[1]) ? b : a), when = `${nice(best[0])} ${best[0].slice(0, 4)}`;
      const text = help ? `Least assistance: ${fmt(best[1])} kg for ${best[2][1]} reps, ${when}. Lower is better.`
        : body ? `Best set: ${best[1]} reps, ${when}` : `Best estimated 1-rep max: ${fmt(best[1])} kg (${fmt(best[2][0])} kg x ${best[2][1]}, ${when})`;
      h += `<div class="card"><label class="f" style="margin:0">Exercise<select id="lift">${names.map(n => `<option ${n === lift ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
        <p class="mute num" style="margin-top:12px">${text}</p>${line(pts, help ? 'kg of assistance' : body ? 'reps' : 'kg estimated one-rep max')}</div>`;
    } else h += `<p class="mute">Import your Strong history in Settings to see your lifts.</p>`;
    if (S.logs.length) h += `<h2>Recent logs</h2>` + [...S.logs].sort((a, b) => a.date < b.date ? 1 : -1).slice(0, 15).map(l => { const x = S.targets.find(y => y.id === l.t); return x ? `<div class="card row"><div><h3 class="num">${fmt(l.v)} ${esc(l.v === 1 ? x.unit.replace(/s$/, '') : x.unit)}</h3><p class="mute">${esc(x.name)}, ${nice(l.date)}${pace(l)}</p></div><button data-a="delLog" data-id="${l.id}">Delete</button></div>` : ''; }).join('');
    return h;
  },
  data() {
    return `${back('Settings')}
    <div class="card"><h3>Workouts</h3><p class="mute">To bring in Strong, export your workouts there as a CSV, then pick the file here. Days you've logged in this app are left alone.</p><p class="mute num">${S.workouts.length} workouts</p>${S.workouts.some(w => !w.full) ? '<p style="margin-top:8px;font-weight:600">Import your Strong file once more to get every set, not only your best ones.</p>' : ''}<div class="btns"><button class="main" data-a="strong">Import Strong CSV</button><button data-a="csv">Export CSV</button></div></div>
    ${backupCard()}
    ${calCard()}
    ${morningCard()}
    ${restSettings()}
    ${garminCard()}
    <div class="card"><h3>Add to your home screen</h3><p class="mute">iPhone: open this page in Safari, tap Share, then Add to Home Screen. Android: open it in Chrome, tap the menu, then Add to Home screen.</p></div>`;
  }
};
const DEPLOY = 'https://deploy.workers.cloudflare.com/?url=https://github.com/williamtingey/blue-line';
function garminCard() {
  const n = S.logs.filter(l => l.gid).length;
  if (G.url) return `<div class="card"><h3>Garmin</h3><p class="mute num">${n} runs synced${G.last ? ', last checked ' + nice(iso(new Date(G.last))) : ''}</p>${G.miss ? `<p class="mute">Recovery data missing: ${esc(G.miss)}</p>` : ''}${G.err ? `<p style="color:var(--bad)">${esc(G.err)}</p>` : ''}<div class="btns"><button class="main" data-a="sync">Sync now</button><button data-a="gUrl">Change address</button><button data-a="gCode">Copy sync code</button></div></div>`;
  return `<div class="card"><h3>Garmin</h3><ol class="mute" style="padding-left:20px;margin:8px 0">
    <li>Create a key at <a href="https://connect.garmin.com/app/settings/personalApiToken" target="_blank" rel="noopener">Garmin Connect</a> and copy it. Garmin shows it once.</li>
    <li>Copy your sync code below.</li><li>Open <a href="${DEPLOY}" target="_blank" rel="noopener">Cloudflare</a>, paste in both, and deploy.</li><li>Paste the workers.dev address it gives you here.</li></ol>
    <div class="btns"><button data-a="gCode">Copy sync code</button><button class="main" data-a="gUrl">Add address</button></div></div>`;
}
function track(g) {
  const s = S.start < g.date ? S.start : add(g.date, -1), span = Math.max(1, gap(s, g.date)), pos = d => Math.max(0, Math.min(100, gap(s, d) / span * 100));
  return `<div class="track" role="img" aria-label="${g.ms.filter(m => m.done).length} of ${g.ms.length} milestones done"><i style="width:${pos(today())}%"></i>${g.ms.map(m => `<b class="${m.done ? 'ok' : ''}" style="left:${pos(m.date)}%"></b>`).join('')}</div>`;
}
function bars(wk, v, goal, name, labels, unit, word) { // goal: one number, one per bar, or null for none
  const N = wk.length, gs = goal == null ? null : Array.isArray(goal) ? goal : wk.map(() => goal), lab = labels || wk.map(w => 'Week of ' + nice(w).replace(/^\w+,? /, ''));
  const top = Math.max(...(gs || []), ...v, 1) * 1.12, H = 120, y = n => H - n / top * H, w = 300 / N, last = gs ? gs[N - 1] : Math.max(...v), pad = N > 8 ? 3 : 7;
  return `<svg class="chart" viewBox="0 0 340 142" role="img" aria-label="${esc(name)}: ${v.map(n => big(n)).join(', ')}">
    ${v.map((n, i) => n ? `<rect x="${i * w + pad}" y="${y(n)}" width="${w - pad * 2}" height="${H - y(n)}" rx="6" fill="var(${gs && unit !== 'kcal' && n >= gs[i] ? '--done' : '--line'})"/>` : '').join('')}
    <line x1="0" x2="300" y1="${H}" y2="${H}" stroke="var(--rule)"/>${gs ? `<path d="M${gs.map((g, i) => `${i * w},${y(g)} L${(i + 1) * w},${y(g)}`).join(' L')}" fill="none" stroke="var(--mute)" stroke-dasharray="4 4"/>` : ''}
    ${last ? `<text x="304" y="${y(last) + 4}">${last > 999 ? fmt(last / 1000) + 'k' : fmt(last)}</text>` : ''}<text x="0" y="139">${(labels ? lab[0] : lab[0].slice(8))}</text><text x="300" y="139" text-anchor="end">${labels ? 'Today' : 'This week'}</text>
    ${v.map((n, i) => `<rect class="hit" x="${i * w}" y="0" width="${w}" height="${H}" data-a="bar" data-t="${esc(lab[i])}: ${n > 99 ? big(n) : fmt(n)} ${esc(unit || '')}${word ? ` ${word}${Array.isArray(goal) && gs[i] ? `, ${big(gs[i])} burned` : ''}` : ''}"/>`).join('')}</svg>`;
}
function line(p, unit) {
  const ys = p.map(q => q[1]), lo = Math.min(...ys), hi = Math.max(...ys), r = hi - lo || 1, a = p[0][0], sp = gap(a, p[p.length - 1][0]) || 1;
  const X = d => 4 + gap(a, d) / sp * 290, Y = n => 110 - (n - lo) / r * 96;
  return `<svg class="chart" viewBox="0 0 340 132" role="img" aria-label="From ${fmt(ys[0])} to ${fmt(ys[ys.length - 1])} ${unit}"><polyline fill="none" stroke="var(--line)" stroke-width="2.5" stroke-linejoin="round" points="${p.map(q => X(q[0]) + ',' + Y(q[1])).join(' ')}"/>
    <text x="301" y="${Y(hi) + 4}">${fmt(hi)}</text>${hi > lo ? `<text x="301" y="${Y(lo) + 4}">${fmt(lo)}</text>` : ''}<text x="0" y="128">${a.slice(0, 7)}</text><text x="294" y="128" text-anchor="end">${p[p.length - 1][0].slice(0, 7)}</text></svg>`;
}
// redraw after something in the background, but never under someone's typing
function bg() { if (!drag && !$('#sheet').open && !(tab === 'gym' && S.active && /INPUT/.test(document.activeElement?.tagName))) render(); }
const keep = ['ask', 'ate', 'qa'];
function render() {
  const old = keep.map(id => { const e = document.getElementById(id); return e && { id, v: e.value, f: document.activeElement === e }; }).filter(Boolean);
  $('#app').innerHTML = views[tab]();
  const cur = { plan: 'train', gym: 'train', progress: 'train', today: 'today', ahead: 'today', food: 'food' }[tab] || 'me';
  $('#tabs').innerHTML = [['today', 'today'], ['train', S.active ? 'gym' : 'plan'], ['food', 'food'], ['me', 'me']].map(([t, to]) => `<button data-a="tab" data-id="${to}" ${t === cur ? 'aria-current="page"' : ''}>${icon(t)}${cap(t)}</button>`).join('');
  for (const o of old) { const e = document.getElementById(o.id); if (e) { if (o.v) e.value = o.v; if (o.f) e.focus({ preventScroll: true }); } }
  dock(); quickHint();
}
const commit = () => { save(); render(); };

/* ---- forms ---- */
function form(title, fields, onSave, onDelete) {
  const d = $('#sheet');
  d.scrollTop = 0; d.innerHTML = `<form><h3>${esc(title)}</h3>${fields.map(f => `<label class="f">${esc(f.label)}${f.opts ? `<select name="${f.n}">${f.opts.map(([v, n]) => `<option value="${esc(v)}" ${v === f.v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` : `<input name="${f.n}" type="${f.type || 'text'}" value="${esc(f.v)}" ${f.opt ? '' : 'required'} ${f.type === 'number' ? `inputmode="decimal" step="${f.step || 'any'}" min="${f.min ?? 0.1}" ${f.max ? `max="${f.max}"` : ''}` : `maxlength="${f.len || 80}"`} ${f.type === 'date' && f.max ? `max="${f.max}"` : ''}></label>`}`).join('')}
    <div class="btns"><button class="main">Save</button><button type="button" data-x="c">Cancel</button>${onDelete ? '<button type="button" class="bad" data-x="d">Delete</button>' : ''}</div></form>`;
  d.querySelector('form').onsubmit = e => { e.preventDefault(); const o = Object.fromEntries(new FormData(e.target)); d.close(); onSave(o); };
  d.querySelector('[data-x=c]').onclick = () => d.close();
  const del = d.querySelector('[data-x=d]');
  if (del) del.onclick = () => { if (del.dataset.sure) { d.close(); onDelete(); } else { del.dataset.sure = 1; del.textContent = 'Tap again to delete'; } };
  d.showModal();
}
function go(id) { tab = id; if (id === 'week') { S.weekSeen = add(monday(today()), -7); save(); weekNote(); } render(); scrollTo(0, 0); }
const drop = (arr, x) => arr.splice(arr.indexOf(x), 1);

const acts = {
  ...gymActs,
  tab: b => { wkAt = 0; drAt = null; go(b.dataset.id); },
  wk: b => { const v = +b.dataset.v; wkAt = v ? wkAt + v : 0; render(); }, wkTo: b => { wkAt = gap(monday(today()), b.dataset.d) / 7; render(); $('.wkc')?.scrollIntoView({ block: 'start' }); },
  days: () => { const g = S.targets.find(y => y.id === 'gym'); form('Your week', [{ n: 'g', label: 'Gym sessions', type: 'number', step: 1, min: 0, max: 7, v: g?.goal ?? 0 }, { n: 'r', label: 'Runs, including the long run', type: 'number', step: 1, min: 1, max: 6, v: S.runDays || 3 }], o => {
    S.runDays = +o.r; if (+o.g) { if (g) g.goal = +o.g; else S.targets.push({ id: 'gym', name: 'Gym', unit: 'sessions', goal: +o.g }); } else S.targets = S.targets.filter(y => y.id !== 'gym'); S.fix = {}; commit(); toast('Your week is updated'); }); },
  mv: b => { if (Date.now() - dropped > 400) pickDay(b.dataset.d, b.dataset.k); },
  unfix: b => { delete S.fix[b.dataset.d]; commit(); toast('Back to the suggested week'); },
  addSess: b => form('Add session', [{ n: 'd', label: 'Day', opts: daysLeft(b.dataset.d).map(x => [x, whenIs(x)]) }, { n: 'k', label: 'What', opts: [...Object.entries(GYM), ['run', 'Easy run']] }, { n: 'km', label: 'Distance, km (runs only)', type: 'number', opt: 1, v: '' }], o => {
    const k = o.k === 'run' ? 'run' : 'gym', w = ownWeek(b.dataset.d), f = (w[o.d] ??= {}); if (f[k] || didThat(o.d, k)) { commit(); return toast(`${nice(o.d)} already has ${k === 'run' ? 'a run' : 'gym'}. Move that one first.`); }
    f[k] = k === 'run' ? [+o.km || 5, 0] : o.k; commit(); toast(`Added to ${nice(o.d)}.${heads(w)}`); }),
  sess: b => { const r = pick0[b.dataset.d]; if (r) sessSheet(r, b.dataset.k); },
  build: () => { const g = raceGoal(), now = monday(today()), wks = [1, 2, 3, 4].map(i => weekTotal('run', add(now, -7 * i))), rs = S.logs.filter(l => l.t === 'run' && l.date > add(today(), -42)).map(l => l.v);
    const p = Coach.makePlan({ from: gap(now, today()) > 2 ? add(now, 7) : now, race: g.date, km: /half/i.test(g.name) ? 21.1 : 42.2, week: Math.max(runT().goal, wks.reduce((a, b) => a + b) / 4), long: Math.max(6, ...rs) });
    if (!p) { toast('There isn\'t enough time to build up safely for that race'); return; } S.plan = p; S.fix = {}; commit(); toast('Your plan is ready'); },
  mSet: () => form('Morning message', [{ n: 'time', label: 'Time', type: 'time', v: G.morning || '07:00' }], o => setMorning(o.time)),
  restOn: () => restTurnOn(), restOff: () => { G.restOn = 0; saveG(); render(); toast('Turned off'); },
  restTry: () => { restSend({ id: Date.now(), secs: 10, body: 'This is what it looks like.' }); toast('Lock your phone now. It comes in 10 seconds.'); },
  mTest: () => setMorning(G.morning, true),
  mOff: async () => { try { const sub = await phoneSub(); await call('/morning', { off: true, endpoint: sub?.endpoint }); delete G.morning; delete G.mstop; sentPlan = ''; saveG(); render(); toast('Turned off'); } catch { toast('Couldn\'t connect. Try again.'); } },
  habit: b => { const h = S.habits.find(x => x.id === b.dataset.id), d = b.dataset.d, was = fullDay(today()); h.days[d] ? delete h.days[d] : h.days[d] = 1; commit(); if (!was && fullDay(today())) { const n = allStreak(); toast(n > 1 ? `All done. ${n} days in a row` : 'All done for today'); } },
  kind: b => { kind = b.dataset.k; quickHint(); $('#qa').focus(); },
  didRun: b => form('Log your run', [{ n: 'v', label: 'Distance, km. Garmin runs add themselves', type: 'number', v: b.dataset.v }], o => { S.logs.push({ id: uid(), t: 'run', date: today(), v: +o.v }); const hit = tickDistances(+o.v, today()); commit(); toast(hit.length ? `Milestone: ${hit.join(', ')}` : 'Run logged'); }),
  undoRun: b => { const l = S.logs.find(x => x.id === b.dataset.id); if (l.gid) return toast('This one came from your Garmin'); drop(S.logs, l); commit(); toast('Run removed'); },
  undoGym: b => { drop(S.logs, S.logs.find(x => x.id === b.dataset.id)); commit(); toast('Gym removed'); },
  todo: b => { const x = S.todos.find(y => y.id === b.dataset.id); x.done ? delete x.done : x.done = today(); commit(); },
  drink: b => { const d = b.dataset.d, on = !S.drinks?.[d]; setDrink(d, on); toast(on ? `Logged for ${nice(d)}` : `Removed from ${nice(d)}`); },
  drMon: b => { const at = drAt || today().slice(0, 7), x = new Date(+at.slice(0, 4), +at.slice(5) - 1 + +b.dataset.v, 1, 12); drAt = iso(x).slice(0, 7); render(); }, drTo: b => { drAt = b.dataset.k; render(); },
  drCap: () => form('Limit for the year', [{ n: 'c', label: 'Nights. Leave empty for no limit', type: 'number', step: 1, min: 1, max: 366, opt: 1, v: S.drinkCap || '' }], o => { if (+o.c) S.drinkCap = +o.c; else delete S.drinkCap; commit(); }),
  moreTodos: () => { allTodos = !allTodos; render(); },
  editTodo: b => { const x = S.todos.find(y => y.id === b.dataset.id); form('Edit to-do', [{ n: 't', label: 'To do', v: x.t }, { n: 'd', label: 'Date (optional)', type: 'date', opt: 1, v: x.d || '' }], o => { x.t = o.t; x.d = o.d || null; commit(); }, () => { drop(S.todos, x); commit(); }); },
  editEv: b => { const x = S.events.find(y => y.id === b.dataset.id); form('Edit plan', [{ n: 't', label: 'What', v: x.t }, { n: 'd', label: 'Date', type: 'date', v: x.d }, { n: 'ed', label: 'Last day, if it runs over several', type: 'date', opt: 1, v: x.all && x.ed > x.d ? x.ed : '' }, { n: 's', label: 'Starts (leave empty for all day)', type: 'time', opt: 1, v: x.s || '' }, { n: 'e', label: 'Ends', type: 'time', opt: 1, v: x.s ? x.e : '' }], o => {
    const n = { id: x.id, ...toEvent({ t: o.t, d: o.d, ed: !o.s && o.ed > o.d ? o.ed : null, time: o.s || null, end: o.e || null }, today()) }; S.events[S.events.indexOf(x)] = n; commit(); }, () => { drop(S.events, x); commit(); }); },
  shots: () => { shotsOpen = !shotsOpen; if (shotsOpen && !shots) loadShots(); render(); },
  addShot: () => { const f = $('#file'); f.value = ''; f.accept = 'image/*'; f.onchange = async () => { if (!f.files[0]) return; let buf; try { buf = await shrink(f.files[0], true); } catch { toast('Couldn\'t open that photo'); return; }
    form('Add photo', [{ n: 'date', label: 'Date', type: 'date', v: today(), max: today() }], async o => { try { await shotDB('readwrite', s => s.put({ id: uid(), date: o.date, buf })); await loadShots(); toast('Saved on this phone'); } catch { toast('Couldn\'t save. Your phone storage may be full.'); } }); }; f.click(); },
  shot: b => { const x = shots.find(y => y.id === b.dataset.id), d = $('#sheet'), name = `photo-${x.date}.jpg`; d.innerHTML = `<h3>${nice(x.date)} ${x.date.slice(0, 4)}</h3><img class="one" src="${x.url}" alt="Photo from ${nice(x.date)}"><div class="btns"><button class="main" id="sv">Save to phone</button><button id="no">Close</button><button class="bad" id="rm">Delete</button></div>`; d.showModal(); d.scrollTop = 0;
    $('#no').onclick = () => d.close(); $('#sv').onclick = () => share(name, x.buf, 'image/jpeg'); $('#rm').onclick = async e => { if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = 'Tap again to delete'; return; } await shotDB('readwrite', s => s.delete(x.id)); d.close(); loadShots(); toast('Photo deleted'); }; },
  log: b => { const t = S.targets.find(x => x.id === b.dataset.id);
    form(`Log ${t.name.toLowerCase()}`, [{ n: 'v', label: t.unit, type: 'number', v: t.id === 'gym' ? 1 : '' }, { n: 'date', label: 'Date', type: 'date', v: today(), max: today() }], o => {
      S.logs.push({ id: uid(), t: t.id, date: o.date, v: +o.v });
      const hit = t.id === 'run' ? tickDistances(+o.v, o.date) : [];
      commit(); toast(hit.length ? `Milestone: ${hit.join(', ')}` : 'Logged');
    }); },
  delLog: b => { const l = S.logs.find(x => x.id === b.dataset.id); if (l.gid) (S.hidden ??= []).push(l.gid); drop(S.logs, l); commit(); toast('Log deleted'); },
  bar: b => toast(b.dataset.t.trim()),
  gymDone: b => { S.logs.push({ id: uid(), t: 'gym', date: today(), v: 1, g: b.dataset.g || undefined }); commit(); toast('Gym logged'); },
  askq: b => ask(b.dataset.q),
  byHand: () => mealForm({ n: $('#ate')?.value.trim() || '' }),
  meal: b => mealForm({ ...meals(today()).find(m => m.id === b.dataset.id), date: today() }),
  again: b => { for (const d of Object.keys(S.food).sort().reverse()) { const m = S.food[d].find(x => x.n === b.dataset.n); if (m) { (S.food[today()] ??= []).push({ ...m, id: uid() }); commit(); toast('Added'); return; } } },
  photo: () => { const f = $('#file'); f.value = ''; f.accept = 'image/*'; f.onchange = async () => { if (!f.files[0]) return; let im; try { im = await shrink(f.files[0]); } catch { toast('Couldn\'t open that photo'); return; } { const i = $('#ate') || $('#qa'), v = i?.value.trim() || ''; if (i) i.value = ''; estimate(v, im); } }; f.click(); },
  kcal: () => form('Daily calories', [{ n: 'k', label: 'Target, kcal' + (burned() ? `. You burn about ${big(burned())}` : ''), type: 'number', step: 1, min: 1800, max: 6000, v: S.kcal || '' }], o => { S.kcal = +o.k; commit(); }, S.kcal && (() => { delete S.kcal; commit(); })),
  useBase: b => { S.kcal = +b.dataset.v; commit(); toast('Target set'); },
  steps: () => form('Daily steps', [{ n: 's', label: 'Target, as a daily average', type: 'number', step: 100, min: 1000, max: 40000, v: stepGoal() }], o => { S.stepGoal = +o.s; commit(); }),
  weigh: () => form('Log weight', [{ n: 'kg', label: 'Weight, kg', type: 'number', min: 30, max: 250, v: '' }, { n: 'date', label: 'Date', type: 'date', v: today(), max: today() }], o => { (S.weight ??= {})[o.date] = +o.kg; commit(); toast('Logged'); }),
  sync: () => sync(true),
  gCode: async () => { try { await navigator.clipboard.writeText(G.code); toast('Sync code copied'); } catch { form('Your sync code', [{ n: 'c', label: 'Select and copy this', v: G.code }], () => {}); } },
  gUrl: () => form('Garmin sync address', [{ n: 'url', label: 'The workers.dev address from Cloudflare', v: G.url || '' }], o => {
    let u; try { u = new URL(/^https?:/.test(o.url.trim()) ? o.url.trim() : 'https://' + o.url.trim()); } catch { /* handled below */ }
    if (!u || u.protocol !== 'https:' || !/^[\w.-]+\.[a-z]{2,}$/i.test(u.hostname)) { toast('That isn\'t a web address'); return; }
    if (u.origin !== G.url) delete G.last; G.url = u.origin; delete G.err; saveG(); render(); sync(true);
  }, G.url && (() => { delete G.url; delete G.last; delete G.err; saveG(); render(); })),
  chal: b => { const { mon, c } = challenge(), v = b.dataset.v;
    S.challenges[mon] = { swap: (c.swap || 0) + (v === 'swap' ? 1 : 0), ...(v === 'skip' ? { skip: 1 } : v === 'small' || v === 'full' ? { done: v } : {}) }; commit(); },
  ms: b => { const m = S.goals.find(g => g.id === b.dataset.g).ms.find(x => x.id === b.dataset.id); m.done ? delete m.done : m.done = today(); commit(); },
  editGoal: b => { const g = S.goals.find(x => x.id === b.dataset.id);
    form(g ? 'Edit goal' : 'New long-term goal', [{ n: 'name', label: 'Goal', v: g?.name }, { n: 'date', label: 'Date', type: 'date', v: g?.date }], o => { g ? Object.assign(g, o) : S.goals.push({ id: uid(), ms: [], ...o }); commit(); }, g && (() => { drop(S.goals, g); commit(); })); },
  editMs: b => { const g = S.goals.find(x => x.id === b.dataset.g), m = g.ms.find(x => x.id === b.dataset.id);
    form(m ? 'Edit milestone' : 'New milestone', [{ n: 'name', label: 'Milestone', v: m?.name }, { n: 'date', label: 'By', type: 'date', v: m?.date }, { n: 'km', label: 'Tick off after a run of this many km (optional)', type: 'number', opt: 1, v: m?.km }],
      o => { const x = { name: o.name, date: o.date, km: +o.km || undefined }; m ? Object.assign(m, x) : g.ms.push({ id: uid(), ...x }); commit(); }, m && (() => { drop(g.ms, m); commit(); })); },
  editTarget: b => { const t = S.targets.find(x => x.id === b.dataset.id);
    form(t ? 'Edit weekly target' : 'New weekly target', [{ n: 'name', label: 'Name', v: t?.name }, { n: 'goal', label: 'Amount a week', type: 'number', v: t?.goal }, { n: 'unit', label: 'Unit', v: t?.unit }],
      o => { o.goal = +o.goal; t ? Object.assign(t, o) : S.targets.push({ id: uid(), ...o }); commit(); }, t && (() => { drop(S.targets, t); S.logs = S.logs.filter(l => l.t !== t.id); commit(); })); },
  editWeek: b => { const w = b.dataset.id, c = S.plan[w];
    form('Week of ' + nice(w), [{ n: 'km', label: 'Total km', type: 'number', v: c[0] }, { n: 'long', label: 'Long run km (optional)', type: 'number', opt: 1, v: c[1] || '' }], o => { S.plan[w] = [+o.km, +o.long || 0]; delete S.fix?.[w]; commit(); }); },
  editHabit: b => { const h = S.habits.find(x => x.id === b.dataset.id);
    form(h ? 'Edit habit' : 'New habit', [{ n: 'name', label: 'Habit', v: h?.name }, { n: 'freq', label: 'Days a week', type: 'number', step: 1, min: 1, max: 7, v: h?.freq || 7 }],
      o => { o.freq = +o.freq; h ? Object.assign(h, o) : S.habits.push({ id: uid(), since: today(), days: {}, ...o }); commit(); }, h && (() => { drop(S.habits, h); commit(); })); },
  strong: () => pick('.csv,text/csv,text/plain', text => {
    const mine = new Set(S.workouts.filter(w => w.app).map(w => w.date)), hide = new Set(S.hideW || []);
    const have = new Set(S.workouts.map(w => w.key)), all = parseStrong(text).filter(w => !mine.has(w.date) && !hide.has(w.key)), fresh = all.filter(w => !have.has(w.key)), seen = new Set(all.map(w => w.key)); // a day logged here wins over Strong
    const old = S.workouts.filter(w => seen.has(w.key) && !w.full).length;
    for (const w of [...all].sort((a, b) => a.key < b.key ? -1 : 1)) { Object.assign(S.rest ??= {}, w.rest); delete w.rest; }
    S.workouts = S.workouts.filter(w => !seen.has(w.key)).concat(all);
    const days = new Set(all.map(w => w.date)); S.logs = S.logs.filter(l => !(l.t === 'gym' && days.has(l.date)));
    commit(); toast(fresh.length ? `Imported ${fresh.length} workouts` : old ? `Added every set to ${old} workouts` : all.length ? 'Nothing new to import' : 'No new workouts in that file');
  }),
  calGet: () => loadCal(true),
  calAdd: () => form('Calendar link', [{ n: 'url', label: 'Secret address in iCal format', len: 600, v: '' }], async o => { toast('Checking your calendar'); try { gotCal(await call(calPath(), { url: o.url.trim() })); toast('Calendar connected'); } catch (e) { toast(e instanceof TypeError ? 'Couldn\'t connect. Try again.' : e.message); } }),
  calOff: async () => { try { const o = await call(calPath(), { off: true }); if (o.on) { toast('To disconnect, delete CALENDAR_URL in Cloudflare'); return; } delete G.cal; saveG(); render(); toast('Calendar disconnected'); } catch { toast('Couldn\'t connect. Try again.'); } },
  bkNow: () => keepBackup(true), bkTake: () => keepBackup('take'), cloud: () => cloudList(),
  backup: async () => {
    if (await share(`blue-line-backup-${today()}.json`, JSON.stringify(S), 'application/json')) { S.backup = today(); commit(); }
  },
  restore: () => pick('.json,application/json', text => replaceAll(text))
};
async function share(name, text, type) {
  const f = new File([text], name, { type });
  try {
    if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f] });
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
    return true;
  } catch (e) { if (e.name !== 'AbortError') toast('That didn\'t save. Try again.'); return false; }
}
function pick(accept, fn) {
  const f = $('#file'); f.value = ''; f.accept = accept;
  f.onchange = async () => { if (!f.files[0]) return; try { fn(await f.files[0].text()); } catch (e) { toast(e.message); } };
  f.click();
}
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) acts[b.dataset.a](b); });
document.addEventListener('submit', e => { const id = e.target.id; if (id === 'qf') { e.preventDefault(); quickSave(); return; } if (id !== 'askf' && id !== 'eatf') return; e.preventDefault(); const i = $(id === 'askf' ? '#ask' : '#ate'), q = i.value.trim(); if (!q) return; i.value = ''; id === 'askf' ? ask(q) : estimate(q); });
document.addEventListener('input', e => { if (e.target.id === 'qa') { if (!e.target.value) kind = null; quickHint(); } });
document.addEventListener('change', e => { if (e.target.dataset.cmp) { cmp[+e.target.dataset.cmp] = e.target.value; render(); return; } if (e.target.id === 'lift') { lift = e.target.value; render(); } });
document.addEventListener('gesturestart', e => e.preventDefault()); // no pinch zoom on iPhone
let shown = today();
document.addEventListener('visibilitychange', () => { restCard(document.hidden); if (document.hidden) return; if (shown !== today()) { shown = today(); bg(); } sync(); loadCal(); keepBackup(); });

if (!S.v3) { S.v3 = 1; const m = S.habits.find(h => h.id === 'move'); if (m && !Object.keys(m.days).length) S.habits.splice(S.habits.indexOf(m), 1); } // once: training covers this starter habit if it was never used
tidy(); save(); const from = location.hash.slice(1); if (['week', 'ahead', 'gym'].includes(from)) { history.replaceState(null, '', location.pathname); go(from); } else render(); sync(); loadCal();
navigator.serviceWorker?.addEventListener('message', e => { if (['today', 'week', 'ahead', 'gym'].includes(e.data?.tab) && !$('#sheet').open) go(e.data.tab); });
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) {
  const had = navigator.serviceWorker.controller; // reload once when a new version takes over, but not in the middle of typing
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !$('#sheet').open && !/INPUT/.test(document.activeElement?.tagName)) location.reload(); });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
}
