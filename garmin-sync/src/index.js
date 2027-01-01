// Holds your Garmin Personal API key and hands your runs to Blue Line, and nothing else.
// Secrets (set in Cloudflare, never in this repo): GARMIN_API_KEY, SYNC_CODE
const GARMIN = 'https://personal.connectapi.garmin.com';
const PAGE = 100;
let cached = null; // { token, until }

async function digest(s) { return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))); }
async function same(a, b) { const [x, y] = await Promise.all([digest(a), digest(b)]); let d = 0; x.forEach((v, i) => d |= v ^ y[i]); return d === 0; }

async function token(env, fresh) {
  if (!fresh && cached && cached.until > Date.now()) return cached.token;
  const r = await fetch(GARMIN + '/personalapitoken-service/personal-api/personal-api-key/token', { method: 'POST', headers: { Authorization: 'ApiKey ' + env.GARMIN_API_KEY.trim() } });
  if (r.status === 401 || r.status === 403) throw [502, 'Garmin refused the key. It may have expired, so create a new one and update GARMIN_API_KEY in Cloudflare.'];
  if (!r.ok) throw [502, `Garmin sign-in failed (${r.status}). Try again later.`];
  const t = (await r.text()).trim().replace(/^"|"$/g, ''); // Garmin returns plain text
  cached = { token: t, until: Date.now() + 20 * 36e5 }; // valid for 24 hours, renewed at 20
  return t;
}
async function runs(env, q) {
  const url = GARMIN + '/activitylist-service/activities/search/activities?' + q;
  const get = async fresh => fetch(url, { headers: { Authorization: 'Bearer ' + await token(env, fresh), Accept: 'application/json' } });
  let r = await get(false); if (r.status === 401) r = await get(true);
  if (r.status === 429) throw [429, 'Garmin is limiting requests. Try again in a few minutes.'];
  if (!r.ok) throw [502, `Garmin returned an error (${r.status}).`];
  const list = await r.json(); if (!Array.isArray(list)) throw [502, 'Garmin sent something unexpected.'];
  return { more: list.length === PAGE, runs: list.filter(a => a.distance > 0 && a.startTimeLocal).map(a => ({ id: String(a.activityId), date: a.startTimeLocal.slice(0, 10), km: Math.round(a.distance / 10) / 100, sec: Math.round(a.movingDuration || a.duration || 0), hr: a.averageHR || null })) };
}
export default {
  async fetch(req, env) {
    const head = { 'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN, 'Access-Control-Allow-Headers': 'Authorization', 'Access-Control-Max-Age': '86400', Vary: 'Origin', 'Cache-Control': 'no-store' };
    const send = (o, status = 200) => Response.json(o, { status, headers: head });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: head });
    const url = new URL(req.url);
    if (req.method !== 'GET' || url.pathname !== '/runs') return send({ error: 'Blue Line Garmin sync is running. Paste this address into the app.' }, url.pathname === '/' ? 200 : 404);
    if (!env.GARMIN_API_KEY || !env.SYNC_CODE || env.SYNC_CODE.trim().length < 20) return send({ error: 'Add the GARMIN_API_KEY and SYNC_CODE secrets in Cloudflare.' }, 503);
    if (!await same((req.headers.get('Authorization') || '').replace(/^Bearer /, ''), env.SYNC_CODE.trim())) return send({ error: 'The sync code doesn\'t match the one in Cloudflare.' }, 401);
    const start = Number(url.searchParams.get('start') || 0), since = url.searchParams.get('since');
    if (!Number.isInteger(start) || start < 0 || (since && !/^\d{4}-\d\d-\d\d$/.test(since))) return send({ error: 'Bad request' }, 400);
    const q = new URLSearchParams({ start, limit: PAGE, activityType: 'running' });
    if (since) { q.set('startDate', since); q.set('endDate', new Date(Date.now() + 864e5).toISOString().slice(0, 10)); }
    try { return send(await runs(env, q)); }
    catch (e) { return Array.isArray(e) ? send({ error: e[1] }, e[0]) : send({ error: 'Could not reach Garmin. Try again later.' }, 502); }
  }
};
