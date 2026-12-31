# Devpost texts

Copy each part into the matching field. Replace everything in [BRACKETS] first.

**Project name:** DormLoop

**Tagline:** Scan the QR code on the laundry door, see which washer is free, and be next in line.

**Track:** Community and Social Good

**Try it out:**
- https://dormloop-two.vercel.app/?lang=en
- https://github.com/Kuzemskyi-Maksym/dormloop

**Video:** [YOUTUBE URL]

**Business brief:** docs/business-brief.pdf in the repository, https://github.com/Kuzemskyi-Maksym/dormloop/blob/main/docs/business-brief.pdf

## About the project

### Problem

I live in a student dorm in Kyiv. Many of us share a few washing machines, and the queue is agreed in a large group chat. Messages get lost. Finished laundry blocks machines because its owner forgot it. People walk down several times a day just to see if a machine is free.

### Evidence

This is my own observation from living in a dorm. I have not carried out a survey yet, so I cannot say how many residents share the problem. A pilot in one building is the way to find out.

### What it does

A QR code on the laundry door opens a page with the live state of every machine. You tap "Take it", choose a programme and type your room number. Everyone sees the timer. If all machines are taken, you tap "I am next".

When the wash ends, the owner gets a reminder. When a machine becomes free, it is held for the next person for 10 minutes. If laundry sits too long, the next person may move it. Each laundry room sets that time or turns the rule off.

There is also a board for lending things like an iron or an extension cord, and an admin page with a printable poster and weekly statistics.

### How to test it

No account is needed.
1. Open https://dormloop-two.vercel.app/?lang=en and tap "Try the demo".
2. Tap "Open as a second phone". The second tab acts as another resident.
3. Take washer 1 for one minute in the first tab and watch the second.
4. "Admin page" at the top of the demo opens the admin view.

The demo data is made up and resets every hour.

### How I built it

Next.js and TypeScript on Vercel, Postgres and Realtime on Supabase, Web Push for reminders. All queue rules are one pure function with unit tests. The database accepts a change only if nobody else changed the laundry in the meantime, so two people cannot get the same machine. Browsers cannot read the tables directly. They only see a change counter and then ask the server.

### Challenges

Two people can tap the same machine at the same moment. A called person may not show up. A browser may be closed when the wash ends. Each of these needed its own rule and its own test.

### What is next

A pilot in one KPI building for eight weeks, to see whether people still use it after the first days.

## Built with

nextjs, react, typescript, tailwindcss, supabase, postgresql, web-push, vercel, vitest, playwright

## AI and third-party tools

- **AI:** Claude Code was used for development and for drafting texts. The product itself contains no AI. Details are in docs/ai-disclosure.md.
- **Libraries:** Next.js, React, Tailwind CSS, supabase-js, qrcode, jsPDF and marked (MIT), web-push (MPL-2.0), PGlite and Playwright (Apache-2.0), Vitest (MIT).
- **Fonts:** Unbounded and Golos Text (SIL Open Font License).
- **Services:** Vercel, Supabase.

## Team

Maksym Kuzemskyi, solo — everything.
