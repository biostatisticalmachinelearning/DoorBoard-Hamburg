import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { buildTimetable } from '../tools/gtfs.mjs';
import { createWorker } from '../src/worker.js';
import { localToMs } from '../src/time.js';

const GTFS = fileURLToPath(new URL('./fixtures/gtfs/', import.meta.url));
const board = {
  config: { location: { lat: 53.55, lon: 10.0 }, lang: 'en', stops: [{ label: 'Rathausmarkt', name: 'Rathausmarkt', city: 'Hamburg', geofoxId: 'Master:11003' }] },
  timetable: await buildTimetable(GTFS, { stops: [{ label: 'Rathausmarkt', gtfsName: 'Rathausmarkt' }] }),
};
const kv = { get: async (k) => (k === 'board' ? JSON.stringify(board) : null) };
const assets = { fetch: async () => new Response('<html>page</html>', { headers: { 'content-type': 'text/html' } }) };
const now = localToMs(2026, 12, 2, 8, 0);
const forecast = JSON.parse(readFileSync(new URL('./fixtures/openmeteo_hamburg_center.json', import.meta.url)));

function fakeUpstream({ gtiFails = false } = {}) {
  const calls = { gti: 0, weather: 0 };
  const fetch = async (url) => {
    url = String(url);
    if (url.startsWith('https://gti.geofox.de/')) {
      calls.gti++;
      if (gtiFails) return new Response('down', { status: 503 });
      return Response.json({ returnCode: 'OK', time: { date: '02.12.2026', time: '08:00' }, departures: [{ line: { name: '3', direction: 'Kraftwerk Tiefstack', type: { simpleType: 'BUS' } }, timeOffset: 4, delay: 60 }] });
    }
    if (url.startsWith('https://api.brightsky.dev/alerts')) { calls.weather++; return Response.json({ alerts: [] }); }
    if (url.startsWith('https://api.open-meteo.com/')) { calls.weather++; return Response.json(forecast); }
    throw new Error('unexpected ' + url);
  };
  return { fetch, calls };
}

const req = (path, token) => new Request('https://board.example' + path, token ? { headers: { authorization: 'Bearer ' + token } } : {});

test('the page is served without a token, the API needs one', async () => {
  const w = createWorker({ fetch: fakeUpstream().fetch, now: () => now });
  const env = { BOARD: kv, ASSETS: assets, BOARD_TOKEN: 'secret-token' };
  assert.equal((await w.fetch(req('/'), env)).status, 200);
  assert.equal((await w.fetch(req('/api/board'), env)).status, 401);
  assert.equal((await w.fetch(req('/api/board', 'wrong'), env)).status, 401);
  assert.equal((await w.fetch(req('/api/board', 'secret-token'), env)).status, 200);
});

test('without HVV credentials it serves the timetable', async () => {
  const up = fakeUpstream();
  const w = createWorker({ fetch: up.fetch, now: () => now });
  const res = await w.fetch(req('/api/board', 't'), { BOARD: kv, ASSETS: assets, BOARD_TOKEN: 't' });
  const b = await res.json();
  assert.equal(b.stops[0].source, 'timetable');
  assert.equal(b.stops[0].departures[0].line, '3');
  assert.equal(b.stops[0].departures[0].live, false);
  assert.equal(up.calls.gti, 0);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('with HVV credentials it serves live times, cached for 25 s', async () => {
  const up = fakeUpstream();
  let t = now;
  const w = createWorker({ fetch: up.fetch, now: () => t });
  const env = { BOARD: kv, ASSETS: assets, BOARD_TOKEN: 't', GEOFOX_USER: 'u', GEOFOX_PASSWORD: 'p' };
  const b = await (await w.fetch(req('/api/board', 't'), env)).json();
  assert.equal(b.stops[0].source, 'live');
  assert.equal(b.stops[0].departures[0].delaySec, 60);
  t += 10_000;
  await w.fetch(req('/api/board', 't'), env);
  assert.equal(up.calls.gti, 1);
  t += 20_000;
  await w.fetch(req('/api/board', 't'), env);
  assert.equal(up.calls.gti, 2);
  assert.equal(up.calls.weather, 2); // forecast + warnings once; cached for 10 minutes
  assert.equal(b.weather.hours.length, 12);
  assert.equal(b.weather.precipSummary, 'Rain likely until 10'); // at 08:00 it's already raining
});

test('if HVV fails it falls back to the timetable and says why', async () => {
  const w = createWorker({ fetch: fakeUpstream({ gtiFails: true }).fetch, now: () => now });
  const env = { BOARD: kv, ASSETS: assets, BOARD_TOKEN: 't', GEOFOX_USER: 'u', GEOFOX_PASSWORD: 'p' };
  const b = await (await w.fetch(req('/api/board', 't'), env)).json();
  assert.equal(b.stops[0].source, 'timetable');
  assert.match(b.stops[0].problem, /HTTP 503/);
  assert.ok(b.stops[0].departures.length > 0);
});

test('reports a missing board config clearly', async () => {
  const w = createWorker({ fetch: fakeUpstream().fetch, now: () => now });
  const env = { BOARD: { get: async () => null }, ASSETS: assets, BOARD_TOKEN: 't' };
  const res = await w.fetch(req('/api/board', 't'), env);
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /npm run upload/);
});
