# DoorBoard Hamburg: notes for contributors and Claude Code

Personal hvv departure board: `public/index.html` (Home Screen web app) + `src/worker.js`
(Cloudflare Worker relay). See README.md and SETUP.md.

## Hard rules
- **Public code, no personal data in git.** Users' stops, coordinates, tokens and hvv credentials
  live only in `private/`, `.dev.vars`, Cloudflare secrets/KV and the phone; never in code, tests,
  fixtures, docs, screenshots or commit messages. Fixtures use public central stops
  (Rathausmarkt, Hauptbahnhof/ZOB).
- **hvv credentials only on the relay.** The page never sees them; the relay serves only token
  holders (hvv's terms forbid passing data to third parties) and caches ≥ 25 s (hvv blocks > 1 req/s).
- **No background work** on the phone: the page refreshes only while visible.
- Free tiers only (Cloudflare Workers + KV); no paid Apple developer account features.
- No runtime dependencies; `wrangler` is the only dev dependency. Ask before adding others.

## Workflow
- TDD: `npm test` (node:test). Oracle numbers in `test/timetable.test.js` come from an independent
  Python computation over `test/fixtures/gtfs/` (a cut of the real hvv GTFS at Rathausmarkt).
- Check UI changes at iPhone width (390 px): desktop Chrome won't go below ~500 px, so screenshot
  the page inside a 390 px iframe.
- Don't commit or push until the owner has seen the change and approved it.
