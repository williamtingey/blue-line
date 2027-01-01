// Wall-clock time in any time zone, daylight saving included.
const made = {};
const clock = tz => made[tz] ??= new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
export function local(ts, tz) {
  const p = Object.fromEntries(clock(tz).formatToParts(ts).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
export function at(date, time, tz) { // local date and time to a timestamp
  const want = Date.parse(`${date}T${time}:00Z`); let ts = want; if (tz === 'UTC') return ts;
  for (let i = 0; i < 2; i++) { const l = local(ts, tz); ts += want - Date.parse(`${l.date}T${l.time}:00Z`); }
  return ts;
}
