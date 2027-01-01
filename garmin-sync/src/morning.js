// The morning message. Keeps one phone's push address, the time it wants, and a small copy of its plan, and wakes itself once a day.
import Coach from '../../coach.js';
import { push, newKeys, goodSub } from './push.js';

const DAY = 864e5, WAIT = 20 * 6e4; // if last night's sleep hasn't reached Garmin yet, look again in 20 minutes
export function local(ts, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(ts).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
export function at(date, time, tz) { // local date and time to a timestamp, daylight saving included
  const want = Date.parse(`${date}T${time}:00Z`); let ts = want;
  for (let i = 0; i < 2; i++) { const l = local(ts, tz); ts += want - Date.parse(`${l.date}T${l.time}:00Z`); }
  return ts;
}
export function nextAt(now, time, tz, sent) {
  let d = local(now, tz).date;
  for (let i = 0; i < 3; i++, d = new Date(Date.parse(d) + DAY).toISOString().slice(0, 10)) { const t = at(d, time, tz); if (t > now && d !== sent) return t; }
  return now + DAY;
}
// Same rules as the app's Today screen. runs: fresh from Garmin, or null if that failed.
export function compose(me, day, rec, runs) {
  const p = me.plan || {}, hide = new Set(p.hidden || []), fresh = (runs || []).filter(r => !hide.has(r.id)).map(r => ({ gid: r.id, date: r.date, v: r.km, sec: r.sec }));
  const extra = (p.runs || []).filter(l => !fresh.some(f => f.gid === l.gid || (f.date === l.date && Math.abs(f.v - l.v) <= Math.max(0.5, f.v * 0.1))));
  const { ready, s, gym } = Coach.day({ day, rec, runs: [...fresh, ...extra], runGoal: p.runGoal || 0, plan: p.weeks, gymGoal: p.gymGoal, gym: p.gym || [] });
  const r = rec?.[day] || {}, body = [], hm = h => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
  if (r.hours) body.push(`You slept ${hm(r.hours)}${r.sleep ? `, score ${r.sleep}` : ''}.`); else if (r.sleep) body.push(`Sleep score ${r.sleep}.`); else body.push('No sleep data yet.');
  const more = ready.why.find(w => !/slept|sleep/i.test(w)); if (ready.level !== 'good' && more) body.push(more[0].toUpperCase() + more.slice(1) + '.');
  let title = s.title;
  if (!s.km && gym) { title = gym.title; if (gym.light) body.push('Go a bit lighter than usual.'); } else { body.push(s.text); if (gym) body.push(gym.group ? `Then ${gym.title.toLowerCase()} at the gym.` : 'Then the gym.'); }
  const mon = new Date(day + 'T00:00Z').getUTCDay() === 1; if (mon) body.push('Your review of last week is ready.');
  return { level: ready.level, msg: { title, body: body.join(' '), tag: 'morning', tab: mon ? 'week' : 'today' } };
}
const clean = p => { // keep only what the message needs
  const day = d => /^\d{4}-\d\d-\d\d$/.test(d), n = v => Math.max(0, Math.min(1000, Number(v) || 0)), list = (a, k) => (Array.isArray(a) ? a : []).slice(0, k);
  return { runGoal: n(p?.runGoal), gymGoal: p?.gymGoal == null ? null : n(p.gymGoal), weeks: Object.fromEntries(Object.entries(p?.weeks || {}).filter(([d, v]) => day(d) && Array.isArray(v)).slice(0, 60).map(([d, v]) => [d, [n(v[0]), n(v[1])]])),
    runs: list(p?.runs, 80).filter(r => day(r?.date)).map(r => ({ gid: r.gid ? String(r.gid).slice(0, 30) : undefined, date: r.date, v: n(r.v), sec: Number(r.sec) || 0 })), hidden: list(p?.hidden, 200).map(x => String(x).slice(0, 30)),
    gym: list(p?.gym, 60).filter(g => day(g?.date)).map(g => ({ date: g.date, group: ['Push', 'Pull', 'Legs'].includes(g.group) ? g.group : null, n: n(g.n) || 1 })) };
};
export const makeMorning = ({ recovery, runs }) => class Morning {
  constructor(ctx, env) { this.db = ctx.storage; this.env = env; }
  async keys() { let k = await this.db.get('keys'); if (!k) { k = await newKeys(); await this.db.put('keys', k); } return k; }
  async fetch(req) {
    if (req.method === 'GET') { const me = await this.db.get('me'); return Response.json({ key: (await this.keys()).pub, on: !!me }); }
    const b = await req.json(), me = await this.db.get('me'), bad = t => Response.json({ error: t }, { status: 400 });
    if (b.off) { if (!me || !b.endpoint || me.sub.endpoint === b.endpoint) { await this.db.delete('me'); await this.db.deleteAlarm(); } return Response.json({ on: false }); }
    if (!goodSub(b.sub)) return bad('This phone\'s notifications aren\'t supported.');
    if (!b.take && me?.sub.endpoint !== b.sub.endpoint) return Response.json({ on: false }); // turned off, or moved to another phone
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time)) return bad('Pick a time.');
    try { local(0, b.tz); } catch { return bad('Unknown time zone.'); }
    const now = { sub: { endpoint: b.sub.endpoint, keys: { p256dh: b.sub.keys.p256dh, auth: b.sub.keys.auth } }, time: b.time, tz: b.tz, plan: clean(b.plan) };
    await this.db.put('me', now);
    if (!me || me.time !== now.time || me.tz !== now.tz || !await this.db.getAlarm()) { await this.db.put('tries', 0); await this.db.setAlarm(nextAt(Date.now(), now.time, now.tz, await this.db.get('sent'))); }
    if (b.test) { const { msg } = await this.make(now), st = await push(now.sub, await this.keys(), this.env.ALLOWED_ORIGIN, msg); if (st >= 300) return Response.json({ error: `Your phone's notification service refused it (${st}). Turn it off and on again.` }, { status: 502 }); }
    return Response.json({ on: true });
  }
  async make(me) {
    const day = local(Date.now(), me.tz).date, since = new Date(Date.parse(day) - 60 * DAY).toISOString().slice(0, 10), end = new Date(Date.parse(day) + DAY).toISOString().slice(0, 10);
    const [a, b] = await Promise.allSettled([recovery(this.env, day), runs(this.env, new URLSearchParams({ start: 0, limit: 100, activityType: 'running', startDate: since, endDate: end }))]);
    return { day, ...compose(me, day, a.value?.days, b.value?.runs) };
  }
  async alarm() {
    const me = await this.db.get('me'); if (!me) return;
    const tries = await this.db.get('tries') || 0, { day, level, msg } = await this.make(me);
    const later = async () => { await this.db.put('tries', tries + 1); await this.db.setAlarm(Date.now() + WAIT); };
    if (await this.db.get('sent') !== day) {
      if (level === 'unknown' && tries < 3) return later();
      let st = 0; try { st = await push(me.sub, await this.keys(), this.env.ALLOWED_ORIGIN, msg); } catch (e) { console.log('Push failed', String(e)); }
      if (st === 404 || st === 410) { await this.db.delete('me'); return; }
      if ((!st || st === 429 || st >= 500) && tries < 6) return later();
      await this.db.put('sent', day);
    }
    await this.db.put('tries', 0); await this.db.setAlarm(nextAt(Date.now(), me.time, me.tz, day));
  }
};
