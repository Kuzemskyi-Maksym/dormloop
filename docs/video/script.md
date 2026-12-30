# Video script, about 2:50

`scripts/video.mjs` records this from the live site with captions built into the picture and a separate `.srt`. The exact captions live in that script.

| Part | Time | On screen |
|---|---|---|
| Problem and evidence | 0:00–0:27 | Title, three problems, the author's own observation (or real poll results) |
| Two phones | 0:27–2:02 | QR page → "Take it" → timer → "I am next" → forgotten laundry → "Done, pick up your laundry" → the next person is called |
| Admin page and poster | 2:02–2:20 | Machines, poster button, weekly statistics |
| Business model and next steps | 2:20–2:42 | Who pays, the pilot |
| Links | 2:42–2:50 | Site and repository |

## How to record

`BASE_URL=https://… node scripts/video.mjs`

If there are real poll results, first put them into `docs/video/evidence.json`, at most four short lines: `{ "lines": ["…"] }`.

Without that file the slide says that this is the author's own observation and that no survey has been carried out. `--draft` saves a rehearsal into the git-ignored `docs/video/tmp/`.
FFmpeg is required. There is no voice-over.
