// Builds the compact timetable (see src/timetable.js) for the configured stops from an HVV GTFS folder.
// Streams stop_times.txt (~200 MB) line by line, so it runs in a couple of minutes with little memory.

import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';

/** Splits one CSV line, handling quoted fields and doubled quotes. */
export function parseCsvLine(line) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

/** Calls onRow(objectByHeader) for each row of a GTFS file. */
export async function eachRow(dir, file, onRow) {
  const rl = createInterface({ input: createReadStream(join(dir, file), 'utf8'), crlfDelay: Infinity });
  let header = null;
  for await (let line of rl) {
    if (!header) { header = parseCsvLine(line.replace(/^﻿/, '')); continue; }
    if (!line) continue;
    const f = parseCsvLine(line);
    const row = {};
    header.forEach((h, i) => { row[h] = f[i]; });
    onRow(row);
  }
}

const secs = (t) => { const [h, m, s] = t.split(':').map(Number); return h * 3600 + m * 60 + (s || 0); };

/**
 * config.stops[i]: { label, gtfsName? (exact stop_name, all platforms), gtfsStopIds? [...], lines? [...] }
 */
export async function buildTimetable(dir, config) {
  const stopIdTo = new Map(); // stop_id -> stop index
  await eachRow(dir, 'stops.txt', (r) => {
    config.stops.forEach((s, i) => {
      if ((s.gtfsStopIds && s.gtfsStopIds.includes(r.stop_id)) || (s.gtfsName && r.stop_name === s.gtfsName)) stopIdTo.set(r.stop_id, i);
    });
  });
  config.stops.forEach((s, i) => {
    if (![...stopIdTo.values()].includes(i)) throw new Error(`No GTFS stop matches "${s.label}" (gtfsName/gtfsStopIds); try npm run find-stop`);
  });

  const raw = config.stops.map(() => []); // [sec, trip_id]
  await eachRow(dir, 'stop_times.txt', (r) => {
    const i = stopIdTo.get(r.stop_id);
    if (i === undefined || r.pickup_type === '1' || !r.departure_time) return;
    raw[i].push([secs(r.departure_time), r.trip_id]);
  });
  const wantedTrips = new Set(raw.flat().map(([, t]) => t));

  const trips = new Map();
  await eachRow(dir, 'trips.txt', (r) => { if (wantedTrips.has(r.trip_id)) trips.set(r.trip_id, r); });
  const wantedRoutes = new Set([...trips.values()].map((t) => t.route_id));
  const wantedServices = new Set([...trips.values()].map((t) => t.service_id));

  const routesById = new Map();
  await eachRow(dir, 'routes.txt', (r) => { if (wantedRoutes.has(r.route_id)) routesById.set(r.route_id, r); });

  const services = new Map();
  const svc = (id) => { if (!services.has(id)) services.set(id, { w: '0000000', s: 0, e: 0, add: [], rem: [] }); return services.get(id); };
  await eachRow(dir, 'calendar.txt', (r) => {
    if (!wantedServices.has(r.service_id)) return;
    const s = svc(r.service_id);
    s.w = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((d) => r[d]).join('');
    s.s = +r.start_date; s.e = +r.end_date;
  });
  await eachRow(dir, 'calendar_dates.txt', (r) => {
    if (!wantedServices.has(r.service_id)) return;
    (r.exception_type === '1' ? svc(r.service_id).add : svc(r.service_id).rem).push(+r.date);
  });

  let feed = null;
  try { await eachRow(dir, 'feed_info.txt', (r) => { feed = { start: +r.feed_start_date, end: +r.feed_end_date, version: r.feed_version }; }); } catch { /* optional */ }

  const index = (arr, map, key, make) => { if (!map.has(key)) { map.set(key, arr.length); arr.push(make()); } return map.get(key); };
  const routes = [], routeIdx = new Map(), headsigns = [], headIdx = new Map(), svcList = [], svcIdx = new Map();
  const stops = config.stops.map((s, i) => {
    const deps = raw[i].map(([sec, tid]) => {
      const t = trips.get(tid);
      const r = routesById.get(t.route_id);
      return [
        sec,
        index(routes, routeIdx, t.route_id, () => [r.route_short_name, +r.route_type, r.route_color || null, r.route_text_color || null]),
        index(headsigns, headIdx, t.trip_headsign, () => t.trip_headsign),
        index(svcList, svcIdx, t.service_id, () => svc(t.service_id)),
      ];
    }).sort((a, b) => a[0] - b[0]);
    return { label: s.label, deps };
  });
  return { v: 1, feed, routes, headsigns, services: svcList, stops };
}

/** GTFS route_type (basic and extended) to the mode names the board uses. */
export function modeOf(routeType) {
  const t = Number(routeType);
  if (t === 1 || (t >= 400 && t <= 405)) return 'UBAHN';
  if (t === 109) return 'SBAHN';
  if (t === 2 || (t >= 100 && t <= 117)) return 'ZUG';
  if (t === 3 || (t >= 700 && t <= 716) || t === 200 || t === 1500) return 'BUS';
  if (t === 4 || t === 1000 || t === 1200) return 'FAEHRE';
  if (t === 0 || (t >= 900 && t <= 906)) return 'TRAM';
  return 'OTHER';
}

const MODE_ORDER = ['UBAHN', 'SBAHN', 'ZUG', 'BUS', 'FAEHRE', 'TRAM', 'OTHER'];

function metres(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180, R = 6371000;
  const dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Stops within radiusM of a point, grouped by stop name, nearest first. Runs offline on the GTFS files. */
export async function nearbyStops(dir, lat, lon, { radiusM = 1000 } = {}) {
  const groups = new Map(); // name -> { name, distanceM, platforms: [{id, distanceM}] }
  const stopName = new Map();
  await eachRow(dir, 'stops.txt', (r) => {
    const d = metres(lat, lon, +r.stop_lat, +r.stop_lon);
    if (!(d <= radiusM)) return;
    if (!groups.has(r.stop_name)) groups.set(r.stop_name, { name: r.stop_name, distanceM: d, platforms: [] });
    const g = groups.get(r.stop_name);
    g.distanceM = Math.min(g.distanceM, d);
    g.platforms.push({ id: r.stop_id, distanceM: Math.round(d) });
    stopName.set(r.stop_id, r.stop_name);
  });
  if (!groups.size) return [];
  const tripsAt = new Map(); // name -> Set(trip)
  await eachRow(dir, 'stop_times.txt', (r) => {
    const n = stopName.get(r.stop_id);
    if (n === undefined) return;
    if (!tripsAt.has(n)) tripsAt.set(n, new Set());
    tripsAt.get(n).add(r.trip_id);
  });
  const allTrips = new Set([...tripsAt.values()].flatMap((s) => [...s]));
  const tripRoute = new Map();
  await eachRow(dir, 'trips.txt', (r) => { if (allTrips.has(r.trip_id)) tripRoute.set(r.trip_id, r.route_id); });
  const routes = new Map();
  await eachRow(dir, 'routes.txt', (r) => routes.set(r.route_id, r));
  return [...groups.values()].map((g) => {
    const rs = [...new Set([...(tripsAt.get(g.name) ?? [])].map((t) => tripRoute.get(t)))].map((id) => routes.get(id)).filter(Boolean);
    return {
      name: g.name,
      distanceM: Math.round(g.distanceM),
      modes: [...new Set(rs.map((r) => modeOf(r.route_type)))].sort((a, b) => MODE_ORDER.indexOf(a) - MODE_ORDER.indexOf(b)),
      lines: [...new Set(rs.map((r) => r.route_short_name))].sort((a, b) => a.localeCompare(b, 'de', { numeric: true })),
      platforms: g.platforms.sort((a, b) => a.distanceM - b.distanceM),
    };
  }).filter((g) => g.lines.length).sort((a, b) => a.distanceM - b.distanceM);
}
