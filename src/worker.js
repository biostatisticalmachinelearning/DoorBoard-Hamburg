// Cloudflare Worker: serves the board page (static assets) and /api/board, the only data endpoint.
//
// Secrets (wrangler secret put …): BOARD_TOKEN, and once HVV grants access GEOFOX_USER + GEOFOX_PASSWORD.
// KV binding BOARD, key "board": { config, timetable } from `npm run timetable` + `npm run upload`.
// Only the token holder can read data: HVV's terms don't allow passing their data on to third parties.

import { Geofox } from './geofox.js';
import { timetableDepartures } from './timetable.js';
import { alertsUrl, parseAlerts } from './weather.js';
import { forecastUrl, parseOpenMeteo, buildPanel } from './forecast.js';

const BOARD_FRESH_MS = 25_000;
const WEATHER_FRESH_MS = 10 * 60_000;
const BOARD_CONFIG_FRESH_MS = 5 * 60_000;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

async function tokenMatches(given, expected) {
  if (!given || !expected) return false;
  // Compare digests so the comparison takes the same time whatever the input.
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([given, expected].map((s) => crypto.subtle.digest('SHA-256', enc.encode(s))));
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export function createWorker({ fetch = globalThis.fetch, now = () => Date.now() } = {}) {
  // Per-isolate memory: with one user, requests mostly land on the same isolate, so this keeps HVV
  // to about one request per stop every 25 s however often the page asks.
  let boardCache = null;     // { at, body }
  let weatherCache = null;   // { at, body }
  let configCache = null;    // { at, value }
  let geofox = null;

  async function loadBoard(env) {
    if (configCache && now() - configCache.at < BOARD_CONFIG_FRESH_MS) return configCache.value;
    const raw = await env.BOARD.get('board');
    const value = raw ? JSON.parse(raw) : null;
    configCache = { at: now(), value };
    return value;
  }

  async function weather(config) {
    if (!config.location) return null;
    if (weatherCache && now() - weatherCache.at < WEATHER_FRESH_MS) {
      return { ...(weatherCache.forecast ? buildPanel(weatherCache.forecast, now()) : {}), alerts: weatherCache.body.alerts };
    }
    // Forecast (Open-Meteo) and DWD warnings (Bright Sky) are independent: one failing doesn't hide the other.
    const [f, a] = await Promise.allSettled([
      fetch(forecastUrl(config.location)).then((r) => { if (!r.ok) throw new Error(`forecast HTTP ${r.status}`); return r.json(); }),
      fetch(alertsUrl(config.location)).then((r) => { if (!r.ok) throw new Error(`warnings HTTP ${r.status}`); return r.json(); }),
    ]);
    if (f.status === 'rejected' && a.status === 'rejected') return weatherCache?.body ?? { problem: String(f.reason?.message || f.reason) };
    const forecast = f.status === 'fulfilled' ? parseOpenMeteo(f.value) : weatherCache?.forecast ?? null;
    const body = {
      ...(forecast ? buildPanel(forecast, now()) : {}),
      alerts: a.status === 'fulfilled' ? parseAlerts(a.value, config.lang || 'en') : weatherCache?.body?.alerts ?? [],
    };
    if (f.status === 'fulfilled') weatherCache = { at: now(), body, forecast };
    return body;
  }

  async function stopBoard(env, board, stop, i) {
    const t = now();
    const timetable = () => timetableDepartures(board.timetable, i, t, { lines: stop.lines });
    if (env.GEOFOX_USER && env.GEOFOX_PASSWORD) {
      geofox ??= new Geofox({ user: env.GEOFOX_USER, password: env.GEOFOX_PASSWORD, fetch });
      try {
        return { label: stop.label, source: 'live', departures: await geofox.departures(stop, t) };
      } catch (e) {
        return { label: stop.label, source: 'timetable', problem: String(e.message || e), departures: timetable() };
      }
    }
    return { label: stop.label, source: 'timetable', departures: timetable() };
  }

  async function boardResponse(env) {
    if (boardCache && now() - boardCache.at < BOARD_FRESH_MS) return json(boardCache.body);
    const board = await loadBoard(env);
    if (!board) return json({ error: 'No board configured yet: run `npm run timetable` and `npm run upload`.' }, 503);
    const [stops, w] = await Promise.all([
      Promise.all(board.config.stops.map((s, i) => stopBoard(env, board, s, i))),
      weather(board.config),
    ]);
    const body = {
      generatedAt: now(),
      stops,
      weather: w,
      timetableValidUntil: board.timetable?.feed?.end ?? null,
      attribution: 'Times: Hamburger Verkehrsverbund GmbH (hvv). Weather: Open-Meteo (DWD ICON). Warnings: Deutscher Wetterdienst via Bright Sky.',
    };
    boardCache = { at: now(), body };
    return json(body);
  }

  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api/')) {
        const auth = request.headers.get('authorization') || '';
        if (!(await tokenMatches(auth.replace(/^Bearer\s+/i, ''), env.BOARD_TOKEN))) return json({ error: 'unauthorised' }, 401);
        if (url.pathname === '/api/board') return boardResponse(env);
        return json({ error: 'not found' }, 404);
      }
      return env.ASSETS.fetch(request);
    },
  };
}

export default createWorker();
