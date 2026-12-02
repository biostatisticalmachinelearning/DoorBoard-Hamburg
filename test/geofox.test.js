import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sign, gti, departureListRequest, parseDepartures, Geofox } from '../src/geofox.js';

test('signs with HMAC-SHA1, Base64 (RFC 2202 vector)', async () => {
  assert.equal(await sign('what do ya want for nothing?', 'Jefe'), '7/zfauXrL6LSdBbV8YTfnCWafHk=');
  assert.equal(await sign('{"version":63}', 'pässwort'), 'srB/TRlp5rnvF4P5C1+vM01hTKM=');
});

test('sends the exact bytes it signed, with the GTI auth headers', async () => {
  let seen;
  const fetch = async (url, init) => { seen = { url, init }; return Response.json({ returnCode: 'OK', results: [] }); };
  await gti('checkName', { theName: { name: 'Rathausmarkt', type: 'STATION' } }, { user: 'u', password: 'p', fetch });
  assert.equal(seen.url, 'https://gti.geofox.de/gti/public/checkName');
  assert.equal(seen.init.method, 'POST');
  const h = seen.init.headers;
  assert.equal(h['geofox-auth-user'], 'u');
  assert.equal(h['geofox-auth-type'], 'HmacSHA1');
  assert.match(h['Content-Type'], /^application\/json/);
  assert.equal(h['geofox-auth-signature'], await sign(seen.init.body, 'p'));
  assert.equal(JSON.parse(seen.init.body).version, 63);
});

test('a non-OK returnCode or HTTP error becomes an error with a readable message', async () => {
  const bad = async () => Response.json({ returnCode: 'ERROR_TEXT', errorText: 'Authentication failed' });
  await assert.rejects(gti('init', {}, { user: 'u', password: 'p', fetch: bad }), /Authentication failed/);
  const http = async () => new Response('nope', { status: 401 });
  await assert.rejects(gti('init', {}, { user: 'u', password: 'p', fetch: http }), /HTTP 401/);
});

test('builds a departureList request in Berlin time with realtime on', () => {
  const r = departureListRequest({ id: 'Master:11003', type: 'STATION' }, Date.parse('2026-12-02T07:05:00Z'), 20, 90);
  assert.deepEqual(r.time, { date: '02.12.2026', time: '08:05' });
  assert.equal(r.useRealtime, true);
  assert.equal(r.maxList, 20);
  assert.equal(r.maxTimeOffset, 90);
  assert.equal(r.station.id, 'Master:11003');
});

// Shape follows the GTI handbook (v63) departureList example; delay is in seconds.
const response = {
  returnCode: 'OK',
  time: { date: '02.12.2026', time: '08:05' },
  departures: [
    { line: { name: '3', direction: 'Kraftwerk Tiefstack', type: { simpleType: 'BUS' }, id: 'HHA-B:3_HHA-B' }, timeOffset: 2, delay: 120, serviceId: 1, platform: 'Pos. 1' },
    { line: { name: '105', direction: 'Lufthansa-Basis', type: { simpleType: 'BUS' } }, timeOffset: 5, serviceId: 2 },
    { line: { name: '3', direction: 'Stadionstraße', type: { simpleType: 'BUS' } }, timeOffset: 9, delay: 0, cancelled: true, serviceId: 3, realtimePlatform: 'Pos. 2', platform: 'Pos. 1' },
  ],
};

test('parses departures: planned + offset, delay seconds, live only with a delay value, cancellations', () => {
  const d = parseDepartures(response);
  assert.equal(d.length, 3);
  assert.equal(new Date(d[0].planned).toISOString(), '2026-12-02T07:07:00.000Z');
  assert.equal(new Date(d[0].expected).toISOString(), '2026-12-02T07:09:00.000Z');
  assert.deepEqual([d[0].line, d[0].direction, d[0].type, d[0].delaySec, d[0].live], ['3', 'Kraftwerk Tiefstack', 'BUS', 120, true]);
  assert.equal(d[1].live, false);
  assert.equal(d[1].delaySec, null);
  assert.equal(d[1].expected, d[1].planned);
  assert.equal(d[2].cancelled, true);
  assert.equal(d[2].platform, 'Pos. 2');
});

test('Geofox resolves a station name once, then reuses the id', async () => {
  const calls = [];
  const fetch = async (url, init) => {
    const m = url.split('/').pop();
    calls.push(m);
    if (m === 'checkName') return Response.json({ returnCode: 'OK', results: [{ id: 'Master:11003', name: 'Rathausmarkt', city: 'Hamburg', type: 'STATION' }] });
    return Response.json(response);
  };
  const g = new Geofox({ user: 'u', password: 'p', fetch });
  const stop = { name: 'Rathausmarkt', city: 'Hamburg' };
  const now = Date.parse('2026-12-02T07:05:00Z');
  await g.departures(stop, now);
  const d = await g.departures(stop, now);
  assert.deepEqual(calls, ['checkName', 'departureList', 'departureList']);
  assert.equal(d.length, 3);
});

test('Geofox filters to the configured lines', async () => {
  const fetch = async () => Response.json(response);
  const g = new Geofox({ user: 'u', password: 'p', fetch });
  const d = await g.departures({ geofoxId: 'Master:11003', lines: ['105'] }, Date.parse('2026-12-02T07:05:00Z'));
  assert.deepEqual(d.map((x) => x.line), ['105']);
});

test('a direction card keeps only live departures to its own destinations', async () => {
  const fetch = async () => Response.json(response);
  const g = new Geofox({ user: 'u', password: 'p', fetch });
  const stop = { geofoxId: 'Master:11003', headsigns: ['Kraftwerk Tiefstack', 'Stadionstraße'] };
  const d = await g.departures(stop, Date.parse('2026-12-02T07:05:00Z'));
  assert.deepEqual(d.map((x) => x.direction), ['Kraftwerk Tiefstack', 'Stadionstraße']);
});

test('destination matching ignores case, punctuation and spacing differences', async () => {
  const { sameDestination } = await import('../src/geofox.js');
  assert.ok(sameDestination('Hauptbahnhof/ZOB (Steintorwall)', 'hauptbahnhof zob steintorwall'));
  assert.ok(sameDestination('Bf. Altona', 'Bf Altona'));
  assert.ok(!sameDestination('Kraftwerk Tiefstack', 'Stadionstraße'));
});
