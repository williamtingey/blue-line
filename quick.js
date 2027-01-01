// Turns "dinner with Sam thursday 7" into an event and "call the bank tomorrow" into a to-do. Runs on the phone, no AI.
(function (root) {
  const W = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'], M = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const dayRe = '(sun|mon|tue|wed|thu|fri|sat)(?:day|s|sday|nesday|nes|r|rs|rsday|urday)?', monRe = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
  const plus = (d, n) => new Date(Date.parse(d + 'T00:00Z') + n * 864e5).toISOString().slice(0, 10), wd = d => new Date(d + 'T00:00Z').getUTCDay();
  const DO = /^(call|ring|buy|email|book|pay|send|check|confirm|sort|get|grab|pick up|message|text|ask|renew|cancel|fix|clean|wash|submit|apply|finish|do|remember|remind|reply|order|return|print|sign|update|find|look|organi[sz]e|pack|charge|drop|post|write|read|tell|make|set up|follow up)\b/i;
  const PM = /\b(dinner|drinks|movie|gig|concert|date|tonight|party|pub|evening|night|bbq)\b/i, AM = /\b(breakfast|brekkie|morning|sunrise|parkrun)\b/i, AWAY = /\b(away|trip|holiday|camping|roadie|road trip|festival)\b/i;
  const ok = (y, m, d) => { const t = new Date(Date.UTC(y, m, d)); return t.getUTCMonth() === m && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null; };
  const near = (m, d, today) => { const y = +today.slice(0, 4), a = ok(y, m, d); return a && a >= today ? a : ok(y + 1, m, d); }; // the next time that date comes round
  function parseQuick(text, today) {
    let s = ' ' + text.trim().replace(/\s+/g, ' ') + ' ', d = null, ed = null, time = null, end = null, dayAt = -1;
    const take = (re, f) => { const m = s.match(re); if (!m) return false; const r = f(m); if (r === false) return false; s = s.slice(0, m.index) + ' \u0001 ' + s.slice(m.index + m[0].length); dayAt = 1; return true; };
    const R = x => new RegExp('(?<![\\w])(?:on |from |this |by )?' + x + '(?![\\w])', 'i'), nextDay = (w, skip) => { let n = (W.indexOf(w.toLowerCase()) - wd(today) + 7) % 7; if (skip && n < 7) n += n === 0 || skip === 'next' && n <= 2 ? 7 : 0; return plus(today, n); };
    const to = '\\s*(?:-|–|to|until|till)\\s*';
    take(R(`(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*${monRe})?${to}(\\d{1,2})(?:st|nd|rd|th)?\\s*${monRe}`), m => { const b = M.indexOf(m[4].toLowerCase()), a = m[2] ? M.indexOf(m[2].toLowerCase()) : b; d = near(a, +m[1], today); ed = d && near(b, +m[3], d); return !!(d && ed && ed >= d) || (d = ed = null, false); })
      || take(R(`(\\d{1,2})(?:st|nd|rd|th)?(?: of)?\\s*${monRe}`), m => !!(d = near(M.indexOf(m[2].toLowerCase()), +m[1], today)))
      || take(R(`${monRe}\\s*(\\d{1,2})(?:st|nd|rd|th)?`), m => !!(d = near(M.indexOf(m[1].toLowerCase()), +m[2], today)))
      || take(R('(\\d{1,2})/(\\d{1,2})'), m => !!(d = near(+m[2] - 1, +m[1], today)))
      || take(R(`${dayRe}${to}${dayRe}`), m => { d = nextDay(m[1]); ed = plus(d, (W.indexOf(m[2].toLowerCase()) - wd(d) + 7) % 7); })
      || take(R('(today|tonight)'), m => { d = today; if (/tonight/i.test(m[1])) s += ' \u0002tonight'; })
      || take(R('(day after tomorrow)'), () => { d = plus(today, 2); })
      || take(R('(tomorrow|tmrw|tmr|tomoz)'), () => { d = plus(today, 1); })
      || take(R('in (\\d{1,2}) (day|week)s?'), m => { d = plus(today, +m[1] * (m[2].toLowerCase() === 'week' ? 7 : 1)); })
      || take(R('(weekend)'), () => { d = nextDay('sat'); ed = plus(d, 1); })
      || take(R(`(next )?${dayRe}`), m => { d = nextDay(m[2], m[1] && 'next'); });
    // times: 7pm, 7:30, 7-9pm, at 7, noon, and a bare number straight after the day
    const guess = (h, mi, ap) => { h = +h; mi = +mi || 0; if (h > 23 || mi > 59) return null; ap = ap?.toLowerCase(); if (ap) h = h % 12 + (ap[0] === 'p' ? 12 : 0); else if (h <= 12) { if (AM.test(text)) h %= 24; else if (h === 12) h = 12; else if (h && (h <= 7 || PM.test(text))) h += 12; } return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`; };
    const clock = '(\\d{1,2})(?:[:.](\\d\\d))?\\s*(am|pm|a|p)?', T = (re, f) => { const m = s.match(re); if (!m) return false; const r = f(m); if (!r) return false; s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length); return true; };
    T(new RegExp(`(?<![\\w$])(?:at |from )?${clock}${to}(\\d{1,2})(?:[:.](\\d\\d))?\\s*(am|pm)(?!\\w)`, 'i'), m => { end = guess(m[4], m[5], m[6]); time = guess(m[1], m[2], m[3] || m[6]); if (time && end && time > end && !m[3]) time = guess(m[1], m[2], 'am'); return time && end; })
      || T(/(?<![\w$])(?:at )?(\d{1,2})(?:[:.](\d\d))?\s*(am|pm)(?!\w)/i, m => (time = guess(m[1], m[2], m[3])))
      || T(/(?<![\w$])(?:at )?(\d{1,2}):(\d\d)(?!\w)/, m => (time = guess(m[1], m[2])))
      || T(/(?<!\w)(?:at )?(noon|midday)(?!\w)/i, () => (time = '12:00'))
      || T(/(?<!\w)at (\d{1,2})(?![\w:.]| [a-z]+ (?:st|street|rd|road|ave))/i, m => (time = guess(m[1], 0)))
      || (d && T(/\u0001 *(\d{1,2})(?= *(?:\u0002|$|with |at |in ))/i, m => (time = guess(m[1], 0))));
    let t = s.replace(/[\u0001\u0002]tonight|[\u0001\u0002]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:remind me to|remember to|i need to|need to|add|todo:?)\s+/i, '').replace(/\s+(?:on|at|from|by|this|in)$/i, '').replace(/^[,.\s-]+|[,\s-]+$/g, '').trim();
    if (!t) t = text.trim(); t = (t[0].toUpperCase() + t.slice(1)).slice(0, 80);
    const todo = DO.test(t) || !(time || ed || d && AWAY.test(text));
    return { kind: todo ? 'todo' : 'event', t, d: d || (time || !todo ? today : null), ed, time, end };
  }
  // The same shape the calendar uses. Events without an end time are given two hours.
  function toEvent(q, today) {
    const d = q.d || today; if (!q.time) return { t: q.t, d, ed: q.ed || d, all: 1 };
    let e = q.end, ed = d; if (!e) { const h = +q.time.slice(0, 2) + 2; e = String(h % 24).padStart(2, '0') + q.time.slice(2); if (h > 23) ed = plus(d, 1); } else if (e <= q.time) ed = plus(d, 1);
    return { t: q.t, d, s: q.time, ed, e };
  }
  root.parseQuick = parseQuick; root.toEvent = toEvent;
  if (typeof module !== 'undefined') module.exports = { parseQuick, toEvent };
})(typeof window !== 'undefined' ? window : globalThis);
