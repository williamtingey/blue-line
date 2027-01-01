// Reads a private calendar link (iCal) and returns the next couple of weeks. Read-only: it can't change the calendar.
import { local, at } from './time.js';
const DAY = 864e5, num = d => Date.parse(d + 'T00:00Z') / DAY, str = n => new Date(n * DAY).toISOString().slice(0, 10), WD = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'], dow = n => ((n + 3) % 7 + 7) % 7;
export function goodLink(s) { // Google or iCloud only, so this can't be used to call other sites
  try { const u = new URL(String(s).trim().replace(/^webcal:/i, 'https:')); return u.protocol === 'https:' && !u.port && ((u.hostname === 'calendar.google.com' && /^\/calendar\/ical\/.+\.ics$/.test(u.pathname)) || /^p\d+-(caldav|calendars|calendarws)\.icloud\.com$/.test(u.hostname)) ? u.href : null; } catch { return null; }
}
const lineRe = /^([A-Z-]+)((?:;[^=:;]+=(?:"[^"]*"|[^:;]*))*):(.*)$/i;
function when(params, v, tz) {
  const m = v.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)\d\d(Z)?)?$/); if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`; if (!m[4]) return { date, n: num(date) };
  let z = m[6] ? 'UTC' : params.match(/TZID="?([^";:]+)/i)?.[1] || tz; try { local(0, z); } catch { z = tz; }
  return { date, n: num(date), time: `${m[4]}:${m[5]}`, tz: z, get ts() { return at(date, this.time, z); } };
}
const ymd = n => { const d = new Date(n * DAY); return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]; };
function rule(text, start) { // returns a test for "does it repeat on this day"
  const r = Object.fromEntries(text.toUpperCase().split(';').map(x => x.split('='))), every = Math.max(1, +r.INTERVAL || 1), list = k => r[k]?.split(',') || null;
  const by = list('BYDAY')?.map(x => { const m = x.match(/^([+-]?\d+)?(\w\w)$/); return m && { k: +m[1] || 0, d: WD.indexOf(m[2]) }; }).filter(Boolean), md = list('BYMONTHDAY')?.map(Number), mo = list('BYMONTH')?.map(x => +x - 1), pos = list('BYSETPOS')?.map(Number), [sy, sm, sd] = ymd(start), wk = Math.max(0, WD.indexOf(r.WKST || 'MO')), week = n => Math.floor((n - ((dow(n) - wk + 7) % 7)) / 7);
  const inMonth = n => { // BYDAY and BYMONTHDAY inside a month
    const [y, m, d] = ymd(n), len = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), ok = q => { const w = dow(n - d + q); return (!md || md.some(x => x === q || x < 0 && len + x + 1 === q)) && (!by || by.some(b => b.d === w && (!b.k || (b.k > 0 ? Math.ceil(q / 7) === b.k : Math.ceil((len - q + 1) / 7) === -b.k)))); };
    if (!ok(d)) return false; if (!pos) return true;
    const all = []; for (let q = 1; q <= len; q++) if (ok(q)) all.push(q); const i = all.indexOf(d); return pos.some(p => p > 0 ? p - 1 === i : all.length + p === i);
  };
  const test = n => {
    const [y, m, d] = ymd(n); if (mo && !mo.includes(m)) return false;
    if (r.FREQ === 'DAILY') return (n - start) % every === 0 && (!by || by.some(b => b.d === dow(n))) && (!md || inMonth(n));
    if (r.FREQ === 'WEEKLY') return (week(n) - week(start)) % every === 0 && (by ? by.some(b => b.d === dow(n)) : dow(n) === dow(start));
    if (r.FREQ === 'MONTHLY') return ((y - sy) * 12 + m - sm) % every === 0 && (by || md ? inMonth(n) : d === sd);
    if (r.FREQ === 'YEARLY') return (y - sy) % every === 0 && (mo || m === sm) && (by || md ? inMonth(n) : d === sd);
    return n === start;
  };
  return { test, count: +r.COUNT || 0, until: r.UNTIL };
}
const plain = s => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').replace(/\s+/g, ' ').trim().slice(0, 80);
// Events touching the days from `from` up to (not including) `to`, in the person's time zone.
export function events(ics, from, to, tz) {
  const a = num(from), b = num(to), out = [], moved = {}, kept = [], text = ics.replace(/\r?\n[ \t]/g, ''), me = text.match(/^X-WR-CALNAME:(.+@.+?)\r?$/m)?.[1].trim().toLowerCase(), lo = a * DAY - DAY, hi = b * DAY + DAY;
  for (const raw of text.split('BEGIN:VEVENT').slice(1)) {
    const body = raw.slice(0, raw.indexOf('END:VEVENT')), d0 = body.match(/^DTSTART[^:\r\n]*:(\d{8})/m)?.[1]; if (!d0) continue;
    const reps = /^RRULE/m.test(body), rid = body.match(/^RECURRENCE-ID[^:\r\n]*:(\d{8})/m)?.[1], day = s => num(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`);
    if (day(d0) > b + 1 && !rid || !reps && day(d0) < a - 60 && !(rid && day(rid) >= a - 60)) continue; // cheap skip: old one-offs are most of a calendar
    const p = { ex: [] }; let deep = 0, no = false;
    for (const l of body.split(/\r?\n/)) {
      if (l.startsWith('BEGIN:')) { deep++; continue; } if (l.startsWith('END:')) { deep--; continue; } if (deep) continue;
      const m = l.match(lineRe); if (!m) continue; const [, k, q, v] = m;
      if (k === 'DTSTART') p.s = when(q, v, tz); else if (k === 'DTEND') p.e = when(q, v, tz); else if (k === 'DURATION') p.dur = v; else if (k === 'RRULE') p.r = v; else if (k === 'EXDATE') p.ex.push(...v.split(',').map(x => when(q, x, tz)).filter(Boolean));
      else if (k === 'RECURRENCE-ID') p.rid = when(q, v, tz); else if (k === 'UID') p.uid = v; else if (k === 'SUMMARY') p.t = plain(v); else if (k === 'STATUS') p.off = v === 'CANCELLED'; else if (k === 'TRANSP') p.free = v === 'TRANSPARENT';
      else if (k === 'ATTENDEE' && me && /PARTSTAT=DECLINED/i.test(q) && v.toLowerCase().endsWith(me)) no = true;
    }
    if (!p.s) continue; p.off ||= no;
    if (p.rid) (moved[p.uid] ??= new Set()).add(p.rid.time ? p.rid.ts : p.rid.date);
    if (!p.off) kept.push(p);
  }
  for (const p of kept) {
    const all = !p.s.time, m = p.dur?.match(/^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/), span = m ? (((+m[1] || 0) * 7 + (+m[2] || 0)) * 24 + (+m[3] || 0)) * 36e5 + (+m[4] || 0) * 6e4 : 0;
    const len = all ? Math.max(1, p.e ? p.e.n - p.s.n : Math.round(span / DAY) || 1) : Math.max(0, p.e?.time ? p.e.ts - p.s.ts : span);
    const add = n => {
      const date = str(n);
      if (all) { if (n < b && n + len > a) out.push({ t: p.t || 'Busy', d: date, ed: str(n + len - 1), all: 1, ...(p.free && { free: 1 }) }); return; }
      const s = at(date, p.s.time, p.s.tz); if (s > hi || s + len < lo) return;
      const x = local(s, tz), y = local(s + len, tz); if (x.date >= to || (y.date < from)) return; if (y.date === from && y.time === '00:00' && len) return;
      out.push({ t: p.t || 'Busy', d: x.date, s: x.time, ed: y.date, e: y.time, ...(p.free && { free: 1 }) });
    };
    if (!p.r || p.rid) { add(p.s.n); continue; }
    const r = rule(p.r, p.s.n), skip = new Set(p.ex.map(x => x.time ? x.ts : x.date)), gone = moved[p.uid], until = r.until && when('', r.until, p.s.tz || tz), pad = Math.ceil(len / (all ? 1 : DAY)) + 1;
    let i = r.count ? p.s.n : Math.max(p.s.n, a - pad), c = 0;
    for (const end = Math.min(b + 1, p.s.n + 36525); i <= end; i++) {
      if (!r.test(i)) continue; if (r.count && ++c > r.count) break;
      if (until && (all || !until.time ? i > until.n : at(str(i), p.s.time, p.s.tz) > until.ts)) break;
      if (i < a - pad) continue;
      const key = all ? str(i) : at(str(i), p.s.time, p.s.tz); if (skip.has(key) || gone?.has(key)) continue;
      add(i);
    }
  }
  return out.sort((x, y) => (x.d + (x.s || '')) < (y.d + (y.s || '')) ? -1 : 1).slice(0, 200);
}
export async function read(links, from, tz) {
  const to = str(num(from) + 15), all = [];
  for (const u of links) {
    const r = await fetch(u, { redirect: 'manual', headers: { Accept: 'text/calendar' } });
    if (!r.ok) throw [502, r.status === 404 || r.status === 403 ? 'That calendar link doesn\'t work any more. Copy it again.' : `Your calendar didn't answer (${r.status}). Try again later.`];
    const t = await r.text(); if (!/^\uFEFF?\s*BEGIN:VCALENDAR/.test(t)) throw [502, 'That link isn\'t a calendar.'];
    all.push(...events(t, from, to, tz));
  }
  return all.sort((x, y) => (x.d + (x.s || '')) < (y.d + (y.s || '')) ? -1 : 1);
}
