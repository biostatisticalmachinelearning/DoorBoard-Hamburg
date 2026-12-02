// HVV Geofox GTI client (API version 63). Every request body is signed with HMAC-SHA1 keyed by the
// password, so the password only ever lives on the relay. See the GTI handbook, sections 1.1–1.3, 2.2, 2.4.

import { berlinParts, localToMs } from './time.js';

export const GTI_BASE = 'https://gti.geofox.de/gti/public/';
const VERSION = 63;
const enc = new TextEncoder();

export async function sign(body, password) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(body)));
  let bin = '';
  for (const b of sig) bin += String.fromCharCode(b);
  return btoa(bin);
}

export class GtiError extends Error {}

/** POSTs a signed GTI request and returns the parsed JSON, or throws a GtiError. */
export async function gti(method, payload, { user, password, fetch = globalThis.fetch }) {
  const body = JSON.stringify({ version: VERSION, ...payload });
  const res = await fetch(GTI_BASE + method, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json;charset=UTF-8',
      Accept: 'application/json',
      'geofox-auth-user': user,
      'geofox-auth-type': 'HmacSHA1',
      'geofox-auth-signature': await sign(body, password),
      'X-Platform': 'web',
    },
    body,
  });
  if (!res.ok) throw new GtiError(`HVV answered HTTP ${res.status}`);
  const json = await res.json();
  if (json.returnCode !== 'OK') throw new GtiError(`HVV: ${json.errorText || json.errorDevInfo || json.returnCode}`);
  return json;
}

const pad = (n) => String(n).padStart(2, '0');

export function departureListRequest(station, nowMs, maxList, maxTimeOffset) {
  const p = berlinParts(nowMs);
  return {
    station,
    time: { date: `${pad(p.d)}.${pad(p.m)}.${p.y}`, time: `${pad(p.hh)}:${pad(p.mm)}` },
    maxList,
    maxTimeOffset,
    useRealtime: true,
  };
}

function gtiTimeToMs({ date, time }) {
  const [d, m, y] = date.split('.').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return localToMs(y, m, d, hh, mm);
}

/** Departures as the board shows them; a time is live only when HVV sent a delay for it. */
export function parseDepartures(resp) {
  const base = gtiTimeToMs(resp.time);
  return (resp.departures || []).map((d) => {
    const planned = base + (d.timeOffset || 0) * 60_000;
    const live = typeof d.delay === 'number';
    return {
      line: d.line?.name ?? '?',
      direction: d.line?.direction ?? '',
      type: d.line?.type?.simpleType ?? null,
      planned,
      expected: planned + (live ? d.delay * 1000 : 0),
      delaySec: live ? d.delay : null,
      live,
      cancelled: !!d.cancelled,
      extra: !!d.extra,
      platform: d.realtimePlatform || d.platform || null,
    };
  });
}

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** True when two destination texts name the same place, ignoring case, punctuation and spacing. */
export function sameDestination(a, b) {
  return norm(a) === norm(b);
}

export class Geofox {
  constructor({ user, password, fetch = globalThis.fetch }) {
    this.auth = { user, password, fetch };
    this.ids = new Map();
  }

  async stationFor(stop) {
    if (stop.geofoxId) return { id: stop.geofoxId, type: 'STATION' };
    const key = `${stop.name}|${stop.city || 'Hamburg'}`;
    if (!this.ids.has(key)) {
      const r = await gti('checkName', { theName: { name: stop.name, city: stop.city || 'Hamburg', type: 'STATION' }, maxList: 1 }, this.auth);
      const hit = r.results?.[0];
      if (!hit) throw new GtiError(`HVV doesn't know a stop called "${stop.name}"`);
      this.ids.set(key, { id: hit.id, name: hit.name, city: hit.city, type: 'STATION' });
    }
    return this.ids.get(key);
  }

  async departures(stop, nowMs, { max = 20, windowMin = 90 } = {}) {
    const station = await this.stationFor(stop);
    const resp = await gti('departureList', departureListRequest(station, nowMs, max, windowMin), this.auth);
    const all = parseDepartures(resp);
    // A direction card (one platform of a stop) keeps only departures to the destinations it serves.
    return all.filter((d) => (!stop.lines?.length || stop.lines.includes(d.line))
      && (!stop.headsigns?.length || stop.headsigns.some((h) => sameDestination(h, d.direction))));
  }
}
