# DormLoop: a laundry queue for student dorms

*Track: Community and Social Good. Maksym Kuzemskyi, student at Igor Sikorsky Kyiv Polytechnic Institute (KPI), solo.*

## Problem

In my dorm many people share a few washing machines. The queue is agreed in a large group chat where messages get lost. Finished laundry blocks machines because its owner forgot it, and people walk down several times a day just to check. Users: dorm residents. Buyers: campus management and student councils.

## Solution

A QR code on the laundry door opens a live page: free, busy until 14:20, or waiting for pick-up. Residents take a machine, join the queue and get a reminder. No app and no sign-up, only a room number. A second page lists things to lend, such as an iron.

## Evidence

<!-- EVIDENCE:START -->
**My own observation.** I live in a dorm and see this problem myself: laundry left in finished machines, wasted trips, and queue messages lost in the chat. **No survey has been carried out yet**, so I cannot say how many residents share it. The pilot below is meant to find out.
<!-- EVIDENCE:END -->

## Market

A 2006 government programme counted 467,700 students living in dorms in Ukraine [1]. It is the latest official figure I found, and today's number is probably lower. KPI planned for 9,481 places in 2020 [2] in about 20 buildings, or some 470 per building. **My estimate:** up to 1,000 buildings. At $70 each that is at most $70,000 a year, so Ukraine alone is a small market. Dorms abroad are the way to grow.

## Business model

Free for students. The campus or student council pays about **$70 per building per year** (my assumption, to be tested) for the admin page and usage statistics. Hosting on paid plans costs $45 a month [3], so about 8 paying buildings cover it. Fallback: a university grant or partnership.

## Alternatives

- **Group chats and paper lists:** free and familiar, but no timers, reminders or data.
- **Smart laundries**, such as appWash by Miele [4]: booking and payment through an app or a card terminal. DormLoop works with the machines a dorm already has and needs only a printed page.

## First steps

An 8-week pilot in one KPI building. Continue if at least 30% of loads are logged in week 8, checked against a one-day count in the laundry room, and finished laundry waits less than in week 1. Then ask three buildings to pay.

## Risks

- **People stop logging loads.** Two taps, a poster at the machine, and a floor representative who cares.
- **False entries.** Only the holder or an admin can free a running machine; admins can clear any entry.
- **The campus will not pay.** Costs are low enough for a student council or a small grant.

<small>[1] Cabinet of Ministers of Ukraine, No. 667-r, 27 Dec 2006, kmu.gov.ua/npas/60709864. [2] tae.kpi.ua/vstup/informatsiya-pro-gurtozhytky (norm of 6 m² per person). [3] vercel.com/pricing, $20; supabase.com/pricing, from $25. [4] appwash.com/en. All opened on 30 Dec 2026.</small>
