import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAlerts } from '../src/weather.js';

// Field names follow Bright Sky's /alerts documentation (DWD warnings); content is invented.
const alerts = {
  alerts: [
    { severity: 'minor', event_en: 'frost', headline_en: 'Official WARNING of FROST', headline_de: 'Amtliche WARNUNG vor FROST', description_en: 'Frost between -1 and -4 °C.', effective: '2026-12-01T10:00:00+01:00', expires: '2026-12-02T10:00:00+01:00', onset: '2026-12-01T22:00:00+01:00' },
    { severity: 'severe', event_en: 'storm', headline_en: 'Official WARNING of STORM', headline_de: 'Amtliche WARNUNG vor STURMBÖEN', description_en: '', description_de: 'Sturmböen bis 85 km/h.', effective: '2026-12-01T10:00:00+01:00', expires: '2026-12-01T20:00:00+01:00', onset: '2026-12-01T12:00:00+01:00' },
  ],
};

test('parses DWD alerts, most severe first, with German text as fallback', () => {
  const a = parseAlerts(alerts, 'en');
  assert.deepEqual(a.map((x) => x.severity), ['severe', 'minor']);
  assert.equal(a[0].headline, 'Official WARNING of STORM');
  assert.equal(a[0].description, 'Sturmböen bis 85 km/h.');
  assert.equal(parseAlerts(alerts, 'de')[1].headline, 'Amtliche WARNUNG vor FROST');
});
