// Europe/Berlin time helpers that work in Cloudflare Workers and Node (Intl only, no libraries).

export const ZONE = 'Europe/Berlin';

const fmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

/** Berlin wall-clock parts of an instant (ms since epoch). */
export function berlinParts(ms) {
  const p = {};
  for (const { type, value } of fmt.formatToParts(new Date(ms))) p[type] = value;
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour, mm: +p.minute, ss: +p.second };
}

/** Berlin's UTC offset in ms at an instant. */
function offsetMs(ms) {
  const p = berlinParts(ms);
  return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss) - Math.floor(ms / 1000) * 1000;
}

/** The instant of a Berlin wall-clock time. */
export function localToMs(y, m, d, hh = 0, mm = 0, ss = 0) {
  const guess = Date.UTC(y, m - 1, d, hh, mm, ss);
  const first = guess - offsetMs(guess);
  return guess - offsetMs(first);
}

/** yyyymmdd (number) of an instant in Berlin. */
export function berlinYmd(ms) {
  const p = berlinParts(ms);
  return p.y * 10000 + p.m * 100 + p.d;
}

const split = (ymd) => [Math.floor(ymd / 10000), Math.floor(ymd / 100) % 100, ymd % 100];

/** GTFS times count from "noon minus 12 h" of the service day, which differs from midnight on DST days. */
export function serviceDayBase(ymd) {
  const [y, m, d] = split(ymd);
  return localToMs(y, m, d, 12) - 12 * 3600_000;
}

export function addDaysYmd(ymd, n) {
  const [y, m, d] = split(ymd);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.getUTCFullYear() * 10000 + (t.getUTCMonth() + 1) * 100 + t.getUTCDate();
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayIndex(ymd) {
  const [y, m, d] = split(ymd);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}
