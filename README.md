# DoorBoard Hamburg

A personal departure board for Hamburg (hvv) that runs as a **Home Screen web app on an iPhone**,
backed by a free **Cloudflare Worker** relay. No App Store, no Apple developer account, nothing
running in the background: like a page you keep open, it refreshes every 30 seconds while it's on
screen, and immediately when you come back to it.

- **Departures** for your stops, soonest first, counting down in minutes.
  - **Live** (green, "on time" / amber "+3" / red "cancelled") once hvv grants API access.
  - **Scheduled** (grey) from hvv's open timetable until then, or whenever the live service fails.
- **Freshness** always shown: "Live · 12 s ago". After 75 s without an update everything turns grey
  and the header says it isn't updating, so an old time never passes for a live one.
- **Weather** for the next 12 hours and **official DWD warnings** (Deutscher Wetterdienst via Bright Sky).
- Always shows Hamburg time, whatever time zone the phone is in.

```
iPhone (Home Screen page) ──token──▶ Cloudflare Worker ──signed──▶ hvv Geofox API   (live, once access arrives)
                                       │                ──────────▶ Bright Sky / DWD (weather, warnings)
                                       └── KV: your stops + hvv timetable (scheduled fallback)
```

**Why a relay?** hvv's API signs every request with your password, so the password must never be in
the page. The relay keeps it as a Cloudflare secret, answers only requests carrying your token
(hvv's terms don't allow passing their data to anyone else), and caches for 25 s, so hvv sees at
most one request per stop every 25 s however often the page asks.

Setup: see [SETUP.md](SETUP.md).

Sister project: [DoorBoard SF](https://github.com/biostatisticalmachinelearning/DoorBoard-SF), a by-the-door board for the San Francisco Bay Area on a spare Android phone.

## Privacy

The code is public; your setup isn't. Nothing personal is hard-coded: you choose your stops and
location after cloning, and they live only in `private/` (git-ignored), in your own Cloudflare
account, and on your phone, along with your token and hvv credentials. Tests use public central
stops (Rathausmarkt, Hauptbahnhof/ZOB).

Unofficial: not affiliated with or endorsed by hvv or HOCHBAHN. Live times need your own free
Geofox API access from HOCHBAHN (api@hochbahn.de).

## Development

```
npm test                 # unit tests (node:test, no dependencies)
npm run dev              # local relay at http://localhost:8787 (needs .dev.vars and local KV, see SETUP.md)
npm run find-stop -- "Name"
npm run timetable        # private/config.json -> private/board.json (downloads hvv's newest timetable)
```

Data: timetable © Hamburger Verkehrsverbund GmbH, [Datenlizenz Deutschland – Namensnennung 2.0](https://www.govdata.de/dl-de/by-2-0);
weather © Deutscher Wetterdienst via [Bright Sky](https://brightsky.dev).

## Licence

[PolyForm Noncommercial 1.0.0](LICENSE): free for personal and other noncommercial use, not for commercial use.
