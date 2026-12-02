#!/usr/bin/env node
// npm run timetable [-- --gtfs <unzipped GTFS folder>]
// Reads private/config.json, builds private/board.json ({ config, timetable }) for `npm run upload`.
// Without --gtfs it downloads HVV's newest timetable into private/gtfs/.

import { readFileSync, writeFileSync } from 'node:fs';
import { buildTimetable, buildBoardConfig, expandSplitStops, labelSplitStops } from './gtfs.mjs';
import { fetchLatestGtfs } from './download.mjs';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const configPath = opt('--config') ?? 'private/config.json';
const out = opt('--out') ?? 'private/board.json';

const rawConfig = JSON.parse(readFileSync(configPath, 'utf8'));
if (!rawConfig.stops?.length) throw new Error(`${configPath} has no stops`);

let dir = opt('--gtfs');
if (!dir) {
  const rel = await fetchLatestGtfs('private/gtfs');
  console.error(`Using ${rel.title}`);
  dir = rel.dir;
}

const t0 = Date.now();
const expanded = await expandSplitStops(dir, rawConfig);
const { config, timetable } = labelSplitStops(expanded, await buildTimetable(dir, expanded));
const board = { config: buildBoardConfig(config, timetable), timetable };
const text = JSON.stringify(board);
writeFileSync(out, text);
console.error(`Wrote ${out}: ${timetable.stops.map((s) => `${s.label} ${s.deps.length} departures`).join(', ')}; `
  + `${(text.length / 1024).toFixed(0)} KB; timetable valid until ${timetable.feed?.end ?? '?'}; ${((Date.now() - t0) / 1000).toFixed(0)} s.`);
