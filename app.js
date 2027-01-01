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
    targets: [{ id: 'run', name: 'Running', unit: 'km', goal: 12 }, { id: 'gym', name: 'Gym', unit: 'sessions', goal: 2 }],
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
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { toast('Could not save. Your phone storage may be full.'); }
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
    G.last = began; delete G.err; saveG(); save(); if (!$('#sheet').open) render();
    await note(); saveG();
    if (!$('#sheet').open) render();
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
function todayCall() {
  const t = today(), mon = monday(t), x = S.targets.find(y => y.id === 'run') || { id: 'run', goal: 0 }, pl = planned(x, mon), rs = S.logs.filter(l => l.t === 'run');
  const ready = Coach.readiness(S.rec, t), km = d => rs.filter(l => l.date === d).reduce((a, l) => a + l.v, 0);
  const paces = rs.filter(l => l.sec && l.v >= 3).sort((a, b) => a.date < b.date ? 1 : -1).slice(0, 10).map(l => l.sec / l.v);
  return { ready, s: Coach.session(ready.level, { goal: goalFor(x, mon), done: weekTotal('run', mon), long: pl?.[1] || 0, longDone: !!pl?.[1] && longIn(mon) >= pl[1], dow: gap(mon, t), ranToday: km(t) > 0, yesterday: km(add(t, -1)), paces }) };
}
function facts() {
  const t = today(), mon = monday(t), { ready, s } = todayCall(), x = S.targets.find(y => y.id === 'run') || { id: 'run', goal: 0 }, pl = m => { const p = planned(x, m); return p ? { km: p[0], long_run_km: p[1] || 'none' } : { km: x.goal }; };
  const race = S.goals.filter(g => g.date >= t).sort((a, b) => a.date < b.date ? -1 : 1)[0], rw = runWeeks();
  return { today: nice(t), call: { recovery: ready.level, because: ready.why, do_today: s.title, detail: s.text, max_km_today: s.km },
    last_7_nights: [...Array(7)].map((_, i) => add(t, -i)).filter(d => S.rec?.[d]).map(d => ({ date: d, sleep_score: S.rec[d].sleep, hours_slept: S.rec[d].hours, hrv: S.rec[d].hrv, resting_hr: S.rec[d].rhr })),
    this_week: { run_so_far_km: +fmt(weekTotal('run', mon)), plan: pl(mon), gym_sessions: weekTotal('gym', mon) }, next_week_plan: pl(add(mon, 7)), weeks_running_in_a_row: rw[0], best_streak_weeks: rw[1],
    recent_runs: S.logs.filter(l => l.t === 'run').sort((a, b) => a.date < b.date ? 1 : -1).slice(0, 8).map(l => ({ date: l.date, km: +fmt(l.v), pace: pace(l).slice(2) || undefined, avg_hr: l.hr || undefined })), goal: race && { name: race.name, days_away: gap(t, race.date) } };
}
async function note() { // one AI update per day, refreshed when a new run or last night's sleep arrives
  const last = S.logs.filter(l => l.t === 'run').sort((a, b) => a.date < b.date ? 1 : -1)[0], key = [today(), last?.gid || last?.id, S.rec?.[today()]?.sleep].join('|');
  if (S.note?.key === key) return;
  try { S.note = { key, date: today(), text: (await call('/coach', { facts: facts() })).text }; delete G.ai; save(); } catch (e) { G.ai = e.message; }
}
async function ask(q) {
  if (!q || thinking) return; thinking = true; const history = chat.flatMap(c => c.a ? [{ role: 'user', content: c.q }, { role: 'assistant', content: c.a }] : []); const c = { q }; chat.push(c); render();
  try { c.a = (await call('/coach', { facts: facts(), question: q, history })).text; } catch (e) { c.err = e instanceof TypeError ? 'Couldn\'t reach the coach. Check your connection.' : e.message; }
  thinking = false; render();
}
function coachCard() {
  if (!G.url) return '';
  const { ready, s } = todayCall(), r = S.rec?.[today()] || {}, head = { good: 'You look recovered', ok: 'A little tired', tired: 'You look tired', unknown: 'No sleep data yet' }[ready.level];
  const why = ready.level !== 'unknown' && ready.why.length ? ready.why.join(', ') : '', st = [['Sleep', r.sleep], ['Hours', r.hours], ['HRV', r.hrv], ['Resting HR', r.rhr]].filter(x => x[1]);
  return `<section class="card coach"><p class="mute">${head}</p><p class="big">${esc(s.title)}</p><p>${why ? esc(why[0].toUpperCase() + why.slice(1)) + '. ' : ''}${esc(s.text)}</p>
    ${st.length ? `<dl class="stats num">${st.map(x => `<div><dt>${x[0]}</dt><dd>${x[1]}</dd></div>`).join('')}</dl>` : ''}
    ${S.note?.date === today() ? `<p class="note">${esc(S.note.text)}</p>` : G.ai ? `<p class="note mute">${esc(G.ai)}</p>` : ''}
    ${chat.slice(-3).map(c => `<p class="you">${esc(c.q)}</p><p style="white-space:pre-wrap;overflow-wrap:anywhere">${c.a ? esc(c.a) : c.err ? `<span style="color:var(--bad)">${esc(c.err)}</span>` : 'Thinking'}</p>`).join('')}
    <form class="ask" id="askf"><input id="ask" maxlength="500" placeholder="Ask your coach" aria-label="Ask your coach" autocomplete="off" enterkeyhint="send"><button class="main" ${thinking ? 'disabled' : ''}>Ask</button></form></section>`;
}
const pace = l => { if (!l.sec || !l.v) return ''; const p = Math.round(l.sec / l.v); return `, ${Math.floor(p / 60)}:${String(p % 60).padStart(2, '0')} /km`; };

/* ---- views ---- */
const views = {
  today() {
    const t = today(), mon = monday(t), ch = challenge();
    const next = S.goals.filter(g => g.date >= t).sort((a, b) => a.date < b.date ? -1 : 1)[0];
    let h = `<h1>${D(t).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</h1>`;
    if (next) {
      const left = gap(t, next.date), m = next.ms.filter(x => !x.done).sort((a, b) => a.date < b.date ? -1 : 1)[0];
      h += `<section class="race"><p class="num"><span class="big">${left}</span> ${left === 1 ? 'day' : 'days'} to ${esc(next.name)}</p>${track(next)}
        ${m ? `<p class="mute">Next: ${esc(m.name)}, by ${nice(m.date)}</p>` : ''}</section>`;
    }
    h += coachCard();
    h += `<h2>This week</h2>` + (S.targets.map(x => {
      const v = weekTotal(x.id, mon), goal = goalFor(x, mon), ok = v >= goal, pl = planned(x, mon), lr = pl?.[1] && longIn(mon) >= pl[1], rw = x.id === 'run' ? runWeeks() : [0];
      return `<div class="card"><div class="row"><div><h3>${esc(x.name)}</h3><p class="mute num">${fmt(v)} of ${fmt(goal)} ${esc(x.unit)}${ok ? ', done' : ''}</p>${pl?.[1] ? `<p class="mute num">Long run: ${fmt(pl[1])} km${lr ? ', done' : ''}</p>` : ''}${rw[0] > 1 ? `<p class="mute num">${rw[0]} weeks in a row, best ${rw[1]}</p>` : ''}</div>
        <button class="main" data-a="log" data-id="${x.id}" aria-label="Log ${esc(x.name)}">Log</button></div>
        <div class="bar ${ok ? 'ok' : ''}"><i style="width:${Math.min(100, v / goal * 100)}%"></i></div></div>`;
    }).join('') || `<p class="mute">Add a weekly target in Goals.</p>`);
    h += `<h2>Habits</h2>` + (S.habits.map(x => {
      const [n, u] = streak(x);
      return `<div class="card"><h3>${esc(x.name)}</h3><p class="mute num">${habitWeek(x, mon)} of ${x.freq} days${n ? `, ${n}-${u} streak` : ''}</p>
        <div class="week">${[0, 1, 2, 3, 4, 5, 6].map(i => { const d = add(mon, i), on = !!x.days[d];
          return `<button class="${on ? 'on' : ''} ${d === t ? 'today' : ''}" data-a="habit" data-id="${x.id}" data-d="${d}" aria-pressed="${on}" ${d > t ? 'disabled' : ''} aria-label="${nice(d)}">${'MTWTFSS'[i]}<br>${D(d).getDate()}</button>`; }).join('')}</div></div>`;
    }).join('') || `<p class="mute">Add a habit in Goals.</p>`);
    h += `<h2>Weekly challenge</h2><div class="card">`;
    if (ch.c.done) h += `<h3>${esc(ch.text[ch.c.done === 'full' ? 1 : 0])}</h3><p class="mute">Done. New one on Monday.</p><div class="btns"><button data-a="chal" data-v="">Undo</button></div>`;
    else if (ch.c.skip) h += `<h3>Skipped this week</h3><p class="mute">That's fine. New one on Monday.</p><div class="btns"><button data-a="chal" data-v="">Bring it back</button></div>`;
    else h += `<h3>${esc(ch.text[0])}</h3><p class="mute">Feeling bold? ${esc(ch.text[1])}.</p>
      <div class="btns"><button class="main" data-a="chal" data-v="small">Did it</button><button data-a="chal" data-v="full">Did the bold one</button><button class="text" data-a="chal" data-v="swap">Swap</button><button class="text" data-a="chal" data-v="skip">Skip</button></div>`;
    return h + `</div>`;
  },
  goals() {
    let h = `<h1>Goals</h1>` + S.goals.map(g => `<section class="card"><div class="row"><div><h3>${esc(g.name)}</h3><p class="mute num">${nice(g.date)}, ${g.ms.filter(m => m.done).length} of ${g.ms.length} milestones</p></div><button data-a="editGoal" data-id="${g.id}">Edit</button></div>
      <ul class="ms">${[...g.ms].sort((a, b) => a.date < b.date ? -1 : 1).map(m => `<li class="row"><label><input type="checkbox" data-a="ms" data-g="${g.id}" data-id="${m.id}" ${m.done ? 'checked' : ''}><span><span class="${m.done ? 'ok' : ''}">${esc(m.name)}</span><br><span class="mute">${m.done ? 'Done ' + nice(m.done) : (m.date < today() ? 'Was due ' : 'By ') + nice(m.date)}</span></span></label><button class="text" data-a="editMs" data-g="${g.id}" data-id="${m.id}" aria-label="Edit ${esc(m.name)}">Edit</button></li>`).join('')}</ul>
      <button class="text" data-a="editMs" data-g="${g.id}">Add milestone</button></section>`).join('') + `<button data-a="editGoal">Add long-term goal</button>`;
    h += `<h2>Weekly targets</h2>` + S.targets.map(x => `<div class="card row"><div><h3>${esc(x.name)}</h3><p class="mute num">${x.id === 'run' && S.plan ? 'Set by your plan, then ' : ''}${fmt(x.goal)} ${esc(x.unit)} a week</p></div><button data-a="editTarget" data-id="${x.id}">Edit</button></div>`).join('') + `<button data-a="editTarget">Add weekly target</button>`;
    if (S.plan) {
      const now = monday(today()), ws = Object.keys(S.plan).filter(w => w >= now).sort();
      const li = w => `<li class="row" style="padding:8px 0"><div><span class="num">${fmt(S.plan[w][0])} km${S.plan[w][1] ? `, long run ${fmt(S.plan[w][1])} km` : ''}</span><br><span class="mute">${w === now ? 'This week' : 'Week of ' + nice(w).replace(/^\w+,? /, '')}</span></div><button class="text" data-a="editWeek" data-id="${w}" aria-label="Edit week of ${nice(w)}">Edit</button></li>`;
      h += `<h2>Running plan</h2><div class="card"><ul class="ms" style="margin:0">${ws.slice(0, 4).map(li).join('')}</ul>${ws.length > 4 ? `<details><summary style="padding:12px 0;cursor:pointer;color:var(--line)">See the other ${ws.length - 4} weeks</summary><ul class="ms" style="margin:0">${ws.slice(4).map(li).join('')}</ul></details>` : ''}</div>`;
    }
    return h + `<h2>Habits</h2>` + S.habits.map(x => `<div class="card row"><div><h3>${esc(x.name)}</h3><p class="mute num">${x.freq === 7 ? 'Every day' : x.freq + ' days a week'}</p></div><button data-a="editHabit" data-id="${x.id}">Edit</button></div>`).join('') + `<button data-a="editHabit">Add habit</button>`;
  },
  progress() {
    const wk = [...Array(12)].map((_, i) => add(monday(today()), (i - 11) * 7));
    let h = `<h1>Progress</h1><p class="mute">Last 12 weeks</p>`;
    h += S.targets.map(x => `<div class="card"><h3>${esc(x.name)}</h3><p class="mute">${esc(x.unit)} a week. The dashed line is your target.${longest(x)}</p>${bars(wk, wk.map(w => weekTotal(x.id, w)), wk.map(w => goalFor(x, w)), x.name)}</div>${x.id === 'run' ? `<div class="card"><h3>Longest run each week</h3><p class="mute">km</p>${bars(wk, wk.map(longIn), null, 'Longest run')}</div>` : ''}`).join('');
    h += S.habits.map(x => `<div class="card"><h3>${esc(x.name)}</h3><p class="mute">Days a week</p>${bars(wk, wk.map(w => habitWeek(x, w)), x.freq, x.name)}</div>`).join('');
    const cd = Object.values(S.challenges).filter(c => c.done);
    h += `<div class="card"><h3>Challenges</h3><p class="mute num">${cd.length} done, ${cd.filter(c => c.done === 'full').length} of them bold</p></div>`;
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
    } else h += `<p class="mute">Import your Strong history in Data to see your lifts.</p>`;
    if (S.logs.length) h += `<h2>Recent logs</h2>` + [...S.logs].sort((a, b) => a.date < b.date ? 1 : -1).slice(0, 15).map(l => { const x = S.targets.find(y => y.id === l.t); return x ? `<div class="card row"><div><h3 class="num">${fmt(l.v)} ${esc(x.unit)}</h3><p class="mute">${esc(x.name)}, ${nice(l.date)}${pace(l)}</p></div><button data-a="delLog" data-id="${l.id}">Delete</button></div>` : ''; }).join('');
    return h;
  },
  data() {
    return `<h1>Data</h1>
    <div class="card"><h3>Strong workouts</h3><p class="mute">In Strong, export your workouts as a CSV, then pick the file here. Workouts you've already imported are skipped.</p><p class="mute num">${S.workouts.length} imported</p><div class="btns"><button class="main" data-a="strong">Import Strong CSV</button></div></div>
    <div class="card"><h3>Backup</h3><p class="mute">Everything is stored only in this app on this phone. Clearing your browser data or removing the app can erase it.</p><p class="mute">${S.backup ? 'Last backup ' + nice(S.backup) : 'No backup yet'}</p><div class="btns"><button class="main" data-a="backup">Save backup</button><button data-a="restore">Restore backup</button></div></div>
    ${garminCard()}
    <div class="card"><h3>Add to your home screen</h3><p class="mute">iPhone: open this page in Safari, tap Share, then Add to Home Screen. Android: open it in Chrome, tap the menu, then Add to Home screen.</p></div>`;
  }
};
const DEPLOY = 'https://deploy.workers.cloudflare.com/?url=https://github.com/williamtingey/blue-line/tree/main/garmin-sync';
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
function bars(wk, v, goal, name) { // goal: one number, one per week, or null for none
  const gs = goal == null ? null : Array.isArray(goal) ? goal : wk.map(() => goal);
  const top = Math.max(...(gs || []), ...v, 1) * 1.15, H = 110, y = n => H - n / top * H, w = 300 / 12, last = gs ? gs[11] : Math.max(...v);
  return `<svg viewBox="0 0 334 132" role="img" aria-label="${esc(name)}, last 12 weeks: ${v.map(fmt).join(', ')}">
    ${v.map((n, i) => n ? `<rect x="${i * w + 3}" y="${y(n)}" width="${w - 6}" height="${H - y(n)}" rx="3" fill="var(${gs && n >= gs[i] ? '--done' : '--line'})"/>` : '').join('')}
    <line x1="0" x2="300" y1="${H}" y2="${H}" stroke="var(--rule)"/>${gs ? `<path d="M${gs.map((g, i) => `${i * w},${y(g)} L${(i + 1) * w},${y(g)}`).join(' L')}" fill="none" stroke="var(--mute)" stroke-dasharray="4 4"/>` : ''}
    ${last ? `<text x="305" y="${y(last) + 4}">${fmt(last)}</text>` : ''}<text x="0" y="128">${nice(wk[0]).replace(/^\w+,? /, '')}</text><text x="300" y="128" text-anchor="end">This week</text></svg>`;
}
function line(p, unit) {
  const ys = p.map(q => q[1]), lo = Math.min(...ys), hi = Math.max(...ys), r = hi - lo || 1, a = p[0][0], sp = gap(a, p[p.length - 1][0]) || 1;
  const X = d => 4 + gap(a, d) / sp * 290, Y = n => 110 - (n - lo) / r * 96;
  return `<svg viewBox="0 0 334 132" role="img" aria-label="From ${fmt(ys[0])} to ${fmt(ys[ys.length - 1])} ${unit}"><polyline fill="none" stroke="var(--line)" stroke-width="2.5" stroke-linejoin="round" points="${p.map(q => X(q[0]) + ',' + Y(q[1])).join(' ')}"/>
    <text x="301" y="${Y(hi) + 4}">${fmt(hi)}</text>${hi > lo ? `<text x="301" y="${Y(lo) + 4}">${fmt(lo)}</text>` : ''}<text x="0" y="128">${a.slice(0, 7)}</text><text x="294" y="128" text-anchor="end">${p[p.length - 1][0].slice(0, 7)}</text></svg>`;
}
function render() {
  const old = $('#ask'), typed = old?.value, focus = old && document.activeElement === old;
  $('#app').innerHTML = views[tab]();
  $('#tabs').innerHTML = ['today', 'goals', 'progress', 'data'].map(t => `<button data-a="tab" data-id="${t}" ${t === tab ? 'aria-current="page"' : ''}>${t[0].toUpperCase() + t.slice(1)}</button>`).join('');
  const a = $('#ask'); if (a && typed) a.value = typed; if (a && focus) a.focus({ preventScroll: true });
}
const commit = () => { save(); render(); };

/* ---- forms ---- */
function form(title, fields, onSave, onDelete) {
  const d = $('#sheet');
  d.innerHTML = `<form><h3>${esc(title)}</h3>${fields.map(f => `<label class="f">${esc(f.label)}<input name="${f.n}" type="${f.type || 'text'}" value="${esc(f.v)}" ${f.opt ? '' : 'required'} ${f.type === 'number' ? `inputmode="decimal" step="${f.step || 'any'}" min="${f.min ?? 0.1}" ${f.max ? `max="${f.max}"` : ''}` : 'maxlength="80"'} ${f.type === 'date' && f.max ? `max="${f.max}"` : ''}></label>`).join('')}
    <div class="btns"><button class="main">Save</button><button type="button" data-x="c">Cancel</button>${onDelete ? '<button type="button" class="bad" data-x="d">Delete</button>' : ''}</div></form>`;
  d.querySelector('form').onsubmit = e => { e.preventDefault(); const o = Object.fromEntries(new FormData(e.target)); d.close(); onSave(o); };
  d.querySelector('[data-x=c]').onclick = () => d.close();
  const del = d.querySelector('[data-x=d]');
  if (del) del.onclick = () => { if (del.dataset.sure) { d.close(); onDelete(); } else { del.dataset.sure = 1; del.textContent = 'Tap again to delete'; } };
  d.showModal();
}
const drop = (arr, x) => arr.splice(arr.indexOf(x), 1);

const acts = {
  tab: b => { tab = b.dataset.id; render(); scrollTo(0, 0); },
  habit: b => { const h = S.habits.find(x => x.id === b.dataset.id), d = b.dataset.d; h.days[d] ? delete h.days[d] : h.days[d] = 1; commit(); },
  log: b => { const t = S.targets.find(x => x.id === b.dataset.id);
    form(`Log ${t.name.toLowerCase()}`, [{ n: 'v', label: t.unit, type: 'number', v: t.id === 'gym' ? 1 : '' }, { n: 'date', label: 'Date', type: 'date', v: today(), max: today() }], o => {
      S.logs.push({ id: uid(), t: t.id, date: o.date, v: +o.v });
      const hit = t.id === 'run' ? tickDistances(+o.v, o.date) : [];
      commit(); toast(hit.length ? `Milestone: ${hit.join(', ')}` : 'Logged');
    }); },
  delLog: b => { const l = S.logs.find(x => x.id === b.dataset.id); if (l.gid) (S.hidden ??= []).push(l.gid); drop(S.logs, l); commit(); toast('Log deleted'); },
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
    form('Week of ' + nice(w), [{ n: 'km', label: 'Total km', type: 'number', v: c[0] }, { n: 'long', label: 'Long run km (optional)', type: 'number', opt: 1, v: c[1] || '' }], o => { S.plan[w] = [+o.km, +o.long || 0]; commit(); }); },
  editHabit: b => { const h = S.habits.find(x => x.id === b.dataset.id);
    form(h ? 'Edit habit' : 'New habit', [{ n: 'name', label: 'Habit', v: h?.name }, { n: 'freq', label: 'Days a week', type: 'number', step: 1, min: 1, max: 7, v: h?.freq || 7 }],
      o => { o.freq = +o.freq; h ? Object.assign(h, o) : S.habits.push({ id: uid(), days: {}, ...o }); commit(); }, h && (() => { drop(S.habits, h); commit(); })); },
  strong: () => pick('.csv,text/csv,text/plain', text => {
    const have = new Set(S.workouts.map(w => w.key)), all = parseStrong(text), fresh = all.filter(w => !have.has(w.key)), seen = new Set(all.map(w => w.key));
    S.workouts = S.workouts.filter(w => !seen.has(w.key)).concat(all); // refresh known workouts, add new ones
     commit(); toast(fresh.length ? `Imported ${fresh.length} workouts` : all.length ? 'Nothing new to import' : 'No workouts found in that file');
  }),
  backup: async () => {
    const name = `blue-line-backup-${today()}.json`, f = new File([JSON.stringify(S)], name, { type: 'application/json' });
    try {
      if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f] });
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
      S.backup = today(); commit();
    } catch (e) { if (e.name !== 'AbortError') toast('Backup failed. Try again.'); }
  },
  restore: () => pick('.json,application/json', text => {
    let o; try { o = JSON.parse(text); } catch { /* handled below */ }
    if (!o || o.v !== 1 || !['goals', 'targets', 'habits', 'logs', 'workouts'].every(k => Array.isArray(o[k]))) throw new Error('That file isn\'t a Blue Line backup.');
    const d = $('#sheet');
    d.innerHTML = `<h3>Replace everything in the app?</h3><p class="mute">The backup has ${o.logs.length} logs and ${o.workouts.length} workouts. What's in the app now will be lost.</p><div class="btns"><button class="main" id="yes">Replace</button><button id="no">Cancel</button></div>`;
    d.showModal(); $('#no').onclick = () => d.close();
    $('#yes').onclick = () => { S = { ...seed(), ...o }; delete G.last; saveG(); d.close(); commit(); toast('Backup restored'); };
  })
};
function pick(accept, fn) {
  const f = $('#file'); f.value = ''; f.accept = accept;
  f.onchange = async () => { if (!f.files[0]) return; try { fn(await f.files[0].text()); } catch (e) { toast(e.message); } };
  f.click();
}
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) acts[b.dataset.a](b); });
document.addEventListener('submit', e => { if (e.target.id !== 'askf') return; e.preventDefault(); const i = $('#ask'), q = i.value.trim(); i.value = ''; ask(q); });
document.addEventListener('change', e => { if (e.target.id === 'lift') { lift = e.target.value; render(); } });
let shown = today();
document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (shown !== today()) { shown = today(); if (!$('#sheet').open) render(); } sync(); });

save(); render(); sync();
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
