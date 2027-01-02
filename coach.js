// Today's call. Fixed rules decide how hard to go; the AI only explains it and answers questions.
(function (root) {
  const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const half = n => Math.round(n * 2) / 2;
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  // rec: { 'YYYY-MM-DD': { sleep, hours, hrv, hrvLow, rhr } }
  function readiness(rec, day) {
    const r = rec?.[day], why = []; let n = 0;
    if (!r || (r.sleep == null && r.hours == null && r.hrv == null)) return { level: 'unknown', why: ['No sleep data for last night yet'] };
    if (r.sleep != null && r.sleep < 50) { n += 2; why.push(`sleep score was low at ${r.sleep}`); } else if (r.sleep != null && r.sleep < 65) { n++; why.push(`sleep score was ${r.sleep}`); }
    if (r.hours != null && r.hours < 5) { n += 2; why.push(`you slept ${r.hours} hours`); } else if (r.hours != null && r.hours < 6) { n++; why.push(`you slept ${r.hours} hours`); }
    if (r.hrv != null && r.hrvLow != null && r.hrv < r.hrvLow) { n++; why.push(`HRV (${r.hrv}) is below your usual range`); }
    const base = mean(Object.keys(rec).filter(d => d < day && rec[d].rhr).sort().slice(-7).map(d => rec[d].rhr));
    if (r.rhr && base && r.rhr >= base + 7) { n += 2; why.push(`resting heart rate is ${r.rhr}, about ${Math.round(r.rhr - base)} above usual`); } else if (r.rhr && base && r.rhr >= base + 4) { n++; why.push(`resting heart rate is up at ${r.rhr}`); }
    if (!n && r.sleep == null && r.hours == null) return { level: 'unknown', why: [] }; // never call it a good night without sleep data
    return { level: n >= 2 ? 'tired' : n ? 'ok' : 'good', why };
  }
  const easyPace = paces => { const p = [...paces].sort((a, b) => a - b), mid = p.length ? p[p.length >> 1] : null; return mid ? Math.round((mid + 20) / 5) * 5 : null; };
  // w: { goal, done, long, longDone, dow (0 = Monday), ranToday, yesterday (km), paces (sec per km, recent runs) }
  function session(level, w) {
    const left = w.goal - w.done, days = 7 - w.dow, longLeft = w.long && !w.longDone ? w.long : 0;
    const easy = easyPace(w.paces);
    const pace = easy ? `around ${clock(easy)} /km or slower` : 'at a pace where you can chat';
    if (w.ranToday) return { title: 'Today\'s run is done', text: 'Eat, drink and take it easy for the rest of the day.', km: 0 };
    if (left < 1 && !longLeft) return { title: 'Rest day', text: 'You\'ve hit this week\'s distance. Gym or a walk is fine.', km: 0 };
    const longDay = longLeft && (w.dow >= (w.longDow ?? 5) || days <= 1);
    if (level === 'tired') return { title: 'Rest today', text: longDay ? (w.dow === 6 ? 'Skip the long run this week. Don\'t squeeze it in tired.' : 'Push the long run to tomorrow if you feel better.') : 'A walk or stretching is plenty. Run tomorrow if you feel better.', km: 0 };
    if (longDay) return level === 'ok' ? { title: `Long run, ${half(longLeft * 0.75)} km`, text: `Cut from ${longLeft} km because you're a bit flat. Go ${pace}.`, km: half(longLeft * 0.75) } : { title: `Long run, ${longLeft} km`, text: `Go ${pace}. Finish feeling like you could do more.`, km: longLeft };
    if (w.yesterday >= 8) return { title: 'Rest day', text: `You ran ${half(w.yesterday)} km yesterday. Let that settle.`, km: 0 };
    const spare = left - longLeft, easyLeft = w.runs ? Math.min(Math.max(0, w.runs - (w.long ? 1 : 0) - w.easyDone), Math.max(1, Math.floor(spare / 3))) : Math.ceil(Math.max(0, spare) / 8), runsLeft = easyLeft + (longLeft ? 1 : 0); // w.runs: how many runs a week they want
    if (w.runs && !easyLeft) return { title: 'No run today', text: longLeft ? 'Only the long run left this week.' : 'That\'s your runs for the week.', km: 0 };
    if (w.yesterday >= 3 && runsLeft < days) return { title: 'No run today', text: 'You ran yesterday, and there\'s room later in the week.', km: 0 };
    if (spare < 2) return { title: 'Rest day', text: 'Save your legs for the long run.', km: 0 };
    const km = half(Math.min(level === 'ok' ? 5 : 10, w.runs ? spare / easyLeft : spare < 6 ? spare : Math.max(3, spare / Math.min(2, Math.max(1, days - 1)))));
    return { title: `Easy run, ${km} km`, text: level === 'ok' ? `Keep it gentle, ${pace}.` : `Go ${pace}.`, km };
  }
  // Push, pull or legs, from an exercise name in Strong.
  function group(name) {
    const n = name.toLowerCase();
    if (/crunch|twist|dead bug|plank|rotation/.test(n)) return null;
    if (/squat|\bleg\b|calf|lunge|deadlift|hip|glute|hamstring|quad/.test(n)) return 'Legs';
    if (/\brows?\b|pull|\bchin\b|curl|\blat\b|shrug|rear|reverse fly/.test(n)) return 'Pull';
    if (/press|bench|fly|tricep|raise|\bdip\b|push|chest/.test(n)) return 'Push';
    return null;
  }
  function workoutGroup(ex) {
    const c = {}; for (const n of Object.keys(ex)) { const g = group(n); if (g) c[g] = (c[g] || 0) + 1; }
    return Object.keys(c).sort((a, b) => c[b] - c[a])[0] || null;
  }
  // w: { day, dow, done, goal, doneToday, level, runKm, isLong, longLeft, yesterday, history: [{ date, group, ex }] newest first }
  function gym(w) {
    if (w.doneToday || w.level === 'tired' || w.isLong || w.done >= w.goal) return null;
    if (w.dow === 6 && w.busy >= 6) return null; // trained every day since Monday, so one full day off
    const left = w.goal - w.done, room = [1, 2, 3, 4, 5, 6].filter(i => i > w.dow && i !== w.longDow && i !== (w.longDow >= 5 ? 6 : w.longDow + 1)).length; // gym days still to come, leaving out the long run and the day after it
    if (w.runKm > 0 && (w.dow >= 5 || left <= room)) return null; // one thing a day at weekends, and otherwise keep it for a day without a run while there's room
    const last = {}; for (const h of w.history) if (h.group && !last[h.group]) last[h.group] = h.date;
    // Upper body first: push and pull take turns. Legs once a week at most, on a day without a run and not just before the long one.
    const legs = last.Legs && plus(last.Legs, 6) <= w.day && last.Legs < plus(w.day, -w.dow) && !(w.runKm > 0) && !(w.longLeft && w.dow >= 4) && w.yesterday < 10 && w.goal >= 3 && !w.race;
    const upper = ['Push', 'Pull'].filter(g => last[g]).sort((a, b) => last[a] < last[b] ? -1 : 1)[0], next = legs ? 'Legs' : upper;
    return lift(next, w);
  }
  function lift(next, w) { // one gym session, with the weights from last time
    if (!next) return { title: 'Gym', lifts: [], light: w.level === 'ok' };
    const prev = w.history.find(h => h.group === next && h.ex && Object.keys(h.ex).length);
    return { title: next === 'Legs' ? 'Leg day' : next + ' day', group: next, date: prev?.date, light: w.level === 'ok', lifts: prev ? Object.entries(prev.ex).filter(([n]) => group(n)).slice(0, 5).map(([n, s]) => ({ name: n, best: /assisted/i.test(n) ? `${s[1]} reps, ${s[0]} kg help` : s[0] ? `${s[0]} kg x ${s[1]}` : `${s[1]} reps` })) : [] };
  }
  // Main muscle an exercise trains. First match wins, so the specific ones come first.
  const MUSCLE = [[/rotation/, null], [/crunch|twist|dead bug|plank|ab wheel|(leg|knee) raise|sit up/, 'Core'], [/calf/, 'Calves'], [/leg curl|romanian|deadlift|hip thrust|glute|hamstring|good morning|back extension/, 'Hamstrings and glutes'], [/squat|leg press|leg extension|lunge|step up|quad/, 'Quads'],
    [/rear|reverse fly|face pull|lateral raise|front raise|overhead press|shoulder|arnold|push press|upright row/, 'Shoulders'], [/tricep|skullcrusher|close grip \(barbell|pushdown/, 'Triceps'], [/curl|^21s$/, 'Biceps'], [/\brows?\b|pull ?up|pulldown|pullover|\bchin\b|muscle up|shrug|\blat\b/, 'Back'], [/bench|chest|fly|pec|\bdip\b|push up/, 'Chest']];
  const muscle = n => { n = n.toLowerCase(); for (const [re, m] of MUSCLE) if (re.test(n)) return m; return null; };
  const MUSCLES = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Quads', 'Hamstrings and glutes', 'Calves', 'Core'];
  // ws: [{ date, full: [[name, [[kg, reps, type?]]]] }]. ago(date) = days before today. Looks at the last 4 weeks.
  function review(ws, ago, marathon) {
    const sets = Object.fromEntries(MUSCLES.map(m => [m, 0])), lastLegs = Math.min(Infinity, ...ws.filter(w => w.full.some(([n]) => /Quads|Hamstrings/.test(muscle(n)))).map(w => ago(w.date)));
    const recent = ws.filter(w => ago(w.date) < 28), lifts = {};
    for (const w of ws) for (const [n, ss] of w.full) {
      const work = ss.filter(s => s[2] !== 'W'); if (!work.length) continue;
      if (ago(w.date) < 28 && muscle(n)) sets[muscle(n)] += work.length;
      if (ago(w.date) < 140) (lifts[n] ??= []).push({ d: ago(w.date), e: Math.max(...work.map(s => s[1] === 1 ? s[0] : s[0] * (1 + s[1] / 30))), r: Math.max(...work.map(s => s[1])), k: Math.max(...work.map(s => s[0])) });
    }
    for (const m of MUSCLES) sets[m] = Math.round(sets[m] / 4 * 10) / 10; // a week
    const trends = [];
    for (const [n, h] of Object.entries(lifts)) {
      if (/assisted/i.test(n)) continue;
      const now = h.filter(x => x.d < 35), then = h.filter(x => x.d >= 35); if (now.length < 2 || then.length < 3) continue;
      const body = h.every(x => !x.k), f = body ? 'r' : 'e', a = Math.max(...now.map(x => x[f])), b = Math.max(...then.map(x => x[f]));
      trends.push({ name: n, now: Math.round(a * 10) / 10, before: Math.round(b * 10) / 10, unit: body ? 'reps' : 'kg', pct: Math.round((a / b - 1) * 100), times: now.length });
    }
    trends.sort((a, b) => b.times - a.times);
    const focus = [], weeks = new Set(recent.map(w => Math.floor(ago(w.date) / 7))).size;
    if (recent.length && weeks < 4) focus.push(['Turn up every week', `You lifted in ${weeks} of the last 4 weeks. Regular sessions come before anything else here.`]);
    const light = MUSCLES.filter(m => sets[m] < 5 && !/Quads|Hamstrings|Calves|Glutes/.test(m)) // upper body comes first
      .sort((a, b) => sets[a] - sets[b]).slice(0, 2);
    if (recent.length && light.length) focus.push([light.map((m, i) => i ? m.toLowerCase() : m).join(' and ') + ' could use more', light.map(m => sets[m] ? `${m}: about ${sets[m]} sets a week` : `${m}: none in the last 4 weeks`).join('. ') + '. Around 5 to 10 is a good range alongside running.']);
    const down = trends.filter(t => t.pct <= -5).slice(0, 2), flat = trends.filter(t => t.pct > -5 && t.pct < 1).slice(0, 2), up = trends.filter(t => t.pct >= 1).slice(0, 2), say = t => `${t.name}: best ${t.unit === 'kg' ? 'estimated 1-rep max ' : ''}${t.now} ${t.unit}, was ${t.before}`;
    const days = [...new Set(ws.map(w => ago(w.date)))].sort((a, b) => a - b), off = Math.max(0, ...days.slice(1).map((d, i) => days[i] <= 60 ? d - days[i] : 0));
    if (down.length) focus.push(['Build these back up', down.map(say).join('. ') + `. ${off >= 14 ? `That's normal after ${Math.round(off / 7)} weeks off, and it comes back faster than it took to build. ` : ''}Add a rep or a little weight each session.`]);
    else if (flat.length) focus.push(['These have stalled', flat.map(say).join('. ') + '. Try one extra rep per set before adding weight.']);
    if (lastLegs > 14 && ws.length) focus.push(['Train legs', `${lastLegs === Infinity ? 'There\'s no leg session in your history.' : `Your last leg work was ${lastLegs} days ago.`}${marathon ? ' One session a week is enough to help you handle the long runs.' : ''}`]);
    return { sessions: recent.length, longest_break_days: off, sets, trends: trends.slice(0, 8), up: up.map(say), focus: focus.slice(0, 3) };
  }
  // Maintenance calories from what was eaten and how weight moved: 1 kg of body weight is about 7,700 kcal.
  // weights: [[day, kg]], meals: [[day, kcal]], day counted backwards (1 = yesterday). Uses the last 28 days.
  function baseline(weights, meals) {
    const w = weights.filter(x => x[0] >= 0 && x[0] <= 28), m = meals.filter(x => x[0] >= 1 && x[0] <= 28 && x[1] >= 1000); // under 1,000 is almost always a half-logged day
    const span = w.length ? Math.max(...w.map(x => x[0])) - Math.min(...w.map(x => x[0])) : 0, need = { meals: 10, weights: 6, span: 14 };
    const out = { meals: m.length, weights: w.length, span, need, ready: false };
    if (m.length < need.meals || w.length < need.weights || span < need.span) return out;
    const mx = mean(w.map(x => -x[0])), my = mean(w.map(x => x[1])), sxx = w.reduce((a, x) => a + (-x[0] - mx) ** 2, 0), slope = w.reduce((a, x) => a + (-x[0] - mx) * (x[1] - my), 0) / sxx; // kg a day
    const sse = w.reduce((a, x) => a + (x[1] - my - slope * (-x[0] - mx)) ** 2, 0), se = Math.sqrt(sse / (w.length - 2) / sxx) * 7700;
    const eaten = mean(m.map(x => x[1])), me = Math.sqrt(m.reduce((a, x) => a + (x[1] - eaten) ** 2, 0) / (m.length - 1) / m.length), r = n => Math.round(n / 50) * 50;
    const kcal = eaten - slope * 7700; if (kcal < 1500 || kcal > 6000) return { ...out, odd: true };
    return { ...out, ready: true, kcal: r(kcal), give: Math.max(100, r(1.6 * Math.hypot(se, me))), eaten: r(eaten), perWeek: Math.round(slope * 70) / 10 };
  }
  const plus = (d, n) => new Date(Date.parse(d + 'T00:00Z') + n * 864e5).toISOString().slice(0, 10), dow = d => (new Date(d + 'T00:00Z').getUTCDay() + 6) % 7, sum = a => a.reduce((x, y) => x + y, 0);
  /* ---- calendar. events: [{ t, d, s, ed, e, all, free }], dates as YYYY-MM-DD and times as HH:MM ---- */
  const mins = h => +h.slice(0, 2) * 60 + +h.slice(3), hour = h => { const m = mins(h), a = Math.floor(m / 60) % 12 || 12; return `${a}${m % 60 ? ':' + String(m % 60).padStart(2, '0') : ''} ${m < 720 ? 'am' : 'pm'}`; };
  const onDay = (ev, d) => (ev || []).filter(x => x.d <= d && (x.ed > d || (x.ed === d && !(x.e === '00:00' && x.d < d))));
  const timed = (ev, d, after) => onDay(ev, d).filter(x => !x.all && x.d === d && (!after || x.ed > d || x.e > after || x.s >= after)); // starts today and isn't over
  function full(ev, d) { // no room for a long run: a trip, a busy all-day event, or no 2-hour gap between 6 am and 8 pm
    const all = onDay(ev, d); if (all.some(x => x.all && (!x.free || gapDays(x) >= 2))) return true;
    let end = 360, best = 0; for (const [s, e] of all.filter(x => !x.all && !x.free).map(x => [x.d < d ? 0 : mins(x.s), x.ed > d ? 1440 : mins(x.e)]).sort((a, b) => a[0] - b[0])) { best = Math.max(best, Math.min(s, 1200) - end); end = Math.max(end, e); }
    return Math.max(best, 1200 - end) < 120;
  }
  const away = (ev, d) => onDay(ev, d).find(x => x.all && gapDays(x) >= 2)?.t || ''; // an all-day event over several days is a trip
  const gapDays = x => Math.round((Date.parse(x.ed) - Date.parse(x.d)) / 864e5) + 1;
  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  function longDayFor(ev, mon) { // Saturday unless the calendar says otherwise
    const busy = i => full(ev, plus(mon, i)); if (!ev?.length || !busy(5)) return { to: 5 };
    if (!busy(6)) return { to: 6, why: 'Your Saturday is full, so the long run is on Sunday.' };
    for (const i of [4, 3, 2]) if (!busy(i)) return { to: i, why: `Your weekend is full, so the long run is on ${DAYS[i]}.` };
    return { to: 5 };
  }
  // One line on when to train, only when something this evening gets in the way, or takes up most of a weekend day.
  function fit(ev, d, now, km, gymToo) {
    const week = dow(d) < 5, early = week && gymToo && now < '12:00', need = (km ? km * 7 + 15 : 0) + (gymToo && !early ? 70 : 0), // weekday gym is in the morning
      endOf = x => x.ed > d ? 1440 : mins(x.e), e = timed(ev, d, now).filter(x => !x.free && x.s >= now && mins(x.s) < 1320 && need && 1230 - endOf(x) < need && ((mins(x.s) >= 960 && endOf(x) > 1050) || (!week && mins(x.s) >= 480 && endOf(x) >= 960)))[0]; if (!e) return '';
    const start = mins(e.s), t = mins(now), from = Math.max(t, week ? 1050 : 360, ...timed(ev, d).filter(x => !x.free && x !== e && mins(x.s) < start && endOf(x) <= start).map(endOf)), name = `You've got ${e.t} at ${hour(e.s)}`, by = start - 30, clockOf = m => hour(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
    if (by - from >= need) return `${name}, so finish ${early || !gymToo ? 'your run' : 'training'} by ${clockOf(by)}.`;
    if (early) return `${name}, so run at lunch or straight after the gym.`;
    if (t < 480) return `${name}, so train this morning.`;
    return `${name}, so it's tight tonight. Fit it in earlier if you can, or leave it for tomorrow.`;
  }
  // A day in a week they've arranged themselves. f.run: [km, 1 for the long run]. Bad sleep still eases it off.
  function ownRun(f, level, ran, paces) {
    const easy = easyPace(paces), pace = easy ? `around ${clock(easy)} /km or slower` : 'at a pace where you can chat', [km, long] = f.run || [0];
    if (ran) return { title: 'Today\'s run is done', text: 'Eat, drink and take it easy for the rest of the day.', km: 0 };
    if (!km) return { title: f.gym ? 'No run today' : 'Rest day', text: 'Nothing planned. Enjoy it.', km: 0 };
    if (level === 'tired') return { title: 'Rest today', text: `You planned ${km} km. Move it to another day if you still want to fit it in.`, km: 0 };
    const now = level === 'ok' ? half(long ? km * 0.75 : Math.min(5, km)) : km;
    return { title: `${long ? 'Long' : 'Easy'} run, ${now} km`, text: level === 'ok' ? `Keep it gentle, ${pace}.` : `Go ${pace}.`, km: now };
  }
  // Everything for one day's call. Shared by the app and the morning message, so they always agree.
  // x: { day, rec, runs: [{ date, v, sec }], runGoal, plan: { monday: [km, long] }, gymGoal (null for none), gym: [{ date, group, ex, n }] newest first, events }
  function day(x) {
    const t = x.day, mon = plus(t, -dow(t)), inWk = l => l.date >= mon && l.date < plus(mon, 7), pl = x.plan?.[mon], km = d => sum(x.runs.filter(l => l.date === d).map(l => l.v));
    const ready = readiness(x.rec, t), longDone = !!pl?.[1] && Math.max(0, ...x.runs.filter(inWk).map(l => l.v)) >= pl[1];
    const paces = x.runs.filter(l => l.sec && l.v >= 3).sort((a, b) => a.date < b.date ? 1 : -1).slice(0, 10).map(l => l.sec / l.v);
    const race = pl?.[1] >= 42, move = race ? { to: 6 } : longDayFor(x.events, mon); // the marathon is on a Sunday
    const own = x.fix?.[mon], f = own?.[t] || {}; // a week they've arranged themselves
    const s = own ? ownRun(f, ready.level, km(t) > 0, paces) : session(ready.level, { goal: pl?.[0] || x.runGoal, done: sum(x.runs.filter(inWk).map(l => l.v)), long: pl?.[1] || 0, longDone, dow: dow(t), longDow: move.to, runs: x.runDays || 0, easyDone: new Set(x.runs.filter(l => inWk(l) && !(pl?.[1] && l.v >= pl[1])).map(l => l.date)).size, ranToday: km(t) > 0, yesterday: km(plus(t, -1)), paces });
    if (race && /^Long/.test(s.title)) s.text = 'Race day. Start slower than feels right and enjoy it.';
    if (!own && !race && move.to !== 5 && pl?.[1] && !longDone && (move.to === 6 && dow(t) === 5 || dow(t) === move.to && /^Long/.test(s.title))) s.text += ` ${move.why}`;
    if (s.km && away(x.events, t)) s.text += ' You\'re away, so it\'s optional.';
    const busy = new Set([...x.runs, ...x.gym].filter(inWk).map(l => l.date)).size;
    const g = own ? (f.gym && ready.level !== 'tired' && !x.gym.some(w => w.date === t) ? lift(f.gym === 'Gym' ? null : f.gym, { level: ready.level, history: x.gym }) : null) : x.gymGoal == null || (race && dow(t) >= 2) ? null : gym({ busy, race, // no gym in the days before the marathon
      longDow: pl?.[1] ? move.to : 5, day: t, dow: dow(t), done: sum(x.gym.filter(inWk).map(w => w.n || 1)), goal: x.gymGoal, doneToday: x.gym.some(w => w.date === t), level: ready.level, runKm: s.km || km(t), isLong: /^Long/.test(s.title), longLeft: !!pl?.[1] && !longDone, yesterday: km(plus(t, -1)), history: x.gym });
    s.pace = easyPace(paces); s.race = race && /^Long/.test(s.title);
    return { ready, s, gym: g };
  }
  // Every day from today to `until`, worked out by running each day's rules in turn as if the days before went to plan.
  function project(x, until) {
    const runs = [...x.runs], g = [...x.gym], out = [];
    for (let d = x.day; d <= until; d = plus(d, 1)) {
      const c = day({ ...x, day: d, runs, gym: g });
      if (c.s.km) runs.push({ date: d, v: c.s.km }); if (c.gym) g.unshift({ date: d, group: c.gym.group || null, n: 1 });
      out.push({ d, km: c.s.km, long: /^Long/.test(c.s.title), race: c.s.race, pace: c.s.pace, text: c.s.text, gym: c.gym?.title || '', g: c.gym, away: away(x.events, d), events: onDay(x.events, d) });
    }
    return out;
  }
  function ahead(x) { // the next 7 days
    const out = project(x, plus(x.day, 7)).slice(1), long = out.find(r => r.long);
    return { days: out, off: out.filter(r => r.away).length, km: Math.round(sum(out.map(r => r.km)) * 10) / 10, gym: out.filter(r => r.gym).length, long: long && { km: long.km, day: DAYS[dow(long.d)] } };
  }
  // What to do in one run, step by step.
  function steps(r) {
    const at = r.pace ? `${clock(r.pace)} /km or slower` : 'at a pace where you can chat', n = km => String(half(km)), mins = r.pace ? r.km * r.pace / 60 : r.km * 6.5;
    if (r.race) return [['Warm up', 'Walk and stretch for 10 minutes'], ['First 10 km', 'Hold back. It should feel too easy'], ['10 to 32 km', 'Settle in. Eat and drink at every chance you planned'], ['Last 10 km', 'Walk the drink stations if you need to, then run again']];
    const out = [['Warm up', '5 minutes of brisk walking']];
    if (r.long && r.km >= 8) out.push([`First ${n(r.km * 0.2)} km`, `Slower than ${r.pace ? clock(r.pace) + ' /km' : 'your easy pace'}, to settle in`], [`Next ${n(r.km - half(r.km * 0.2))} km`, at]); else out.push([`Run ${n(r.km)} km`, at]);
    out.push(['Cool down', '5 minutes of walking']);
    if (mins >= 75) out.push(['Bring', mins >= 90 ? 'Water, and a gel or some lollies every 30 to 40 minutes' : 'Water']);
    return out;
  }
  // A plan from now to race day: longer most weeks, an easier week every fourth, and 3 weeks of tapering.
  // Returns { monday: [km, long] }, or null if there isn't enough time to build up safely.
  function makePlan(x) { // x: { from (a Monday), race (date), km (race distance), week (recent weekly km), long (recent longest run) }
    const end = plus(x.race, -dow(x.race)), N = Math.round((Date.parse(end) - Date.parse(x.from)) / 6048e5) + 1, full = x.km > 30, peak = full ? 32 : 18, r = n => Math.round(n);
    const start = Math.max(5, Math.min(x.long * 0.9, x.week * 0.6, peak * 0.7)), build = N - 3; if (build < 6 || (peak - start) / build > 2) return null;
    const plan = {};
    for (let i = 0; i < N; i++) {
      const up = start + (peak - start) * Math.min(1, i / (build - 1)), left = N - 1 - i;
      let long = left === 0 ? x.km : left === 1 ? peak * 0.4 : left === 2 ? peak * 0.65 : up, easyWeek = left > 3 && i % 4 === 3; if (easyWeek) long *= 0.7;
      const rest = left === 0 ? 8 : Math.max(6, Math.min(full ? 20 : 16, Math.max(x.week - start, 6) + up * 0.35)) * (easyWeek || left < 3 ? 0.75 : 1);
      plan[plus(x.from, i * 7)] = [Math.round((left ? r(long) : x.km) + r(rest)), left ? r(long) : x.km];
    }
    return plan;
  }
  // Looks for a difference between two groups of days that's bigger than normal day-to-day wobble.
  function split(pairs) { // [[hours slept, value]]: shorter half of nights against the longer half
    if (pairs.length < 10) return null;
    const h = pairs.map(p => p[0]).sort((a, b) => a - b), cut = h[Math.floor(h.length / 2)], a = pairs.filter(p => p[0] < cut).map(p => p[1]), b = pairs.filter(p => p[0] >= cut).map(p => p[1]);
    if (a.length < 4 || b.length < 4) return null;
    const v = z => { const m = mean(z); return sum(z.map(q => (q - m) ** 2)) / (z.length - 1); }, se = Math.sqrt(v(a) / a.length + v(b) / b.length), d = mean(a) - mean(b);
    return { cut, short: a.length, long: b.length, diff: d, pct: Math.round(d / mean(b) * 100), clear: se > 0 && Math.abs(d / se) >= 2.4 };
  }
  // Nights with a drink against nights without, since tracking began. Returns null until the gap is clear.
  function drinkSleep(rec, drinks, from, day) {
    const a = [], b = []; for (let d = from; d < day; d = plus(d, 1)) { const v = rec?.[plus(d, 1)]?.sleep; if (v) (drinks[d] ? a : b).push(v); } // the night of the 5th is scored on the 6th
    if (a.length < 4 || b.length < 4) return null;
    const v = z => { const m = mean(z); return sum(z.map(q => (q - m) ** 2)) / (z.length - 1); }, se = Math.sqrt(v(a) / a.length + v(b) / b.length), diff = Math.round(mean(a) - mean(b));
    return se > 0 && Math.abs(diff / se) >= 2.4 ? { diff, drank: a.length, dry: b.length } : null;
  }
  // A look back at one finished week. x: as day(), plus { mon, food: { date: kcal }, weight: { date: kg }, stepGoal }
  function week(x) {
    const days = m => [0, 1, 2, 3, 4, 5, 6].map(i => plus(m, i)), pick = (m, f) => days(m).map(f).filter(Boolean), r1 = n => Math.round(n * 10) / 10;
    const one = m => {
      const rs = x.runs.filter(l => l.date >= m && l.date < plus(m, 7)), hours = pick(m, d => x.rec?.[d]?.hours), steps = pick(m, d => x.rec?.[d]?.steps), full = days(m).filter(d => x.food?.[d] >= 1000), both = full.filter(d => x.rec?.[d]?.cal > 1200), kg = pick(m, d => x.weight?.[d]);
      return { km: r1(sum(rs.map(l => l.v))), runs: rs.length, longest: r1(Math.max(0, ...rs.map(l => l.v))), gym: sum(x.gym.filter(g => g.date >= m && g.date < plus(m, 7)).map(g => g.n || 1)), nights: hours.length, sleep: hours.length >= 3 ? r1(mean(hours)) : null, short: hours.filter(h => h < 6).length, steps: steps.length >= 3 ? Math.round(mean(steps) / 100) * 100 : null,
        foodDays: full.length, kcal: full.length >= 3 ? Math.round(mean(full.map(d => x.food[d])) / 50) * 50 : null, cal: both.length >= 3 ? Math.round(mean(both.map(d => x.rec[d].cal)) / 50) * 50 : null, kg: kg.length >= 2 ? mean(kg) : null };
    };
    const w = one(x.mon), before = [1, 2, 3, 4].map(i => one(plus(x.mon, -7 * i))), usual = k => { const v = before.map(b => b[k]).filter(z => z != null); return v.length >= 2 ? r1(mean(v)) : null; }, pl = x.plan?.[x.mon], goal = pl?.[0] || x.runGoal || 0;
    const kg = w.kg != null && before[0].kg != null ? r1(w.kg - before[0].kg) : null;
    const nights = Object.keys(x.rec || {}).filter(d => x.rec[d].hours && d < plus(x.mon, 7)), patterns = [], found = (s, t) => { if (s?.clear) patterns.push(t(s)); }, hh = h => String(r1(h));
    const perKm = nights.flatMap(d => x.runs.filter(l => l.date === d && l.v >= 3 && l.sec && l.hr).map(l => [x.rec[d].hours, l.sec / 60 * l.hr / l.v])); // heartbeats per km: how hard the body worked, whatever the pace
    found(split(perKm), s => `After nights under ${hh(s.cut)} hours, your heart works about ${Math.abs(s.pct)}% ${s.diff > 0 ? 'harder' : 'less'} for each km you run (${s.short} runs against ${s.long}).`);
    found(split(nights.filter(d => x.food?.[d] >= 1000).map(d => [x.rec[d].hours, x.food[d]])), s => `After nights under ${hh(s.cut)} hours, you eat about ${Math.round(Math.abs(s.diff) / 50) * 50} kcal ${s.diff > 0 ? 'more' : 'less'} that day (${s.short} days against ${s.long}).`);
    found(split(nights.filter(d => x.rec[d].steps).map(d => [x.rec[d].hours, x.rec[d].steps])), s => `After nights under ${hh(s.cut)} hours, you take about ${(Math.round(Math.abs(s.diff) / 100) * 100).toLocaleString('en')} ${s.diff > 0 ? 'more' : 'fewer'} steps that day (${s.short} days against ${s.long}).`);
    const next = x.plan?.[plus(x.mon, 7)]?.[0] || x.runGoal || 0, tip = w.sleep != null && (w.sleep < 6.5 || w.short >= 3) ? ['Sleep first', `You averaged ${w.sleep} hours${w.short ? `, with ${w.short} ${w.short === 1 ? 'night' : 'nights'} under 6` : ''}. Pick two nights this week to be in bed 45 minutes earlier. It helps every other number here.`]
      : goal && w.km > goal * 1.3 && w.km > (usual('km') || 0) * 1.3 && w.km - goal >= 4 ? ['Don\'t add more yet', `You ran ${w.km} km against a plan of ${goal}. Go back to ${next} km this week so your legs catch up.`]
      : goal && w.km < goal * 0.6 ? ['Just get back to the plan', `You ran ${w.km} of ${goal} km. Don't make up the missed distance. Aim for this week's ${next} km, starting with a short one.`]
      : x.gymGoal && w.gym < x.gymGoal ? ['Book in the gym', `You got to ${w.gym} of ${x.gymGoal} sessions. Choose the days now and the rest gets easier.`]
      : w.steps != null && x.stepGoal && w.steps < x.stepGoal * 0.75 ? ['Walk a bit more', `You averaged ${w.steps.toLocaleString('en')} steps. One 20-minute walk a day adds about 2,000.`]
      : ['Same again', `Good week. Repeat it, with ${next ? `${next} km of running` : 'the same training'}.`];
    return { mon: x.mon, ...w, goal, long: pl?.[1] || 0, gymGoal: x.gymGoal, usualKm: usual('km'), usualSleep: usual('sleep'), usualSteps: usual('steps'), usualKcal: usual('kcal'), kgChange: kg, patterns, nightsTotal: nights.length, tip, any: !!(w.runs || w.gym || w.nights || w.foodDays) };
  }
  root.Coach = { drinkSleep, project, steps, makePlan, ahead, timed, onDay, full, fit, hour, day, split, week, baseline, muscle, review, readiness, session, clock, group, workoutGroup, gym };
  if (typeof module !== 'undefined') module.exports = root.Coach;
})(typeof window !== 'undefined' ? window : globalThis);
