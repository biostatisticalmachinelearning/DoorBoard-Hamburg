import { test } from 'node:test';
import assert from 'node:assert/strict';
import { berlinParts, berlinYmd, localToMs, serviceDayBase, addDaysYmd, weekdayIndex } from '../src/time.js';

test('converts Berlin wall-clock time to an instant in winter and summer', () => {
  assert.equal(new Date(localToMs(2026, 12, 2, 8, 0)).toISOString(), '2026-12-02T07:00:00.000Z');
  assert.equal(new Date(localToMs(2026, 7, 1, 8, 0)).toISOString(), '2026-07-01T06:00:00.000Z');
});

test('reads Berlin wall-clock parts from an instant', () => {
  const p = berlinParts(Date.parse('2026-12-01T23:30:00Z'));
  assert.deepEqual([p.y, p.m, p.d, p.hh, p.mm], [2026, 12, 2, 0, 30]);
  assert.equal(berlinYmd(Date.parse('2026-12-01T23:30:00Z')), 20261202);
});

test('GTFS service day starts at noon minus 12 h, also on DST change days', () => {
  // 29 March 2026: clocks go forward at 02:00, so "noon minus 12 h" is 23:00 the evening before.
  assert.equal(new Date(serviceDayBase(20260329)).toISOString(), '2026-03-28T22:00:00.000Z'); // 23:00 CET
  assert.equal(new Date(serviceDayBase(20261202)).toISOString(), '2026-12-01T23:00:00.000Z');
  // 25:18 on 2 Dec is 01:18 on 3 Dec.
  assert.equal(new Date(serviceDayBase(20261202) + (25 * 3600 + 18 * 60) * 1000).toISOString(), '2026-12-03T00:18:00.000Z');
});

test('date arithmetic on yyyymmdd numbers', () => {
  assert.equal(addDaysYmd(20261231, 1), 20270101);
  assert.equal(addDaysYmd(20270301, -1), 20270228);
  assert.equal(weekdayIndex(20261202), 2); // Wednesday, Monday = 0
});
