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
  // w: { goal, done, long, longDone, dow (0 = Monday), ranToday, yesterday (km), paces (sec per km, recent runs) }
  function session(level, w) {
    const left = w.goal - w.done, days = 7 - w.dow, longLeft = w.long && !w.longDone ? w.long : 0;
    const p = [...w.paces].sort((a, b) => a - b), mid = p.length ? p[p.length >> 1] : null, easy = mid ? Math.round((mid + 20) / 5) * 5 : null;
    const pace = easy ? `around ${clock(easy)} /km or slower` : 'at a pace where you can chat';
    if (w.ranToday) return { title: 'Today\'s run is done', text: 'Eat, drink and take it easy for the rest of the day.', km: 0 };
    if (left < 1 && !longLeft) return { title: 'Rest day', text: 'You\'ve hit this week\'s distance. Gym or a walk is fine.', km: 0 };
    const longDay = longLeft && (w.dow >= 5 || days <= 1);
    if (level === 'tired') return { title: 'Rest today', text: longDay ? (w.dow === 6 ? 'Skip the long run this week. Don\'t squeeze it in tired.' : 'Push the long run to tomorrow if you feel better.') : 'A walk or stretching is plenty. Run tomorrow if you feel better.', km: 0 };
    if (longDay) return level === 'ok' ? { title: `Long run, ${half(longLeft * 0.75)} km`, text: `Cut from ${longLeft} km because you're a bit flat. Go ${pace}.`, km: half(longLeft * 0.75) } : { title: `Long run, ${longLeft} km`, text: `Go ${pace}. Finish feeling like you could do more.`, km: longLeft };
    if (w.yesterday >= 8) return { title: 'Rest day', text: `You ran ${half(w.yesterday)} km yesterday. Let that settle.`, km: 0 };
    const spare = left - longLeft;
    if (spare < 2) return { title: 'Rest day', text: 'Save your legs for the long run.', km: 0 };
    const km = half(Math.min(level === 'ok' ? 5 : 10, spare < 6 ? spare : Math.max(3, spare / Math.min(2, Math.max(1, days - 1)))));
    return { title: `Easy run, ${km} km`, text: level === 'ok' ? `Keep it gentle, ${pace}.` : `Go ${pace}.`, km };
  }
  root.Coach = { readiness, session, clock };
  if (typeof module !== 'undefined') module.exports = root.Coach;
})(typeof window !== 'undefined' ? window : globalThis);
