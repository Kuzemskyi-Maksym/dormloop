# DormLoop

**Scan the QR code on the laundry door, see which washer is free, and be next in line.** No app, no sign-up.

Built for the VentureForge: Winter Break Startup Challenge, track Community and Social Good.

| Laundry | Take a machine | Things board |
|---|---|---|
| ![Laundry page](docs/screenshots/2-laundry.png) | ![Dialog](docs/screenshots/3-take-a-machine.png) | ![Things board](docs/screenshots/4-things-board.png) |

**Live demo:** [dormloop-two.vercel.app](https://dormloop-two.vercel.app/?lang=en). [Demo video](docs/video/dormloop-demo.mp4), [business brief](docs/business-brief.pdf), [QR poster](docs/screenshots/6-poster.png).

## Problem

Dorm residents share a few washing machines and agree on the queue in a large group chat. Messages get lost, finished laundry blocks machines, and people walk down just to check.

## Evidence

<!-- EVIDENCE:START -->
This is the author's own observation from living in a dorm. **No survey has been carried out yet**, so there are no figures on how many residents share the problem.
<!-- EVIDENCE:END -->

## How it works

1. The QR code opens `/l/<code>`, the page of one laundry room.
2. "Take it" starts a timer under your room number. Everyone sees it.
3. "I am next" puts you in line. A free machine is held for the first person for 10 minutes, then for the next one.
4. When the wash ends, the owner is reminded by Web Push or on the open page.
5. If laundry sits longer than the laundry room allows (15 minutes by default), the next person may move it.

There is also a board for lending things, and an admin page behind a secret link: machines, "broken" marks, an A4 poster and weekly statistics.

**Try it with two tabs:** open the demo and tap "Open as a second phone". Demo data is made up and resets every hour.

## Architecture

```mermaid
flowchart LR
  P1[Phone A] -->|action| API[Next.js route handlers]
  API --> T["transition(state, action, now)"]
  API -->|"commit_laundry(version)"| DB[(Postgres on Supabase)]
  DB -->|trigger bumps| C[pulse counter]
  C -->|Realtime| P2[Phone B]
  P2 -->|reload state| API
  CRON[pg_cron, every minute] --> API
  API -->|Web Push| P1
```

- **Rules in one place.** `src/lib/transition.ts` is a pure function with no clock or database.
- **No double booking.** Every change is committed with the version it was based on. If somebody was faster, the server reloads and decides again.
- **The browser cannot read the tables.** Row Level Security gives the public key one table, `pulse`, with change counters only. Rooms go through the API, and device ids are stored as SHA-256 hashes and never returned.
- **The admin secret** is stored as a hash and travels in the URL fragment, which browsers do not send to servers.

## Run locally

Node 22 or newer.

```bash
npm install
npm run dev
```

Without Supabase keys the app runs on PGlite, an embedded Postgres, with the same migrations. Data lives in memory, and pages poll instead of using Realtime.

## Deploy

1. Create a Supabase project and run the files in `supabase/migrations/` in order in the SQL editor.
2. Import the repository into Vercel and set the variables from `.env.example`. Generate push keys with `npx web-push generate-vapid-keys`.
3. After the deploy, fill in and run `supabase/cron.sql`. Without it, reminders go out only while somebody has the page open.

## Tests

```bash
npm test                          # rules, API logic and RLS on a real embedded Postgres
npm run build && npm run e2e      # Playwright, two phones in one laundry room
BASE_URL=https://… npm run e2e    # the same against the live site
BASE_URL=https://… node scripts/live-check.mjs   # database permissions, Realtime and a real push (needs Chrome)
npm run lint
```

The live run creates a few small dorms named "E2E".

## Limitations

- It works only if people log their loads. The app cannot see the machines.
- Anyone with the link can take a machine or see room numbers of current users.
- Clearing browser data loses your identity; an admin can then free the machine.
- On iPhones, push works only after the site is added to the home screen.
- Rate limits are kept per server instance, so they slow down abuse but do not stop an attack.
- A lost admin link cannot be recovered.

## Third-party

Next.js, React, Tailwind CSS, supabase-js, qrcode, jsPDF, marked, Vitest (MIT); web-push (MPL-2.0); PGlite, Playwright, TypeScript (Apache-2.0). Fonts: Unbounded and Golos Text (SIL OFL). Services: Vercel and Supabase.

## AI disclosure

Claude Code was used for development and drafting. The product contains no AI. See [docs/ai-disclosure.md](docs/ai-disclosure.md).

## License

[MIT](LICENSE) © 2026 Maksym Kuzemskyi
