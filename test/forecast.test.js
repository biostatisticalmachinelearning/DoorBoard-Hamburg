import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseOpenMeteo, buildPanel, precipSummary, windSummary, weatherIcon, description } from '../src/forecast.js';
import { localToMs } from '../src/time.js';

// Real Open-Meteo response for central Hamburg (public coordinates), fetched 2 Dec 2026 00:30.
const json = JSON.parse(readFileSync(new URL('./fixtures/openmeteo_hamburg_center.json', import.meta.url)));
const fc = parseOpenMeteo(json);
const now = localToMs(2026, 12, 2, 0, 40);

test('parses current conditions, hours and days in Hamburg time', () => {
  assert.equal(fc.current.temp, 1.3);
  assert.equal(fc.current.feels, -2.2);
  assert.equal(fc.current.isDay, false);
  assert.equal(fc.hours.length, 48);
  assert.equal(new Date(fc.hours[0].t).toISOString(), '2026-12-01T23:00:00.000Z'); // 00:00 in Hamburg
  assert.equal(fc.hours[5].prob, 55);
  assert.equal(new Date(fc.days[0].sunrise).toISOString(), '2026-12-02T07:14:00.000Z');
});

test('WMO codes map to the same icons and words as DoorBoard SF', () => {
  assert.deepEqual([0, 2, 3, 61, 65, 80, 95, 71, 45, 51].map(weatherIcon),
    ['CLEAR', 'PARTLY_CLOUDY', 'CLOUDY', 'RAIN', 'HEAVY_RAIN', 'SHOWERS', 'THUNDERSTORM', 'SNOW', 'FOG', 'DRIZZLE']);
  assert.equal(description(0, true), 'Sunny');
  assert.equal(description(0, false), 'Clear');
});

test('rain summary: likely block in 24-hour time, "until" when it is raining now, none when dry', () => {
  // Next 12 hours: 0 0 0 3 20 55 55 80 68 55 28 15 % -> likely from 05 to 10.
  assert.equal(precipSummary(fc.hours, now), 'Rain likely 05–10');
  const wetNow = fc.hours.map((h, i) => (i === 0 ? { ...h, prob: 60 } : h));
  assert.match(precipSummary(wetNow, now), /^Rain likely until 01 and 05–10$/);
  assert.equal(precipSummary(fc.hours.map((h) => ({ ...h, prob: 5 })), now), 'No rain expected');
  const chance = fc.hours.map((h) => ({ ...h, prob: h.prob >= 50 ? 30 : h.prob }));
  assert.match(precipSummary(chance, now), /^Chance of rain /);
});

test('wind summary in km/h, gusts only when over the windy threshold', () => {
  const hours = fc.hours.slice(0, 12);
  const lo = Math.round(Math.min(...hours.map((h) => h.wind)));
  const hi = Math.round(Math.max(...hours.map((h) => h.wind)));
  assert.equal(windSummary(hours.map((h) => ({ ...h, gust: 20 }))), `Wind ${lo}–${hi} km/h`);
  const gusty = hours.map((h, i) => ({ ...h, gust: i === 3 ? 52 : 20 }));
  assert.equal(windSummary(gusty), `Wind ${lo}–${hi} km/h, gusts to 52 around 03`);
  assert.equal(windSummary(hours.map((h) => ({ ...h, wind: 1 }))), 'Calm');
});

test('panel: 12 hours from this hour, high/low, rain jacket, current reading', () => {
  const p = buildPanel(fc, now);
  assert.equal(p.hours.length, 12);
  assert.equal(p.hours[0].label, '00');
  assert.equal(p.now.temp, 1.3);
  assert.equal(p.now.condition, 'Cloudy');
  assert.equal(p.high, json.daily.temperature_2m_max[0]);
  assert.equal(p.low, json.daily.temperature_2m_min[0]);
  assert.equal(p.rainJacket, true);
  assert.equal(p.precipSummary, 'Rain likely 05–10');
  assert.equal(p.sunrise, fc.days[0].sunrise);
});

test('an old "current" reading is replaced by this hour\'s forecast', () => {
  const later = localToMs(2026, 12, 2, 9, 10);
  const p = buildPanel(fc, later);
  assert.equal(p.hours[0].label, '09');
  assert.equal(p.now.temp, fc.hours[9].temp);
  assert.equal(p.now.feels, fc.hours[9].temp);
});
