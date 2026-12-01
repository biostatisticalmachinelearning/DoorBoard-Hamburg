// Finds and downloads HVV's newest GTFS release from Hamburg's open-data portal (Transparenzportal).

import { mkdirSync, existsSync, createWriteStream } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const SEARCH = 'https://suche.transparenz.hamburg.de/api/3/action/package_search?q=hvv%20Fahrplandaten%20GTFS&sort=metadata_created%20desc&rows=5';

export async function latestRelease() {
  const res = await fetch(SEARCH);
  if (!res.ok) throw new Error(`Transparenzportal search: HTTP ${res.status}`);
  const { result } = await res.json();
  for (const p of result.results) {
    const zip = p.resources.find((r) => /zip/i.test(r.format || '') || /\.zip$/i.test(r.url));
    if (/GTFS/i.test(p.title) && zip) return { title: p.title, url: zip.url, published: p.metadata_created };
  }
  throw new Error('No HVV GTFS release found on the Transparenzportal');
}

/** Downloads and unzips the latest release into cacheDir/<release name>/, reusing it if already there. */
export async function fetchLatestGtfs(cacheDir) {
  const rel = await latestRelease();
  const name = rel.url.split('/').pop().replace(/\.zip$/i, '');
  const dir = join(cacheDir, name);
  if (existsSync(join(dir, 'stop_times.txt'))) return { ...rel, dir };
  mkdirSync(dir, { recursive: true });
  const zip = join(cacheDir, `${name}.zip`);
  console.error(`Downloading ${rel.title} (about 45 MB)…`);
  const res = await fetch(rel.url);
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(zip));
  // Only the files the board needs (skips the 140 MB shapes.txt).
  execFileSync('unzip', ['-o', '-q', zip, 'stops.txt', 'stop_times.txt', 'trips.txt', 'routes.txt', 'calendar.txt', 'calendar_dates.txt', 'feed_info.txt', '-d', dir]);
  return { ...rel, dir };
}
