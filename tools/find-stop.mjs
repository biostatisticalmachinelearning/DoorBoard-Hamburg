#!/usr/bin/env node
// npm run find-stop -- "Part of a stop name" [--gtfs <folder>]
// Lists matching stop names with their platforms and the lines that serve them, for private/config.json.

import { eachRow } from './gtfs.mjs';
import { fetchLatestGtfs } from './download.mjs';

const args = process.argv.slice(2);
const gi = args.indexOf('--gtfs');
const dir = gi >= 0 ? args[gi + 1] : (await fetchLatestGtfs('private/gtfs')).dir;
const query = args.filter((a, i) => i !== gi && i !== gi + 1).join(' ').toLowerCase();
if (!query) { console.error('Usage: npm run find-stop -- "Rathausmarkt"'); process.exit(1); }

const byName = new Map(); // name -> Set(stop_id)
const idToName = new Map();
await eachRow(dir, 'stops.txt', (r) => {
  if (!r.stop_name.toLowerCase().includes(query)) return;
  if (!byName.has(r.stop_name)) byName.set(r.stop_name, new Set());
  byName.get(r.stop_name).add(r.stop_id);
  idToName.set(r.stop_id, r.stop_name);
});
if (!byName.size) { console.log('No stops match.'); process.exit(0); }

const tripsAt = new Map(); // stop_id -> Set(trip_id)
await eachRow(dir, 'stop_times.txt', (r) => {
  if (!idToName.has(r.stop_id)) return;
  if (!tripsAt.has(r.stop_id)) tripsAt.set(r.stop_id, new Set());
  tripsAt.get(r.stop_id).add(r.trip_id);
});
const allTrips = new Set([...tripsAt.values()].flatMap((s) => [...s]));
const tripRoute = new Map();
await eachRow(dir, 'trips.txt', (r) => { if (allTrips.has(r.trip_id)) tripRoute.set(r.trip_id, r.route_id); });
const routeName = new Map();
await eachRow(dir, 'routes.txt', (r) => routeName.set(r.route_id, r.route_short_name));

for (const [name, ids] of byName) {
  console.log(`\n"${name}"  (use "gtfsName": "${name}" for all platforms)`);
  for (const id of ids) {
    const lines = [...new Set([...(tripsAt.get(id) ?? [])].map((t) => routeName.get(tripRoute.get(t))))].sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
    console.log(`  ${id}  lines: ${lines.join(', ') || '(none)'}`);
  }
}
