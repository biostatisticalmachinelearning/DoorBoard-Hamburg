// Weather from Germany's weather service (DWD) via Bright Sky (https://brightsky.dev): free, no key.

const BASE = 'https://api.brightsky.dev/';

export function weatherUrls({ lat, lon }, nowMs) {
  const from = new Date(nowMs - 3600_000).toISOString();
  const to = new Date(nowMs + 13 * 3600_000).toISOString();
  return {
    weather: `${BASE}weather?lat=${lat}&lon=${lon}&date=${encodeURIComponent(from)}&last_date=${encodeURIComponent(to)}`,
    alerts: `${BASE}alerts?lat=${lat}&lon=${lon}`,
  };
}

/** The current hour and the next 12. */
export function parseWeather(json, nowMs) {
  const rows = (json.weather || []).map((r) => ({
    t: Date.parse(r.timestamp),
    temp: r.temperature,
    precip: r.precipitation ?? 0,
    prob: r.precipitation_probability ?? null,
    wind: r.wind_speed ?? 0,
    gust: r.wind_gust_speed ?? null,
    icon: r.icon ?? null,
    condition: r.condition ?? null,
  })).sort((a, b) => a.t - b.t);
  const current = rows.filter((r) => r.t <= nowMs).pop() ?? rows[0] ?? null;
  return { now: current, hours: rows.filter((r) => r.t > nowMs).slice(0, 12) };
}

const SEVERITY = { extreme: 0, severe: 1, moderate: 2, minor: 3 };

export function parseAlerts(json, lang = 'en') {
  const other = lang === 'de' ? 'en' : 'de';
  const pick = (a, f) => a[`${f}_${lang}`] || a[`${f}_${other}`] || '';
  return (json.alerts || [])
    .map((a) => ({
      severity: a.severity || 'minor',
      event: pick(a, 'event'),
      headline: pick(a, 'headline'),
      description: pick(a, 'description'),
      onset: a.onset ? Date.parse(a.onset) : null,
      expires: a.expires ? Date.parse(a.expires) : null,
    }))
    .sort((x, y) => (SEVERITY[x.severity] ?? 9) - (SEVERITY[y.severity] ?? 9));
}
