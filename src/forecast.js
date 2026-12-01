// Weather from Open-Meteo (free, no key; uses DWD's ICON model for Germany), summarised the same way as
// DoorBoard SF's weather card: rain and wind sentences, a rain-jacket chip, and a 12-hour strip.

import { localToMs, berlinParts } from './time.js';

const BASE = 'https://api.open-meteo.com/v1/forecast';
const LIKELY = 50;
const CHANCE = 20;
const WINDOW_HOURS = 12;
export const RAIN_JACKET_PERCENT = 30;
export const WINDY_GUST_KMH = 40;
const MEASURABLE_MM = 0.25;
const UV_THRESHOLD = 6;
const STALE_CURRENT_MS = 90 * 60_000;

export function forecastUrl({ lat, lon }) {
  return `${BASE}?latitude=${lat}&longitude=${lon}`
    + '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,is_day'
    + '&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,is_day'
    + '&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min,uv_index_max'
    + '&timezone=Europe%2FBerlin&forecast_days=2';
}

/** "2026-12-02T08:14" (Hamburg local) -> ms. */
function local(s) {
  const [d, t = '00:00'] = s.split('T');
  const [y, m, day] = d.split('-').map(Number);
  const [hh, mm] = t.split(':').map(Number);
  return localToMs(y, m, day, hh, mm);
}

export function parseOpenMeteo(json) {
  const c = json.current ?? {};
  const h = json.hourly ?? {};
  const d = json.daily ?? {};
  const at = (arr, i, dflt = null) => (arr && arr[i] != null ? arr[i] : dflt);
  return {
    current: {
      temp: c.temperature_2m,
      feels: c.apparent_temperature ?? c.temperature_2m,
      code: c.weather_code ?? 3,
      wind: c.wind_speed_10m ?? 0,
      gust: c.wind_gusts_10m ?? 0,
      isDay: (c.is_day ?? 1) >= 1,
      t: c.time ? local(c.time) : null,
    },
    hours: (h.time ?? []).map((t, i) => ({
      t: local(t),
      temp: at(h.temperature_2m, i),
      prob: Math.round(at(h.precipitation_probability, i, 0)),
      precip: at(h.precipitation, i, 0),
      code: at(h.weather_code, i, 3),
      wind: at(h.wind_speed_10m, i, 0),
      gust: at(h.wind_gusts_10m, i, 0),
      isDay: at(h.is_day, i, 1) >= 1,
    })).filter((x) => x.temp != null),
    days: (d.time ?? []).map((t, i) => ({
      date: t,
      high: at(d.temperature_2m_max, i),
      low: at(d.temperature_2m_min, i),
      sunrise: d.sunrise?.[i] ? local(d.sunrise[i]) : null,
      sunset: d.sunset?.[i] ? local(d.sunset[i]) : null,
      uv: at(d.uv_index_max, i),
    })),
  };
}

/** WMO weather codes (Open-Meteo's weather_code), same grouping as DoorBoard SF. */
export function weatherIcon(code) {
  if (code === 0) return 'CLEAR';
  if (code === 1) return 'MOSTLY_CLEAR';
  if (code === 2) return 'PARTLY_CLOUDY';
  if (code === 45 || code === 48) return 'FOG';
  if ([51, 53, 55, 56, 57].includes(code)) return 'DRIZZLE';
  if ([61, 63, 66].includes(code)) return 'RAIN';
  if ([65, 67, 82].includes(code)) return 'HEAVY_RAIN';
  if (code === 80 || code === 81) return 'SHOWERS';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'SNOW';
  if ([95, 96, 99].includes(code)) return 'THUNDERSTORM';
  return 'CLOUDY';
}

const WORDS = {
  CLEAR: ['Sunny', 'Clear'], MOSTLY_CLEAR: ['Mostly sunny', 'Mostly clear'], PARTLY_CLOUDY: ['Partly cloudy'],
  CLOUDY: ['Cloudy'], FOG: ['Fog'], DRIZZLE: ['Drizzle'], RAIN: ['Rain'], HEAVY_RAIN: ['Heavy rain'],
  SHOWERS: ['Showers'], THUNDERSTORM: ['Thunderstorm'], SNOW: ['Snow'],
};
export function description(code, isDay) {
  const w = WORDS[weatherIcon(code)];
  return isDay ? w[0] : (w[1] ?? w[0]);
}

const pad = (n) => String(n).padStart(2, '0');
const hourLabel = (ms) => pad(berlinParts(ms).hh);
const hourRange = (a, b) => (hourLabel(a) === hourLabel(b) ? hourLabel(a) : `${hourLabel(a)}–${hourLabel(b)}`);
const thisHour = (nowMs) => { const p = berlinParts(nowMs); return localToMs(p.y, p.m, p.d, p.hh); };

function window(hours, nowMs) {
  const first = thisHour(nowMs);
  return hours.filter((h) => h.t >= first).slice(0, WINDOW_HOURS);
}

function blocks(hours, wet) {
  const out = [];
  let prev = false;
  for (const h of hours) {
    if (wet(h)) { if (prev) out[out.length - 1].push(h); else out.push([h]); }
    prev = wet(h);
  }
  return out;
}

/** "Rain likely 05–10", "Chance of rain 13–15", "Rain likely until 09", "No rain expected". */
export function precipSummary(hours, nowMs) {
  const w = window(hours, nowMs);
  const likely = w.some((h) => h.prob >= LIKELY);
  const threshold = likely ? LIKELY : CHANCE;
  const bs = blocks(w, (h) => h.prob >= threshold);
  if (!bs.length) return 'No rain expected';
  const wet = bs.flat();
  const word = wet.filter((h) => weatherIcon(h.code) === 'SNOW').length * 2 > wet.length ? 'snow' : 'rain';
  const current = thisHour(nowMs);
  const ranges = bs.slice(0, 2).map((b) => {
    const end = b[b.length - 1].t + 3600_000;
    return b[0].t === current ? `until ${hourLabel(end)}` : hourRange(b[0].t, end);
  });
  const when = ranges.join(' and ') + (bs.length > 2 ? ' and later' : '');
  const head = likely ? `${word[0].toUpperCase()}${word.slice(1)} likely` : `Chance of ${word}`;
  const thunder = w.some((h) => weatherIcon(h.code) === 'THUNDERSTORM') ? ', thunder possible' : '';
  return `${head} ${when}${thunder}`;
}

/** "Wind 6–22 km/h, gusts to 45 around 14" (gusts only over the windy threshold). */
export function windSummary(hours, gustThreshold = WINDY_GUST_KMH) {
  const w = hours.slice(0, WINDOW_HOURS);
  if (!w.length) return '';
  const lo = Math.round(Math.min(...w.map((h) => h.wind)));
  const hi = Math.round(Math.max(...w.map((h) => h.wind)));
  if (hi < 3) return 'Calm';
  const range = lo === hi ? `${hi}` : `${lo}–${hi}`;
  const peak = w.reduce((a, b) => (b.gust > a.gust ? b : a));
  const gusts = peak.gust >= gustThreshold ? `, gusts to ${Math.round(peak.gust)} around ${hourLabel(peak.t)}` : '';
  return `Wind ${range} km/h${gusts}`;
}

/** Everything the weather card shows, for "now". */
export function buildPanel(fc, nowMs) {
  const hours = fc.hours.filter((h) => h.t >= thisHour(nowMs));
  if (!hours.length) return null;
  const p = berlinParts(nowMs);
  const todayStr = `${p.y}-${pad(p.m)}-${pad(p.d)}`;
  const today = fc.days.find((d) => d.date === todayStr);
  const win = hours.slice(0, WINDOW_HOURS);
  const h0 = hours[0];
  const recent = fc.current.t != null && nowMs - fc.current.t <= STALE_CURRENT_MS && fc.current.t - nowMs <= 3600_000;
  const cur = recent ? fc.current : { temp: h0.temp, feels: h0.temp, code: h0.code, isDay: h0.isDay };
  const sunUp = today?.sunrise && today?.sunset && nowMs >= today.sunrise && nowMs < today.sunset;
  return {
    now: { temp: cur.temp, feels: cur.feels, icon: weatherIcon(cur.code), isDay: cur.isDay, condition: description(cur.code, cur.isDay) },
    high: today?.high ?? Math.max(...win.map((h) => h.temp)),
    low: today?.low ?? Math.min(...win.map((h) => h.temp)),
    precipSummary: precipSummary(fc.hours, nowMs),
    windSummary: windSummary(win),
    rainJacket: win.some((h) => h.prob >= RAIN_JACKET_PERCENT || h.precip >= MEASURABLE_MM),
    uv: sunUp && today.uv != null && Math.round(today.uv) >= UV_THRESHOLD ? Math.round(today.uv) : null,
    hours: win.map((h) => ({ t: h.t, label: hourLabel(h.t), temp: h.temp, prob: h.prob, wind: h.wind, windy: h.gust >= WINDY_GUST_KMH, icon: weatherIcon(h.code), isDay: h.isDay })),
    sunrise: today?.sunrise ?? null,
    sunset: today?.sunset ?? null,
    units: 'km/h',
  };
}
