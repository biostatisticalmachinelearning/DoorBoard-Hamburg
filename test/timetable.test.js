import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { buildTimetable } from '../tools/gtfs.mjs';
import { serviceActive, timetableDepartures } from '../src/timetable.js';
import { localToMs } from '../src/time.js';

const GTFS = fileURLToPath(new URL('./fixtures/gtfs/', import.meta.url));
// Public central stop; the oracle numbers below were computed independently in Python from the same files.
const config = { stops: [{ label: 'Rathausmarkt', gtfsName: 'Rathausmarkt' }] };
const tt = await buildTimetable(GTFS, config);
const at = (y, m, d, hh, mm) => localToMs(y, m, d, hh, mm);
const hhmm = (ms) => new Date(ms).toLocaleTimeString('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });

test('weekly calendar plus added and removed dates', () => {
  const s = { w: '1111100', s: 20261120, e: 20271211, add: [20261206], rem: [20261202] };
  assert.equal(serviceActive(s, 20261201), true); // Tuesday
  assert.equal(serviceActive(s, 20261202), false); // removed
  assert.equal(serviceActive(s, 20261205), false); // Saturday
  assert.equal(serviceActive(s, 20261206), true); // added Sunday
  assert.equal(serviceActive(s, 20271213), false); // after end
});

test('builds a compact timetable for the configured stop', () => {
  assert.equal(tt.stops.length, 1);
  assert.equal(tt.stops[0].label, 'Rathausmarkt');
  assert.equal(tt.stops[0].deps.length, 1306);
  assert.deepEqual(tt.routes.map((r) => r[0]).sort(), ['105', '3']);
});

test('weekday, Saturday and holiday departures match the oracle', () => {
  const win = (y, m, d) => timetableDepartures(tt, 0, at(y, m, d, 8, 0), { windowMin: 60, max: 100 });
  const wed = win(2026, 12, 2);
  assert.equal(wed.length, 24);
  assert.deepEqual(wed.slice(0, 3).map((d) => [hhmm(d.planned), d.line, d.direction]), [
    ['08:03', '3', 'Stadionstraße'], ['08:04', '3', 'Kraftwerk Tiefstack'], ['08:05', '105', 'Lufthansa-Basis (Haupteingang)'],
  ]);
  assert.equal(win(2026, 12, 5).length, 13);
  assert.equal(win(2026, 12, 25).length, 7);
});

test('late trips from the previous service day appear after midnight', () => {
  const d = timetableDepartures(tt, 0, at(2026, 12, 2, 23, 50), { windowMin: 70, max: 100 });
  assert.deepEqual(d.slice(0, 6).map((x) => hhmm(x.planned)), ['23:55', '00:05', '00:15', '00:25', '00:45', '00:52']);
  assert.equal(d.length, 6);
});

test('timetable departures are marked scheduled, and lines can be filtered', () => {
  const d = timetableDepartures(tt, 0, at(2026, 12, 2, 8, 0), { windowMin: 60, max: 100, lines: ['105'] });
  assert.ok(d.length > 0 && d.every((x) => x.line === '105' && !x.live && x.delaySec === null && !x.cancelled));
});

import { nearbyStops, modeOf } from '../tools/gtfs.mjs';

test('maps hvv route types to modes', () => {
  assert.deepEqual([3, 702, 402, 109, 2, 1200, 1].map(modeOf), ['BUS', 'BUS', 'UBAHN', 'SBAHN', 'ZUG', 'FAEHRE', 'UBAHN']);
});

test('finds stops near a point, grouped by name, with distance, modes and lines', async () => {
  // Next to the Rathaus (public): Rathausmarkt is a few metres away.
  const near = await nearbyStops(GTFS, 53.5507, 9.9937, { radiusM: 500 });
  assert.equal(near[0].name, 'Rathausmarkt');
  assert.ok(near[0].distanceM < 60);
  assert.deepEqual(near[0].modes, ['BUS']);
  assert.deepEqual(near[0].lines, ['3', '105']);
  assert.equal(near[0].platforms.length, 5);
  assert.deepEqual(await nearbyStops(GTFS, 53.60, 10.10, { radiusM: 500 }), []);
});

test('a stop picked by platform IDs records the destinations it serves', async () => {
  const { buildBoardConfig } = await import('../tools/gtfs.mjs');
  const one = await buildTimetable(GTFS, { stops: [{ label: 'One platform', gtfsStopIds: ['de:02000:11003:3:110011'] }] });
  const cfg = buildBoardConfig({ stops: [{ label: 'One platform', gtfsStopIds: ['de:02000:11003:3:110011'] }] }, one);
  const expected = [...new Set(one.stops[0].deps.map((d) => one.headsigns[d[2]]))].sort();
  assert.deepEqual(cfg.stops[0].headsigns, expected);
  assert.ok(expected.length > 0);
  const all = buildBoardConfig({ stops: [{ label: 'All', gtfsName: 'Rathausmarkt' }] }, tt);
  assert.equal(all.stops[0].headsigns, undefined); // whole stop: no direction filter
});

test('splitDirections turns one stop into a card per platform, labelled by its main destination', async () => {
  const { expandSplitStops, labelSplitStops } = await import('../tools/gtfs.mjs');
  const cfg = await expandSplitStops(GTFS, { stops: [{ label: 'Rathausmarkt', gtfsName: 'Rathausmarkt', splitDirections: true }, { label: 'Other', gtfsName: 'Rathausmarkt' }] });
  const t = await buildTimetable(GTFS, cfg);
  const out = labelSplitStops(cfg, t);
  const split = out.config.stops.filter((s) => s.label.startsWith('Rathausmarkt → '));
  assert.ok(split.length >= 2, 'at least two directions');
  assert.ok(split.every((s) => s.gtfsStopIds.length === 1));
  assert.ok(out.timetable.stops.every((s) => s.deps.length > 0), 'platforms without departures are dropped');
  assert.equal(out.config.stops.at(-1).label, 'Other'); // unsplit stops stay as they are
  assert.equal(out.config.stops.length, out.timetable.stops.length);
});
