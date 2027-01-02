// One private store: the morning message (push address, time, small copy of the plan), the calendar link, and backups.
import Coach from '../../coach.js';
import { push, newKeys, goodSub } from './push.js';
import { local, at } from './time.js';
import { read, goodLink } from './calendar.js';

const DAY = 864e5, WAIT = 20 * 6e4; // if last night's sleep hasn't reached Garmin yet, look again in 20 minutes
export function nextAt(now, time, tz, sent) {
  let d = local(now, tz).date;
  for (let i = 0; i < 3; i++, d = new Date(Date.parse(d) + DAY).toISOString().slice(0, 10)) { const t = at(d, time, tz); if (t > now && d !== sent) return t; }
  return now + DAY;
}
const DOW = d => new Date(d + 'T00:00Z').getUTCDay(), SUNDAY = '18:00';
export function nextSunday(now, tz, sent) { let d = local(now, tz).date; for (let i = 0; i < 15; i++, d = new Date(Date.parse(d) + DAY).toISOString().slice(0, 10)) { const t = at(d, SUNDAY, tz); if (!DOW(d) && t > now && d !== sent) return t; } return now + 7 * DAY; }
// Same rules as the app's Today screen. runs: fresh from Garmin, or null if that failed.
function inputs(me, day, rec, runs, events) {
  const p = me.plan || {}, hide = new Set(p.hidden || []), fresh = (runs || []).filter(r => !hide.has(r.id)).map(r => ({ gid: r.id, date: r.date, v: r.km, sec: r.sec }));
  const extra = (p.runs || []).filter(l => !fresh.some(f => f.gid === l.gid || (f.date === l.date && Math.abs(f.v - l.v) <= Math.max(0.5, f.v * 0.1))));
  return { day, rec, runs: [...fresh, ...extra], runGoal: p.runGoal || 0, runDays: p.runDays || 0, plan: p.weeks, gymGoal: p.gymGoal, gym: p.gym || [], fix: p.fix, events };
}
export function composeWeek(me, day, rec, runs, events) { // Sunday evening
  const w = Coach.ahead(inputs(me, day, rec, runs, events)), n = d => new Date(d + 'T00:00Z').toLocaleDateString('en', { weekday: 'short', timeZone: 'UTC' }), seen = new Set(), on = [];
  for (const r of w.days) for (const x of r.events) { const k = x.t + x.d + (x.s || ''); if (!seen.has(k)) { seen.add(k); on.push(`${x.t} ${n(r.d)}${x.s && x.d === r.d ? ` ${Coach.hour(x.s)}` : ''}`); } }
  const body = [w.km || w.gym ? `${[w.km ? `${w.km} km of running` : '', w.gym ? `${w.gym} gym ${w.gym === 1 ? 'session' : 'sessions'}` : ''].filter(Boolean).join(' and ')}.` : 'No training planned.'];
  if (w.off >= 4) body[0] = `You're away for ${w.off === 7 ? 'the whole week' : `${w.off} days`}, so training is optional.`;
  else if (w.long) body.push(`Long run ${w.long.day}, ${w.long.km} km.`); if (on.length) body.push(`Coming up: ${on.slice(0, 3).join('; ')}${on.length > 3 ? `; ${on.length - 3} more` : ''}.`);
  return { title: 'Your week ahead', body: body.join(' '), tag: 'week', tab: 'ahead' };
}
export function compose(me, day, rec, runs, events, time) {
  const p = me.plan || {}, { ready, s, gym } = Coach.day(inputs(me, day, rec, runs, events));
  const r = rec?.[day] || {}, body = [], hm = h => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
  if (r.hours) body.push(`You slept ${hm(r.hours)}${r.sleep ? `, score ${r.sleep}` : ''}.`); else if (r.sleep) body.push(`Sleep score ${r.sleep}.`); else body.push('No sleep data yet.');
  const more = ready.why.find(w => !/slept|sleep/i.test(w)); if (ready.level !== 'good' && more) body.push(more[0].toUpperCase() + more.slice(1) + '.');
  let title = s.title; const week = new Date(day + 'T00:00Z').getUTCDay() % 6 > 0;
  if (s.km && gym && week) { title = `${gym.title}, then ${s.km} km`; body.push(`Gym this morning${gym.light ? ', a bit lighter than usual' : ''}. This arvo: ${s.title.toLowerCase()}. ${s.text}`); }
  else if (!s.km && gym) { title = gym.title; if (gym.light) body.push('Go a bit lighter than usual.'); } else { body.push(s.text); if (gym) body.push(gym.group ? `Then ${gym.title.toLowerCase()} at the gym.` : 'Then the gym.'); }
  const on = Coach.timed(events, day, time), fit = s.km || gym ? Coach.fit(events, day, time, s.km, !!gym) : ''; if (fit) body.push(fit);
  else if (on.length) body.push(`On today: ${on.slice(0, 2).map(x => `${x.t}, ${Coach.hour(x.s)}`).join('; ')}${on.length > 2 ? `; ${on.length - 2} more` : ''}.`);
  const due = (p.todos || []).filter(x => !x.d || x.d <= day); if (due.length) body.push(`To do: ${due.slice(0, 2).map(x => x.t).join('; ')}${due.length > 2 ? `; ${due.length - 2} more` : ''}.`);
  const mon = new Date(day + 'T00:00Z').getUTCDay() === 1; if (mon) body.push('Your review of last week is ready.');
  return { level: ready.level, msg: { title, body: body.join(' '), tag: 'morning', tab: mon ? 'week' : 'today' } };
}
const both = (a, b) => [...(a || []), ...(b || []).filter(x => !(a || []).some(y => y.d === x.d && (y.s || '') === (x.s || '') && y.t.toLowerCase() === x.t.toLowerCase()))].sort((x, y) => x.d + (x.s || '') < y.d + (y.s || '') ? -1 : 1);
const clean = p => { // keep only what the message needs
  const day = d => /^\d{4}-\d\d-\d\d$/.test(d), n = v => Math.max(0, Math.min(1000, Number(v) || 0)), list = (a, k) => (Array.isArray(a) ? a : []).slice(0, k);
  return { runGoal: n(p?.runGoal), runDays: Math.min(7, Math.round(n(p?.runDays))), gymGoal: p?.gymGoal == null ? null : n(p.gymGoal), weeks: Object.fromEntries(Object.entries(p?.weeks || {}).filter(([d, v]) => day(d) && Array.isArray(v)).slice(0, 60).map(([d, v]) => [d, [n(v[0]), n(v[1])]])),
    runs: list(p?.runs, 80).filter(r => day(r?.date)).map(r => ({ gid: r.gid ? String(r.gid).slice(0, 30) : undefined, date: r.date, v: n(r.v), sec: Number(r.sec) || 0 })), hidden: list(p?.hidden, 200).map(x => String(x).slice(0, 30)),
    todos: list(p?.todos, 30).filter(x => x && typeof x.t === 'string').map(x => ({ t: x.t.slice(0, 80), d: day(x.d) ? x.d : null })),
    events: list(p?.events, 60).filter(x => x && typeof x.t === 'string' && day(x.d) && day(x.ed) && (x.all || (/^\d\d:\d\d$/.test(x.s) && /^\d\d:\d\d$/.test(x.e)))).map(x => ({ t: x.t.slice(0, 80), d: x.d, ed: x.ed, ...(x.all ? { all: 1 } : { s: x.s, e: x.e }) })),
    fix: Object.fromEntries(Object.entries(p?.fix || {}).filter(([m, w]) => day(m) && w && typeof w === 'object').slice(0, 12).map(([m, w]) => [m, Object.fromEntries(Object.entries(w).filter(([d, f]) => day(d) && f).slice(0, 7).map(([d, f]) => [d, { ...(Array.isArray(f.run) && n(f.run[0]) ? { run: [n(f.run[0]), f.run[1] ? 1 : 0] } : {}), ...(['Push', 'Pull', 'Legs', 'Gym'].includes(f.gym) ? { gym: f.gym } : {}) }]))])),
    gym: list(p?.gym, 60).filter(g => day(g?.date)).map(g => ({ date: g.date, group: ['Push', 'Pull', 'Legs'].includes(g.group) ? g.group : null, n: n(g.n) || 1 })) };
};
export const makeMorning = ({ recovery, runs }) => class Morning {
  constructor(ctx, env) { this.db = ctx.storage; this.env = env; }
  async keys() { let k = await this.db.get('keys'); if (!k) { k = await newKeys(); await this.db.put('keys', k); } return k; }
  async fetch(req) {
    const u = new URL(req.url); try { if (u.pathname === '/backup') return await this.backup(req, u.searchParams); if (u.pathname === '/calendar') return await this.calendar(req, u.searchParams); } catch (e) { if (Array.isArray(e)) return Response.json({ error: e[1] }, { status: e[0] }); throw e; }
    if (u.pathname === '/keys') return Response.json(await this.keys()); // only reachable from the rest timer below, never from outside
    if (u.pathname === '/rest') return this.rest(await req.json());
    if (req.method === 'GET') { const me = await this.db.get('me'); return Response.json({ key: (await this.keys()).pub, on: !!me }); }
    const b = await req.json(), me = await this.db.get('me'), bad = t => Response.json({ error: t }, { status: 400 });
    if (b.off) { if (!me || !b.endpoint || me.sub.endpoint === b.endpoint) { await this.db.delete('me'); await this.db.deleteAlarm(); } return Response.json({ on: false }); }
    if (!goodSub(b.sub)) return bad('This phone\'s notifications aren\'t supported.');
    if (!b.take && me?.sub.endpoint !== b.sub.endpoint) return Response.json({ on: false }); // turned off, or moved to another phone
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time)) return bad('Pick a time.');
    try { local(0, b.tz); } catch { return bad('Unknown time zone.'); }
    const now = { sub: { endpoint: b.sub.endpoint, keys: { p256dh: b.sub.keys.p256dh, auth: b.sub.keys.auth } }, time: b.time, tz: b.tz, plan: clean(b.plan) };
    await this.db.put('me', now);
    if (!me || me.time !== now.time || me.tz !== now.tz || !await this.db.getAlarm()) { await this.plan(now); }
    if (b.test) { const { msg } = await this.make(now), st = await push(now.sub, await this.keys(), this.env.ALLOWED_ORIGIN, msg); if (st >= 300) return Response.json({ error: `Your phone's notification service refused it (${st}). Turn it off and on again.` }, { status: 502 }); }
    return Response.json({ on: true });
  }
  // Newest copy of each day. Keeps two weeks of days and the first of each month for a year.
  async backup(req, q) {
    const own = await this.db.get('owner'), list = async () => [...(await this.db.list({ prefix: 'bi:' })).values()].reverse(), day = q.get('day') || '', id = (q.get('id') || '').slice(0, 40);
    if (req.method === 'GET') {
      if (!day) return Response.json({ mine: !own || own === id, list: await list() });
      const info = await this.db.get('bi:' + day), data = info && await this.db.get('bd:' + day); if (!data) return Response.json({ error: 'That backup isn\'t there any more.' }, { status: 404 });
      return new Response(data, { headers: { 'Content-Type': 'application/octet-stream' } });
    }
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || !id) return Response.json({ error: 'Bad request' }, { status: 400 });
    if (own && own !== id && q.get('take') !== '1') return Response.json({ mine: false, list: (await list()).slice(0, 1) }); // another phone's backups: never overwrite them by accident
    const data = new Uint8Array(await req.arrayBuffer()); if (!data.length || data.length > 1900000) return Response.json({ error: 'The backup is too big.' }, { status: 413 });
    const key = own && own !== id && await this.db.get('bi:' + day); if (key) { await this.db.put('bd:' + day + 'x', await this.db.get('bd:' + day)); await this.db.put('bi:' + day + 'x', { ...key, day: day + 'x' }); } // taking over on the same day keeps the other phone's copy too
    await this.db.put({ ['bd:' + day]: data, ['bi:' + day]: { day, at: Date.now(), size: data.length, runs: Math.abs(+q.get('runs')) || 0, workouts: Math.abs(+q.get('workouts')) || 0 }, owner: id });
    const days = (await list()).map(x => x.day), months = new Set(), keep = new Set(days.slice(0, 14)); for (const d of [...days].reverse()) if (!months.has(d.slice(0, 7))) { months.add(d.slice(0, 7)); if (Date.now() - Date.parse(d.slice(0, 10)) < 370 * DAY) keep.add(d); }
    for (const d of days) if (!keep.has(d)) await this.db.delete(['bi:' + d, 'bd:' + d]);
    return Response.json({ mine: true, at: Date.now() });
  }
  async links() { const own = goodLink(this.env.CALENDAR_URL || ''); return [...new Set([...(await this.db.get('links') || []), ...(own ? [own] : [])])]; }
  async events(day, tz, maxAge) { // null when no calendar is connected
    const links = await this.links(); if (!links.length) return null;
    const had = await this.db.get('events'); if (had && had.tz === tz && had.day === day && had.n === links.length && Date.now() - had.at < maxAge) return had.list;
    try { const list = await read(links, day, tz); await this.db.put('events', { at: Date.now(), day, tz, n: links.length, list }); return list; } catch (e) { if (had && Date.now() - had.at < 2 * DAY && maxAge) return had.list; throw e; }
  }
  async calendar(req, q) {
    const tz = q.get('tz') || '', day = q.get('day') || ''; try { local(0, tz); if (!/^\d{4}-\d\d-\d\d$/.test(day) || isNaN(Date.parse(day))) throw 0; } catch { throw [400, 'Bad request']; }
    if (req.method === 'POST') {
      const b = await req.json(); await this.db.delete('events');
      if (b.off) { await this.db.delete('links'); return Response.json({ on: !!(await this.links()).length }); }
      const u = goodLink(b.url); if (!u) throw [400, this.env.CALENDAR_URL || !/calendar\.google\.com/.test(String(b.url)) ? 'That isn\'t a private Google or iCloud calendar link.' : 'That\'s a normal Google Calendar page. Use the "Secret address in iCal format", which ends in .ics.'];
      await read([u], day, tz); const l = await this.db.get('links') || []; if (!l.includes(u)) await this.db.put('links', [...l, u].slice(-4));
    }
    const list = await this.events(day, tz, req.method === 'POST' || q.get('fresh') ? 0 : 6e5);
    return Response.json({ on: !!list, bad: !!this.env.CALENDAR_URL && !goodLink(this.env.CALENDAR_URL), events: list || [] });
  }
  async plan(me) { // wake for whichever comes first: tomorrow's message or Sunday's look ahead
    const a = nextAt(Date.now(), me.time, me.tz, await this.db.get('sent')), b = nextSunday(Date.now(), me.tz, await this.db.get('sentWeek'));
    await this.db.put('tries', 0); await this.db.put('kind', b < a ? 'week' : 'day'); await this.db.setAlarm(Math.min(a, b));
  }
  async make(me, week) {
    const day = local(Date.now(), me.tz).date, since = new Date(Date.parse(day) - 60 * DAY).toISOString().slice(0, 10), end = new Date(Date.parse(day) + DAY).toISOString().slice(0, 10);
    const [a, b, c] = await Promise.allSettled([recovery(this.env, day), runs(this.env, new URLSearchParams({ start: 0, limit: 100, activityType: 'running', startDate: since, endDate: end })), this.events(day, me.tz, 3e5)]);
    const ev = both(c.value, me.plan?.events);
    if (week) return { day, msg: composeWeek(me, day, a.value?.days, b.value?.runs, ev) };
    return { day, ...compose(me, day, a.value?.days, b.value?.runs, ev, local(Date.now(), me.tz).time) };
  }
  // Rest timer: one message when the rest is over, for when the phone is locked. Lives in its own store, so it never touches the morning alarm.
  async rest(b) {
    const had = await this.db.get('rest'), id = Number(b.id) || 0;
    if (b.off) { if (had && had.id <= id) { await this.db.delete('rest'); await this.db.deleteAlarm(); } return Response.json({ on: false }); }
    const secs = Number(b.secs); if (!goodSub(b.sub) || !(secs >= 1 && secs <= 1200) || !id) return Response.json({ error: 'Bad request' }, { status: 400 });
    if (had && had.id > id) return Response.json({ on: true }); // an older request that arrived late
    await this.db.put('rest', { id, sub: { endpoint: b.sub.endpoint, keys: { p256dh: b.sub.keys.p256dh, auth: b.sub.keys.auth } }, body: String(b.body || '').slice(0, 120) });
    await this.db.setAlarm(Date.now() + secs * 1000 - 800); // a touch early, to cover delivery
    return Response.json({ on: true });
  }
  async alarm() {
    const r = await this.db.get('rest');
    if (r) {
      await this.db.delete('rest'); // once only: a late buzz is worse than none
      const k = await this.db.get('keys') || await (await this.env.MORNING.get(this.env.MORNING.idFromName('me')).fetch('https://x/keys')).json(); await this.db.put('keys', k);
      try { await push(r.sub, k, this.env.ALLOWED_ORIGIN, { title: 'Rest over', body: r.body || 'Time for your next set.', tag: 'rest', tab: 'gym' }, 60); } catch (e) { console.log('Rest push failed', String(e)); }
      return;
    }
    const me = await this.db.get('me'); if (!me) return;
    const week = await this.db.get('kind') === 'week', mark = week ? 'sentWeek' : 'sent', tries = await this.db.get('tries') || 0, { day, level, msg } = await this.make(me, week);
    const later = async () => { await this.db.put('tries', tries + 1); await this.db.setAlarm(Date.now() + WAIT); };
    if (await this.db.get(mark) !== day) {
      if (level === 'unknown' && tries < 3) return later();
      let st = 0; try { st = await push(me.sub, await this.keys(), this.env.ALLOWED_ORIGIN, msg); } catch (e) { console.log('Push failed', String(e)); }
      if (st === 404 || st === 410) { await this.db.delete('me'); return; }
      if ((!st || st === 429 || st >= 500) && tries < 6) return later();
      await this.db.put(mark, day);
    }
    await this.plan(me);
  }
};
