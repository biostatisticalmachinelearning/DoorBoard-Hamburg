# Setup

You need a computer with [Node.js](https://nodejs.org) 20 or newer (Mac, Windows or Linux), a free
[Cloudflare account](https://dash.cloudflare.com/sign-up), and about 20 minutes.

## 1. Install

```
npm install
npx wrangler login          # opens the browser to connect your Cloudflare account
```

## 2. Choose your stops

Find the exact stop names (the first run downloads hvv's timetable, about 45 MB):

```
npm run find-stop -- "Rathausmarkt"
```

It lists each matching stop with its platforms and the lines serving them. Create
`private/config.json` (git-ignored, never committed):

```json
{
  "location": { "lat": 53.55, "lon": 10.00 },
  "lang": "en",
  "stops": [
    { "label": "Bus to work", "gtfsName": "Rathausmarkt", "name": "Rathausmarkt", "lines": ["3", "5"] },
    { "label": "Hauptbahnhof", "gtfsName": "Hauptbahnhof/ZOB" }
  ]
}
```

- `location`: for weather and warnings. Two decimals (about 1 km) is plenty; no need for your exact address.
- `label`: what the card says.
- `gtfsName`: the stop name exactly as `find-stop` prints it. One card shows all its platforms
  (both directions).
- `splitDirections` (optional, off by default): `true` shows one card per platform instead, usually
  one per direction, each labelled with its main destination ("Rathausmarkt → Hauptbahnhof/ZOB").
- `gtfsStopIds` (optional): pick platforms by hand instead of `gtfsName`, e.g. `["de:02000:…"]`
  (`find-stop` lists each platform with its lines). Live times are then limited to the destinations
  those platforms serve.
- `name` (and `city`, default Hamburg): how hvv's live API knows the stop, usually the same name.
- `lines` (optional): only these lines.
- `lang`: `en` or `de` for weather warning texts.

## 3. Build the timetable and create the storage

```
npm run timetable                          # writes private/board.json
npx wrangler kv namespace create BOARD     # prints an id
```

Paste that id into `wrangler.toml` (`id = "…"` under `[[kv_namespaces]]`), then upload:

```
npm run upload
```

## 4. Choose a token and deploy

The token is the password for your board. Make a long random one, for example:

```
node -e "console.log(crypto.randomUUID() + crypto.randomUUID())"
npx wrangler secret put BOARD_TOKEN        # paste it when asked
npm run deploy                             # prints https://doorboard-hamburg.<you>.workers.dev
```

## 5. Put it on the iPhone

1. In **Safari**, open `https://doorboard-hamburg.<you>.workers.dev/#t=YOUR_TOKEN`.
2. Share button → **Add to Home Screen**.
3. Open it from the Home Screen. If it asks for the token, paste it once; it stays on the phone.

The part after `#` never leaves the phone (browsers don't send it to the server).

Optional: a Shortcuts automation ("When I leave home Wi-Fi" or "At 7:45 on weekdays" → Open URL)
brings the board up just when you need it.

## 6. When hvv sends API access

```
npx wrangler secret put GEOFOX_USER
npx wrangler secret put GEOFOX_PASSWORD
```

That's all: within a minute the cards switch to live times. If hvv's service is down or a stop
name isn't recognised, that card falls back to the timetable and says why. If a stop isn't found,
set its `name` (and `city`) in `private/config.json` to hvv's spelling, rerun `npm run timetable`
and `npm run upload`.

## Keeping it current

hvv publishes a new timetable every month or so. Every few months, or when the board looks off:

```
npm run timetable && npm run upload
```

Each timetable covers about a year (the current one runs to December 2027), so a forgotten refresh
won't break the board. With live access the timetable is only the fallback.

## Limits (free plans)

Cloudflare Workers: 100,000 requests/day; the board uses about 120 per hour while open.
KV: 100,000 reads/day; the relay reads it about once every 5 minutes.
hvv: more than one request per second on average gets you temporarily blocked; the relay's 25 s
cache keeps it far below that.
