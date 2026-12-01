// Official DWD weather warnings via Bright Sky (https://brightsky.dev): free, no key.
// (The forecast itself comes from Open-Meteo, see forecast.js: Bright Sky rarely has rain chances.)

export const alertsUrl = ({ lat, lon }) => `https://api.brightsky.dev/alerts?lat=${lat}&lon=${lon}`;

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
