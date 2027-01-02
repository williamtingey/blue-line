'use strict';
/* Workout logger. S.active is the workout on screen:
   { mode: 'live' | 'edit' | 'routine', id, start, name, note, ex: [{ id, n, note, rest, link, sets: [{ k, r, t, done }] }] }
   Finished workouts go to S.workouts as { key, date, name, dur, note, full, ex, app: 1 }. */
const EXERCISES = ('Ab Wheel|Arnold Press (Dumbbell)|Back Extension|Bench Press (Barbell)|Bench Press (Dumbbell)|Bench Press (Smith Machine)|Bench Press - Close Grip (Barbell)|Bent Over Row (Barbell)|Bent Over Row (Dumbbell)|Bicep Curl (Barbell)|Bicep Curl (Cable)|Bicep Curl (Dumbbell)|Bulgarian Split Squat|Cable Crunch|Calf Press on Leg Press|Chest Dip|Chest Dip (Assisted)|Chest Fly (Cable)|Chest Fly (Dumbbell)|Chest Press (Machine)|Chin Up|Chin Up (Assisted)|Clean (Barbell)|Concentration Curl (Dumbbell)|Crunch|Crunch (Machine)|Deadlift (Barbell)|Deadlift (Trap Bar)|Decline Bench Press (Barbell)|Face Pull (Cable)|Front Raise (Dumbbell)|Front Squat (Barbell)|Glute Bridge|Goblet Squat (Dumbbell)|Good Morning (Barbell)|Hack Squat|Hammer Curl (Cable)|Hammer Curl (Dumbbell)|Hanging Leg Raise|Hip Abductor (Machine)|Hip Adductor (Machine)|Hip Thrust (Barbell)|Incline Bench Press (Barbell)|Incline Bench Press (Dumbbell)|Incline Curl (Dumbbell)|Lat Pulldown (Cable)|Lat Pulldown (Machine)|Lateral Raise (Cable)|Lateral Raise (Dumbbell)|Leg Extension (Machine)|Leg Press|Lunge (Dumbbell)|Lying Leg Curl (Machine)|Muscle Up|Overhead Press (Barbell)|Overhead Press (Dumbbell)|Pec Deck (Machine)|Preacher Curl (Barbell)|Pull Up|Pull Up (Assisted)|Pullover (Dumbbell)|Push Press|Push Up|Rear Delt Fly|Reverse Fly (Machine)|Romanian Deadlift (Barbell)|Romanian Deadlift (Dumbbell)|Russian Twist|Seated Calf Raise (Machine)|Seated Leg Curl (Machine)|Seated Row (Cable)|Seated Row (Machine)|Shoulder Press (Machine)|Shrug (Barbell)|Shrug (Dumbbell)|Single Leg Press|Skullcrusher (Barbell)|Split Squat (Dumbbell)|Squat (Barbell)|Squat (Smith Machine)|Standing Calf Raise (Machine)|Step Up|Straight Arm Pulldown (Cable)|Sumo Deadlift (Barbell)|T Bar Row|Tricep Extension (Cable)|Tricep Extension (Dumbbell)|Tricep Extension (Rope)|Tricep Pushdown (Cable)|Upright Row (Barbell)|Wide Pull Up').split('|');
const assisted = n => /assisted/i.test(n);
const fullOf = w => w.full || Object.entries(w.ex).map(([n, s]) => [n, [s.slice(0, 2)]]);
const byNewest = () => [...S.workouts].sort((a, b) => a.key < b.key ? 1 : -1);
const exOf = (w, n) => fullOf(w).find(x => x[0] === n);
const lastSets = (n, skip) => { const w = byNewest().find(w => w.key !== skip && exOf(w, n)); return w ? exOf(w, n)[1] : []; };
const working = sets => sets.filter(s => s[2] !== 'W');
const setText = (n, s) => assisted(n) ? `${s[1]} reps, ${fmt(s[0])} kg help` : s[0] ? `${fmt(s[0])} kg x ${s[1]}` : `${s[1]} reps`;
const e1rm = (k, r) => r === 1 ? k : k * (1 + r / 30);
const mmss = s => `${Math.floor(s / 60)}:${String(Math.max(0, s % 60)).padStart(2, '0')}`;
const hhmm = s => s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor(s % 3600 / 60)}m` : `${Math.floor(s / 60)} min`;
const newSet = t => ({ k: '', r: '', t: t || '', done: 0 });
const newEx = (n, sets, extra) => ({ id: uid(), n, note: '', rest: S.rest?.[n] ?? 90, sets: sets || (working(lastSets(n)).length ? working(lastSets(n)).map(() => newSet()) : [newSet(), newSet(), newSet()]), ...extra });
const A = () => S.active;
const exAt = b => A().ex[+b.closest('[data-ex]').dataset.ex];

/* the matching set from last time: warm-ups line up with warm-ups, the rest in order */
function prevFor(x, i) {
  const w = x.sets[i].t === 'W', p = lastSets(x.n, A()?.key).filter(s => (s[2] === 'W') === w), at = x.sets.slice(0, i).filter(s => (s.t === 'W') === w).length;
  return p[at] || null;
}
/* personal bests for an exercise, ignoring one workout */
function bests(n, skip) {
  const b = { k: 0, e: 0, r: 0, help: Infinity };
  for (const w of S.workouts) { if (w.key === skip) continue; const x = exOf(w, n); if (x) for (const s of working(x[1])) { b.k = Math.max(b.k, s[0]); b.e = Math.max(b.e, e1rm(s[0], s[1])); if (!s[0]) b.r = Math.max(b.r, s[1]); b.help = Math.min(b.help, s[0]); b.any = 1; } }
  return b;
}
function prOf(n, s, skip) {
  const b = bests(n, skip); if (!b.any || s[2] === 'W') return '';
  if (assisted(n)) return s[0] < b.help ? 'Least help yet' : '';
  if (!s[0]) return !b.k && s[1] > b.r ? 'Most reps yet' : '';
  return s[0] > b.k ? 'Heaviest yet' : e1rm(s[0], s[1]) > b.e + 0.05 ? 'Best set yet' : '';
}
function nudge(n) { // a plain progression rule: every working set at 10+ reps on one weight means try more
  const s = working(lastSets(n, A()?.key)); if (s.length < 2) return '';
  if (assisted(n)) return s.every(x => x[1] >= 10) ? 'You got 10 or more on every set last time. Try a little less help.' : '';
  return s[0][0] && s.every(x => x[1] >= 10 && x[0] === s[0][0]) ? 'You got 10 or more on every set last time. Try a bit more weight.' : '';
}

/* ---- starting ---- */
function begin(name, ex, extra) {
  if (A()) { toast(A().mode === 'live' ? 'You already have a workout going' : 'Finish editing first'); tab = 'gym'; render(); return; }
  S.active = { mode: 'live', start: Date.now(), name, note: '', ex, ...extra }; tab = 'gym'; wake(); commit(); scrollTo(0, 0);
}
const fromWorkout = w => fullOf(w).map(([n, sets]) => newEx(n, sets.map(s => newSet(s[2] === 'W' ? 'W' : ''))));
const fromRoutine = r => r.ex.map(x => newEx(x.n, x.sets.map(t => newSet(t)), { rest: x.rest, note: x.note || '', link: x.link }));
const lastOf = g => byNewest().find(w => Coach.workoutGroup(w.ex) === g);
const dayName = g => g === 'Legs' ? 'Leg day' : g + ' day';

/* ---- keep the screen on, count rest, beep ---- */
let lock = null, audio = null;
async function wake() { try { if (A()?.mode === 'live' && !document.hidden && !lock) { lock = await navigator.wakeLock.request('screen'); lock.onrelease = () => { lock = null; }; } } catch { /* not supported */ } }
function beep() {
  try { navigator.vibrate?.([200, 100, 200]); } catch { /* no vibration */ }
  if (!audio) return;
  for (let i = 0; i < 3; i++) { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.25; o.frequency.value = 880; g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.2); }
}
// What comes after this rest, for the notification.
function nextSet() {
  const a = A(); if (!a) return ''; const from = Math.max(0, a.ex.findLastIndex?.(x => x.sets.some(s => s.done)) ?? 0), order = [...a.ex.slice(from), ...a.ex.slice(0, from)];
  for (const x of order) { const i = x.sets.findIndex(s => !s.done); if (i < 0) continue; const s = x.sets[i], p = prevFor(x, i), k = s.k !== '' ? num(s.k) : p?.[0], r = s.r !== '' ? num(s.r) : p?.[1]; return `Next: ${x.n.replace(/ \(.*/, '')}, set ${i + 1}${r ? `, ${k ? `${fmt2(k)} kg x ` : ''}${r}${k ? '' : ' reps'}` : ''}`; }
  return 'That was your last set.';
}
function dock() {
  const d = $('#dock'), a = A(); if (!d) return; restWatch();
  if (!a || a.mode !== 'live') { d.innerHTML = ''; d.hidden = true; document.body.classList.remove('docked'); return; }
  const left = a.restEnd ? Math.ceil((a.restEnd - Date.now()) / 1000) : 0, kind = left > 0 ? 'rest' : tab === 'gym' ? '' : 'bar';
  if (a.restEnd && left <= 0) { if (left > -3) { beep(); toast('Rest over'); } delete a.restEnd; save(); }
  if (d.dataset.kind !== kind || d.hidden === !!kind) {
    d.dataset.kind = kind; d.hidden = !kind; document.body.classList.toggle('docked', !!kind);
    d.innerHTML = kind === 'rest' ? `<i id="rbar"></i><button data-a="restAdd" data-v="-15" aria-label="15 seconds less">-15</button><button data-a="tab" data-id="gym" class="num" id="rleft" aria-label="Rest time left"></button><button data-a="restAdd" data-v="15" aria-label="15 seconds more">+15</button><button data-a="restSkip">Skip</button>`
      : kind ? `<button data-a="tab" data-id="gym" class="go num"><span>${esc(a.name)}</span><span id="wtime2"></span></button>` : '';
  }
  const t = mmss(Math.floor((Date.now() - a.start) / 1000)); for (const id of ['wtime', 'wtime2']) { const e = document.getElementById(id); if (e) e.textContent = t; }
  if (kind === 'rest') { $('#rleft').textContent = mmss(left); $('#rbar').style.width = Math.min(100, left / (a.restLen || 90) * 100) + '%'; }
}
setInterval(dock, 500);

/* ---- screens ---- */
function gymView() {
  if (A()) return logView();
  const { ready } = todayCall(), pick = todayCall().gym, hist = byNewest(), groups = ['Push', 'Pull', 'Legs'].filter(lastOf);
  const g = pick?.group || groups.sort((a, b) => lastOf(a).key < lastOf(b).key ? -1 : 1)[0], done = gymToday();
  let h = trainTop('gym');
  if (g) h += `<section class="gym"><p style="font-weight:600">${done ? 'Next time' : ready.level === 'tired' ? 'You look tired, so this can wait' : 'Up next'}</p><h2>${dayName(g)}</h2><p style="margin:8px 0 18px;font-weight:500">${Object.keys(lastOf(g).ex).slice(0, 4).map(esc).join(', ')}</p><button data-a="startGroup" data-g="${g}">Start ${dayName(g).toLowerCase()}</button></section>`;
  h += `<div class="btns" style="margin:0 0 6px"><button class="main" data-a="startEmpty">Start empty workout</button></div>`;
  h += ptCard() + `<h2>Routines</h2>` + (S.routines || []).map(r => `<div class="card"><div class="row"><div><h3>${esc(r.name)}</h3><p class="mute">${esc(r.ex.map(x => x.n).join(', ')) || 'No exercises yet'}</p></div><button data-a="startRoutine" data-id="${r.id}">Start</button></div><button class="text" data-a="editRoutine" data-id="${r.id}">Edit</button></div>`).join('') + `<button data-a="newRoutine">New routine</button>`;
  h += `<h2>History</h2>` + (hist.length ? `<section class="card">${hist.slice(0, shownHist).map(w => `<button class="past item" data-a="past" data-k="${esc(w.key)}"><span><b>${esc(titleOf(w))}</b><br><span class="mute num">${nice(w.date)} ${w.date.slice(0, 4)}${w.dur ? ', ' + hhmm(w.dur) : ''}</span></span><span class="mute">${fullOf(w).length} exercises</span></button>`).join('')}${hist.length > shownHist ? `<button class="text" data-a="moreHist">Show more</button>` : ''}</section>` : `<p class="mute">Your workouts will show here. You can import your Strong history in Settings.</p>`);
  return h;
}
/* ---- the PT: facts from your sets, then the AI's take on them ---- */
let reviewing = false;
const ptFacts = () => Coach.review(S.workouts.map(w => ({ date: w.date, full: fullOf(w) })), d => gap(d, today()), S.goals.some(g => /marathon|run/i.test(g.name) && g.date >= today()));
function ptCard() {
  if (S.workouts.length < 3) return '';
  const r = ptFacts(), top = Math.max(10, ...Object.values(r.sets)), part = S.workouts.some(w => !w.full && gap(w.date, today()) < 140), fresh = S.pt && gap(S.pt.date, today()) < 14;
  return `<h2>Your focus</h2><section class="card">${part ? '<p class="tip" style="margin-bottom:14px">Import your Strong file again in Settings. Without every set, these counts are too low.</p>' : ''}
    ${r.focus.length ? r.focus.map(([t, d], i) => `<div class="focus"><b>${i + 1}</b><div><h3>${esc(t)}</h3><p class="mute num">${esc(d)}</p></div></div>`).join('') : '<p>Nothing stands out. Keep doing what you\'re doing.</p>'}
    ${r.up.length ? `<p class="num" style="margin-top:14px"><b>Going up:</b> ${esc(r.up.join('. '))}</p>` : ''}
    <details><summary>Sets a week by muscle</summary><p class="mute" style="margin-bottom:8px">Average over the last 4 weeks, warm-ups left out.</p>${Object.entries(r.sets).map(([m, n]) => `<div class="mus num"><span>${m}</span><i><u style="width:${n / top * 100}%"></u></i><span>${fmt(n)}</span></div>`).join('')}</details>
    ${fresh ? `<div class="note"><p class="mute">Coach, ${nice(S.pt.date)}</p><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(S.pt.text)}</p></div>` : ''}
    ${G.url ? `<div class="btns"><button class="main" data-a="pt" ${reviewing ? 'disabled' : ''}>${reviewing ? 'Looking at your training' : fresh ? 'Review again' : 'Get a review'}</button><button data-a="ptAsk">Ask a question</button></div>` : ''}</section>`;
}
async function ptReview() {
  if (reviewing) return; reviewing = true; render();
  try { S.pt = { date: today(), text: (await call('/coach', { facts: facts(true), question: 'Act as my personal trainer and review my gym training from gym_review, my routines and recent sessions. In under 130 words: what is going well, the one or two things to focus on over the next two weeks, and exactly what to change, naming exercises I already do with sets and reps. Fit it around my running. Plans for later weeks are fine, but today\'s call still stands.' })).text }; save(); }
  catch (e) { toast(e instanceof TypeError ? 'Couldn\'t reach the coach. Check your connection.' : e.message); }
  reviewing = false; bg();
}
let shownHist = 8;
const titleOf = w => w.name && !/^(early morning|morning|midday|afternoon|evening|night|late night) workout$/i.test(w.name.trim()) ? w.name : Coach.workoutGroup(w.ex) ? dayName(Coach.workoutGroup(w.ex)) : w.name || 'Workout';

function logView() {
  const a = A(), live = a.mode === 'live', plan = a.mode === 'routine';
  let h = `<div class="logtop"><div class="row"><div>${live ? `<p class="num mute" id="wtime" aria-label="Time so far">${mmss(Math.floor((Date.now() - a.start) / 1000))}</p>` : `<p class="mute">${plan ? 'Routine' : 'Editing ' + nice(a.date)}</p>`}</div><button class="main" data-a="finish">${live ? 'Finish' : 'Save'}</button></div></div>
    <input class="title" id="wname" value="${esc(a.name)}" maxlength="60" aria-label="${plan ? 'Routine' : 'Workout'} name">`;
  h += a.ex.map((x, i) => {
    const help = assisted(x.n), tip = live ? nudge(x.n) : '', linked = x.link || a.ex[i - 1]?.link; let num = 0;
    return `<section class="card lift ${linked ? 'linked' : ''}" data-ex="${i}">${linked ? `<p class="mute" style="font-weight:600">Superset</p>` : ''}<div class="row"><button class="name" data-a="exHist">${esc(x.n)}</button>${a.ex.length > 1 ? `<button class="icon ogrip" data-a="exMenu" aria-label="Drag to move ${esc(x.n)}, or tap for options">${icon('grip')}</button>` : ''}<button class="icon" data-a="exMenu" aria-label="Options for ${esc(x.n)}"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12v.1M12 12v.1M19 12v.1" stroke-width="3.6"/></svg></button></div>
      ${x.note ? `<p class="mute" style="margin-bottom:6px;overflow-wrap:anywhere">${esc(x.note)}</p>` : ''}${tip ? `<p class="tip">${tip}</p>` : ''}
      <div class="sets ${plan ? 'plan' : ''}" role="group" aria-label="Sets for ${esc(x.n)}"><div class="sh"><span>Set</span><span>Last time</span>${plan ? '' : `<span>${help ? 'kg help' : 'kg'}</span><span>Reps</span><span></span>`}</div>
      ${x.sets.map((s, j) => { const p = prevFor(x, j), lab = s.t || ++num; if (s.t && s.t !== 'W') num++;
        return `<div class="sr ${s.done ? 'done' : ''}" data-set="${j}"><button class="sn t${s.t}" data-a="setMenu" aria-label="Set ${lab} options">${lab}</button><span class="num mute">${p ? (p[0] ? `${fmt(p[0])} x ${p[1]}` : `${p[1]} reps`) : 'None'}</span>${plan ? '' : `<input id="k${x.id}-${j}" data-f="k" inputmode="decimal" autocomplete="off" value="${esc(s.k)}" placeholder="${p ? fmt(p[0]) : ''}" aria-label="${help ? 'Assistance' : 'Weight'}, set ${lab}"><input id="r${x.id}-${j}" data-f="r" inputmode="numeric" autocomplete="off" value="${esc(s.r)}" placeholder="${p ? p[1] : ''}" aria-label="Reps, set ${lab}"><button class="tick" data-a="tick" aria-pressed="${!!s.done}" aria-label="Set ${lab} done"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>`}</div>${s.pr ? `<p class="pr">${s.pr}</p>` : ''}`; }).join('')}</div>
      <button class="wide" data-a="addSet">Add set</button></section>`;
  }).join('');
  if (live && a.ex.length && G.url && canPush() && !restOn() && G.restOn !== 0) h += `<div class="card"><p>Get a buzz when your rest ends, even with your phone locked.</p><div class="btns"><button class="main" data-a="restOn">Turn on</button><button class="text" data-a="restOff">No thanks</button></div></div>`;
  if (!a.ex.length) h += `<p class="mute" style="margin:0 6px 16px">Add your first exercise to get going.</p>`;
  h += `<button class="wide main" data-a="addEx">Add exercise</button>`;
  if (!plan) h += `<label class="f">Workout note<input id="wnote" value="${esc(a.note)}" maxlength="300"></label>`;
  return h + `<button class="wide bad" style="margin-top:22px;border:0" data-a="cancelLog">${live ? 'Discard workout' : plan && a.id ? 'Delete routine' : 'Cancel'}</button>`;
}

/* ---- sheets ---- */
function sheet(html) { const d = $('#sheet'); d.innerHTML = html; if (!d.open) d.showModal(); d.scrollTop = 0; return d; }
function menu(title, items) { // [[label, fn, bad?]]
  const d = sheet(`<h3>${esc(title)}</h3><div class="menu">${items.map((x, i) => `<button data-i="${i}" class="${x[2] ? 'bad' : ''}">${esc(x[0])}</button>`).join('')}<button data-i="x">Close</button></div>`);
  d.querySelectorAll('.menu button').forEach(b => b.onclick = () => { d.close(); items[b.dataset.i]?.[1](); });
}
function pickExercise(title, done) {
  const count = {}; S.workouts.forEach(w => fullOf(w).forEach(([n]) => { count[n] = (count[n] || 0) + 1; }));
  const all = [...new Set([...Object.keys(count).sort((a, b) => count[b] - count[a]), ...EXERCISES, ...(S.custom || [])])];
  const d = sheet(`<h3>${esc(title)}</h3><label class="f">Search or type a new one<input id="q" autocomplete="off" maxlength="60"></label><div class="picks" id="picks"></div><div class="btns"><button data-x>Cancel</button></div>`);
  const show = () => {
    const q = $('#q').value.trim(), words = q.toLowerCase().split(/\s+/).filter(Boolean), hit = all.filter(n => words.every(w => n.toLowerCase().includes(w))).slice(0, 60);
    $('#picks').innerHTML = hit.map(n => `<button data-n="${esc(n)}">${esc(n)}${count[n] ? `<span class="mute num">${count[n]}</span>` : ''}</button>`).join('') + (q && !all.some(n => n.toLowerCase() === q.toLowerCase()) ? `<button data-new>Create "${esc(q)}"</button>` : '');
  };
  $('#q').oninput = show; show(); d.querySelector('[data-x]').onclick = () => d.close();
  $('#picks').onclick = e => { const b = e.target.closest('button'); if (!b) return; let n = b.dataset.n; if (!n) { n = $('#q').value.trim(); (S.custom ??= []).push(n); } d.close(); done(n); };
}
function showPast(w) {
  const vol = fullOf(w).reduce((a, [n, s]) => a + (assisted(n) ? 0 : working(s).reduce((b, x) => b + x[0] * x[1], 0)), 0);
  const d = sheet(`<h3 style="font-size:1.5rem">${esc(titleOf(w))}</h3><p class="mute num">${nice(w.date)} ${w.date.slice(0, 4)}${w.dur ? ', ' + hhmm(w.dur) : ''}${w.full && vol ? `, ${big(vol)} kg lifted` : ''}</p>${w.note ? `<p style="margin-top:10px;overflow-wrap:anywhere">${esc(w.note)}</p>` : ''}
    ${fullOf(w).map(([n, sets, note]) => `<div style="margin-top:16px"><b>${esc(n)}</b>${note ? `<p class="mute">${esc(note)}</p>` : ''}${sets.map(s => `<p class="num">${s[2] ? { W: 'Warm-up: ', D: 'Drop set: ', F: 'To failure: ' }[s[2]] : ''}${setText(n, s)}</p>`).join('')}</div>`).join('')}${w.full ? '' : '<p class="mute" style="margin-top:14px">Only best sets are saved. Import your Strong file again to get every set.</p>'}
    <div class="btns"><button class="main" data-d="again">Do it again</button><button data-d="routine">Save as routine</button><button data-d="edit">Edit</button><button class="bad" data-d="del">Delete</button><button data-d="x">Close</button></div>`);
  const go = { again: () => begin(titleOf(w), fromWorkout(w)), routine: () => saveRoutine(titleOf(w), fromWorkout(w)),
    edit: () => begin(titleOf(w), fullOf(w).map(([n, sets, note]) => newEx(n, sets.map(s => ({ k: String(s[0]), r: String(s[1]), t: s[2] || '', done: 1 })), { note: note || '' })), { mode: 'edit', key: w.key, date: w.date, dur: w.dur, note: w.note || '', app: w.app }),
    del: b => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Tap again to delete'; return true; } S.workouts = S.workouts.filter(x => x.key !== w.key); (S.hideW ??= []).push(w.key); commit(); toast('Workout deleted'); } };
  d.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { if (b.dataset.d === 'del') { if (!go.del(b)) d.close(); return; } d.close(); go[b.dataset.d]?.(); });
}
function saveRoutine(name, ex) { (S.routines ??= []).push({ id: uid(), name, ex: ex.map(x => ({ n: x.n, rest: x.rest, note: x.note, link: x.link, sets: x.sets.map(s => s.t) })) }); commit(); toast('Routine saved'); }
function exHistory(n) {
  const ws = byNewest().filter(w => w.key !== A()?.key && exOf(w, n)), b = bests(n, A()?.key);
  const top = !b.any ? '' : assisted(n) ? `Least help: ${fmt(b.help)} kg` : b.k ? `Heaviest ${fmt(b.k)} kg. Estimated 1-rep max ${fmt(b.e)} kg.` : `Most reps: ${b.r}`;
  const d = sheet(`<h3 style="font-size:1.4rem">${esc(n)}</h3><p class="mute num">${top || 'No history yet'}</p>${ws.slice(0, 10).map(w => `<div style="margin-top:14px"><b class="num">${nice(w.date)} ${w.date.slice(0, 4)}</b><p class="num">${exOf(w, n)[1].map(s => (s[2] === 'W' ? 'warm-up ' : '') + setText(n, s)).join('<br>')}</p></div>`).join('')}<div class="btns"><button data-x>Close</button></div>`);
  d.querySelector('[data-x]').onclick = () => d.close();
}
function plates(n, start) {
  const bar = S.bar || 20, d = sheet(`<h3>Plates each side</h3><div class="row" style="align-items:end"><label class="f" style="flex:1">Total, kg<input id="pk" type="number" inputmode="decimal" step="any" value="${esc(start)}"></label><label class="f" style="flex:1">Bar, kg<input id="pb" type="number" inputmode="decimal" step="any" value="${bar}"></label></div><p id="pout" class="num" style="font:700 1.5rem/1.3 var(--head);margin:18px 0 4px" aria-live="polite"></p><div class="btns"><button data-x>Close</button></div>`);
  const calc = () => { const b = +$('#pb').value || 0; let left = (+$('#pk').value - b) / 2; const out = []; if (b > 0) S.bar = b; if (!(left > 0)) { $('#pout').textContent = 'Just the bar'; return; } for (const p of [25, 20, 15, 10, 5, 2.5, 1.25]) while (left >= p - 1e-9) { out.push(p); left -= p; } $('#pout').textContent = (out.join(' + ') || 'None') + (left > 0.01 ? `, ${fmt(left * 2)} kg short` : ''); };
  $('#pk').oninput = $('#pb').oninput = calc; calc(); d.querySelector('[data-x]').onclick = () => { save(); d.close(); };
}
const roundKg = k => Math.round(k / 2.5) * 2.5;
function warmups(x) {
  const s = x.sets.find(s => s.t !== 'W'), i = x.sets.indexOf(s), k = +String(s?.k).replace(',', '.') || (i >= 0 && prevFor(x, i)?.[0]) || 0;
  if (!k || assisted(x.n)) { toast('Enter a weight on your first set, then try again'); return; }
  const bar = /barbell/i.test(x.n) ? [{ k: String(S.bar || 20), r: '10', t: 'W', done: 0 }] : [], ws = [[.5, 8], [.7, 5], [.85, 2]].map(([p, r]) => ({ k: String(roundKg(k * p)), r: String(r), t: 'W', done: 0 })).filter(w => +w.k > (bar.length ? S.bar || 20 : 0));
  x.sets = [...bar, ...ws, ...x.sets.filter(s => s.t !== 'W')]; commit();
}

/* ---- finishing ---- */
function finish() {
  const a = A(); if (!a.name.trim()) a.name = 'Workout';
  if (a.mode === 'routine') {
    if (!a.ex.length) { toast('Add an exercise first'); return; }
    const r = { id: a.id || uid(), name: a.name, ex: a.ex.map(x => ({ n: x.n, rest: x.rest, note: x.note, link: x.link, sets: x.sets.map(s => s.t) })) }, i = (S.routines ??= []).findIndex(y => y.id === r.id);
    i < 0 ? S.routines.push(r) : S.routines[i] = r; delete S.active; commit(); toast('Routine saved'); scrollTo(0, 0); return;
  }
  const open = a.ex.flatMap(x => x.sets).filter(s => !s.done).length, ticked = a.ex.flatMap(x => x.sets).length - open;
  if (!ticked) { toast('Tick off at least one set first'); return; }
  if (open && a.mode === 'live') { menu(`${open} ${open === 1 ? 'set isn\'t' : 'sets aren\'t'} ticked`, [['Finish without ' + (open === 1 ? 'it' : 'them'), done], ['Keep going', () => {}]]); return; }
  done();
}
function done() {
  const a = A(), full = a.ex.map(x => [x.n, x.sets.filter(s => s.done).map(s => [num(s.k), Math.round(num(s.r)), ...(s.t ? [s.t] : [])]), ...(x.note ? [x.note] : [])]).filter(x => x[1].length);
  const at = new Date(a.start || Date.now()), key = a.key || `${iso(at)} ${at.toTimeString().slice(0, 8)}`;
  const merged = []; for (const x of full) { const m = merged.find(y => y[0] === x[0]); m ? m[1].push(...x[1]) : merged.push(x); } // same exercise twice becomes one entry
  const w = { key, date: a.date || iso(at), name: a.name.trim(), note: a.note, full: merged, ex: bestSets(merged), dur: a.mode === 'edit' ? a.dur : Math.max(60, Math.round(((a.last || Date.now()) - a.start) / 1000)), ...(a.mode === 'live' || a.app ? { app: 1 } : {}) };
  const prs = a.mode === 'live' ? merged.map(([n, s]) => [n, working(s).map(x => [prOf(n, x), x]).filter(x => x[0]).pop()]).filter(x => x[1]) : [];
  S.workouts = S.workouts.filter(x => x.key !== key); S.workouts.push(w);
  S.logs = S.logs.filter(l => !(l.t === 'gym' && l.date === w.date)); // replaces a quick "done" for the day
  const was = a.mode; delete S.active; lock?.release?.(); commit(); scrollTo(0, 0);
  if (was !== 'live') { toast('Saved'); return; }
  const vol = merged.reduce((t, [n, s]) => t + (assisted(n) ? 0 : working(s).reduce((b, x) => b + x[0] * x[1], 0)), 0), late = !S.backup || gap(S.backup, today()) >= 14;
  const d = sheet(`<h3 style="font-size:1.8rem">Nice work</h3><dl class="stats num"><div><dt>Time</dt><dd>${hhmm(w.dur)}</dd></div><div><dt>Sets</dt><dd>${merged.reduce((t, x) => t + working(x[1]).length, 0)}</dd></div><div><dt>Lifted</dt><dd>${big(vol)} kg</dd></div></dl>
    ${prs.length ? `<div class="prs"><b>${prs.length === 1 ? 'New personal best' : prs.length + ' personal bests'}</b>${prs.map(([n, [t, s]]) => `<p>${esc(n)}: ${setText(n, s)}</p>`).join('')}</div>` : ''}
    ${late ? `<p class="mute" style="margin-top:16px">${S.backup ? 'Your last backup was ' + nice(S.backup) + '.' : 'You haven\'t made a backup yet.'} Your workouts are only on this phone.</p>` : ''}
    <div class="btns"><button class="main" data-d="x">Done</button><button data-d="r">Save as routine</button>${late ? '<button data-d="b">Save backup</button>' : ''}</div>`);
  d.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { d.close(); if (b.dataset.d === 'r') saveRoutine(w.name, fromWorkout(w)); if (b.dataset.d === 'b') acts.backup(); });
}
const num = v => parseFloat(String(v).replace(',', '.')) || 0;

const gymActs = {
  startGroup: b => begin(dayName(b.dataset.g), fromWorkout(lastOf(b.dataset.g))),
  startEmpty: () => begin('Workout', []),
  startRoutine: b => { const r = S.routines.find(x => x.id === b.dataset.id); begin(r.name, fromRoutine(r)); },
  newRoutine: () => begin('New routine', [], { mode: 'routine' }),
  editRoutine: b => { const r = S.routines.find(x => x.id === b.dataset.id); begin(r.name, fromRoutine(r), { mode: 'routine', id: r.id }); },
  moreHist: () => { shownHist += 20; render(); },
  past: b => showPast(S.workouts.find(w => w.key === b.dataset.k)),
  pt: ptReview, ptAsk: () => { tab = 'coach'; render(); scrollTo(0, 0); $('#ask')?.focus(); },
  finish, exHist: b => exHistory(exAt(b).n),
  addSet: b => { const x = exAt(b), l = x.sets[x.sets.length - 1]; const n = newSet(l?.t === 'W' ? 'W' : ''); if (l && l.t === n.t && A().mode !== 'routine') n.k = l.k; x.sets.push(n); commit(); },
  addEx: () => pickExercise('Add exercise', n => { A().ex.push(newEx(n)); commit(); scrollTo({ top: document.body.scrollHeight }); }),
  tick: b => {
    const a = A(), x = exAt(b), i = +b.closest('[data-set]').dataset.set, s = x.sets[i];
    if (s.done) { s.done = 0; delete s.pr; commit(); return; }
    const p = prevFor(x, i); if (s.k === '' && p) s.k = fmt2(p[0]); if (s.r === '' && p) s.r = String(p[1]);
    if (!(num(s.r) >= 1 && num(s.r) <= 999)) { toast('Add your reps first'); document.getElementById(`r${x.id}-${i}`)?.focus(); return; }
    if (num(s.k) < 0 || num(s.k) > 1500) { toast('Check the weight'); return; }
    s.done = 1; s.pr = a.mode === 'live' ? prOf(x.n, [num(s.k), num(s.r), s.t]) : '';
    if (a.mode === 'live') {
      a.last = Date.now(); try { audio ??= new AudioContext(); audio.resume(); } catch { /* no sound */ }
      if (x.rest && !x.link) { a.restLen = x.rest; a.restEnd = Date.now() + x.rest * 1000; } wake(); // supersets rest after the last one
    }
    document.activeElement?.blur?.(); commit(); dock();
  },
  restAdd: b => { const a = A(); if (!a?.restEnd) return; a.restEnd += b.dataset.v * 1000; a.restLen = Math.max(a.restLen, Math.ceil((a.restEnd - Date.now()) / 1000)); if (a.restEnd <= Date.now()) delete a.restEnd; save(); dock(); },
  restSkip: () => { delete A()?.restEnd; save(); dock(); },
  setMenu: b => {
    const x = exAt(b), i = +b.closest('[data-set]').dataset.set, s = x.sets[i], type = t => () => { s.t = t; delete s.pr; commit(); };
    menu('Set type', [['Normal set', type('')], ['Warm-up', type('W')], ['Drop set', type('D')], ['To failure', type('F')], ['Remove set', () => { x.sets.splice(i, 1); if (!x.sets.length) x.sets.push(newSet()); commit(); }, 1]]);
  },
  exMenu: b => {
    const a = A(), x = exAt(b), i = a.ex.indexOf(x), move = d => () => moveEx(i, d);
    menu(x.n, [
      ['Rest time: ' + (x.rest ? mmss(x.rest) : 'off'), () => form('Rest between sets', [{ n: 's', label: 'Seconds. 0 turns it off', type: 'number', step: 1, min: 0, max: 900, v: x.rest }], o => { x.rest = +o.s; (S.rest ??= {})[x.n] = x.rest; commit(); })],
      [x.note ? 'Edit note' : 'Add note', () => form('Note', [{ n: 't', label: x.n, v: x.note, opt: 1 }], o => { x.note = o.t.trim(); commit(); })],
      ...(a.mode === 'routine' ? [] : [['Add warm-up sets', () => warmups(x)], ['Plate calculator', () => plates(x.n, x.sets.find(s => s.t !== 'W')?.k || prevFor(x, 0)?.[0] || '')]]),
      ...(i < a.ex.length - 1 ? [[x.link ? 'Undo superset' : 'Superset with the next one', () => { x.link = x.link ? 0 : 1; commit(); }]] : []),
      ...(i ? [['Move up', move(-1)]] : []), ...(i < a.ex.length - 1 ? [['Move down', move(1)]] : []),
      ['Swap for another', () => pickExercise('Swap ' + x.n, n => { x.n = n; x.rest = S.rest?.[n] ?? x.rest; x.sets.forEach(s => { if (!s.done) { s.k = ''; s.r = ''; } delete s.pr; }); commit(); })],
      ['Remove exercise', () => { a.ex.splice(i, 1); if (a.ex[i - 1]?.link && i === a.ex.length) a.ex[i - 1].link = 0; commit(); }, 1]]);
  },
  cancelLog: b => {
    const a = A(); if (a.ex.length && a.mode !== 'edit' && !b.dataset.sure) { b.dataset.sure = 1; b.textContent = a.mode === 'live' ? 'Tap again to discard' : a.id ? 'Tap again to delete' : 'Tap again to cancel'; return; }
    if (a.mode === 'routine' && a.id) S.routines = S.routines.filter(r => r.id !== a.id);
    delete S.active; lock?.release?.(); commit(); scrollTo(0, 0);
  },
  csv: () => share(`blue-line-workouts-${today()}.csv`, toCSV(S.workouts), 'text/csv')
};
const fmt2 = n => String(Math.round(n * 100) / 100);
// typing saves straight away without redrawing, so the keyboard stays put
document.addEventListener('input', e => {
  const t = e.target, a = S?.active; if (!a) return;
  if (t.id === 'wname') a.name = t.value; else if (t.id === 'wnote') a.note = t.value;
  else if (t.dataset.f) { const x = exAt(t), i = +t.closest('[data-set]').dataset.set, s = x.sets[i]; s[t.dataset.f] = t.value;
    if (t.dataset.f === 'k') x.sets.forEach((o, j) => { if (j > i && !o.done && o.t === s.t) { o.k = t.value; const q = document.getElementById(`k${x.id}-${j}`); if (q) q.value = t.value; } }); // the sets still to do follow, warm-ups apart
    if (s.done && !num(s.r)) { s.done = 0; t.closest('.sr').classList.remove('done'); } } else return;
  save();
});
document.addEventListener('focusin', e => { if (e.target.dataset?.f) e.target.select(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
