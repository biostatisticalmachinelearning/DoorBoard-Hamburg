#!/usr/bin/env node
// npm run nearby -- <lat> <lon> [radius metres]   (or: npm run nearby -- --home  to read private/home.json)
// Lists stops near a point, nearest first, and the nearest stop for each mode. Runs offline:
// the location never leaves this computer.

import { readFileSync } from 'node:fs';
import { nearbyStops } from './gtfs.mjs';
import { fetchLatestGtfs } from './download.mjs';

const args = process.argv.slice(2);
let lat, lon, radius;
if (args[0] === '--home') { ({ lat, lon } = JSON.parse(readFileSync('private/home.json', 'utf8'))); radius = +(args[1] ?? 3000); }
else { [lat, lon, radius] = [+args[0], +args[1], +(args[2] ?? 3000)]; }
if (!Number.isFinite(lat) || !Number.isFinite(lon)) { console.error('Usage: npm run nearby -- <lat> <lon> [radius m]  |  npm run nearby -- --home'); process.exit(1); }

const { dir } = await fetchLatestGtfs('private/gtfs');
const stops = await nearbyStops(dir, lat, lon, { radiusM: radius });
const NAMES = { UBAHN: 'U-Bahn', SBAHN: 'S-Bahn', ZUG: 'Regional train', BUS: 'Bus', FAEHRE: 'Ferry', TRAM: 'Tram' };
console.log('Nearest by mode:');
for (const m of Object.keys(NAMES)) {
  const s = stops.find((x) => x.modes.includes(m));
  if (s) console.log(`  ${NAMES[m].padEnd(15)} ${s.name}  (${s.distanceM} m)`);
}
console.log('\nAll stops by distance:');
for (const s of stops.slice(0, 40)) console.log(`  ${String(s.distanceM).padStart(5)} m  ${s.name}  [${s.modes.map((m) => NAMES[m] || m).join(', ')}]  lines: ${s.lines.join(', ')}`);
