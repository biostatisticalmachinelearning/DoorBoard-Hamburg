// Scheduled departures from the compact timetable that tools/gtfs.mjs builds from HVV's open GTFS.
//
// Compact format:
//   routes:    [[shortName, routeType, colour, textColour]]
//   headsigns: [text]
//   services:  [{ w: "1111100" (Mon…Sun), s: startYmd, e: endYmd, add: [ymd], rem: [ymd] }]
//   stops:     [{ label, deps: [[secondsFromServiceDay, routeIdx, headsignIdx, serviceIdx]] }]

import { berlinYmd, serviceDayBase, addDaysYmd, weekdayIndex } from './time.js';

export function serviceActive(svc, ymd) {
  if (svc.add?.includes(ymd)) return true;
  if (svc.rem?.includes(ymd)) return false;
  return ymd >= svc.s && ymd <= svc.e && svc.w[weekdayIndex(ymd)] === '1';
}

// hvv's GTFS uses 3 bus, 702 express bus, 402 U-Bahn, 109 S-Bahn, 2 regional train, 1200 ferry.
const ROUTE_TYPE = { 0: 'TRAM', 1: 'UBAHN', 2: 'ZUG', 3: 'BUS', 4: 'FAEHRE', 106: 'ZUG', 109: 'SBAHN', 400: 'UBAHN', 401: 'UBAHN', 402: 'UBAHN', 700: 'BUS', 702: 'BUS', 715: 'BUS', 1000: 'FAEHRE', 1200: 'FAEHRE' };

/** Departures at stop index `stopIdx` from `nowMs` to `nowMs + windowMin`, soonest first. */
export function timetableDepartures(tt, stopIdx, nowMs, { windowMin = 90, max = 20, lines } = {}) {
  const stop = tt.stops[stopIdx];
  if (!stop) return [];
  const end = nowMs + windowMin * 60_000;
  const today = berlinYmd(nowMs);
  const out = [];
  // Trips from yesterday's service day can run past midnight (times beyond 24:00).
  for (const ymd of [addDaysYmd(today, -1), today]) {
    const base = serviceDayBase(ymd);
    const active = tt.services.map((s) => serviceActive(s, ymd));
    for (const [sec, r, h, s] of stop.deps) {
      if (!active[s]) continue;
      const t = base + sec * 1000;
      if (t < nowMs || t >= end) continue;
      const [name, type, colour, textColour] = tt.routes[r];
      if (lines?.length && !lines.includes(name)) continue;
      out.push({
        line: name, direction: tt.headsigns[h], type: ROUTE_TYPE[type] ?? null, colour, textColour,
        planned: t, expected: t, delaySec: null, live: false, cancelled: false, extra: false, platform: null,
      });
    }
  }
  out.sort((a, b) => a.planned - b.planned);
  return out.slice(0, max);
}
