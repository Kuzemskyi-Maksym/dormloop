// Records the demo video from a running site.
//   BASE_URL=https://… node scripts/video.mjs            final video
//   BASE_URL=http://localhost:3100 node scripts/video.mjs --draft   rehearsal, saved to tmp/
//   node scripts/video.mjs --encode   only encodes again what the last run recorded
// Output: docs/video/dormloop-demo.mp4 (or tmp/draft.mp4) and an .srt next to it.
// Both phones are the real site in iframes; only the text around them is drawn here.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { chromium } from "@playwright/test";

const base = (process.env.BASE_URL ?? "http://localhost:3100").replace(/\/$/, "");
const draft = process.argv.includes("--draft");
const dir = "docs/video";
const frames = `${dir}/tmp/frames`;

async function record() {
await rm(frames, { recursive: true, force: true });
await mkdir(frames, { recursive: true });
/** Optional { "lines": ["…"] }, written only from a real poll. Without it the slide shows the author's own observation. */
const evidence = await readFile(`${dir}/evidence.json`, "utf8").then(JSON.parse, () => null);
const lines = evidence?.lines ?? ["I live in a dorm and see this problem myself", "No survey has been carried out yet", "A pilot will show how many residents share it"];

const stage = `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}body{width:1920px;height:1080px;overflow:hidden;background:#10233a;color:#fff;font:400 34px/1.4 "Segoe UI",system-ui,sans-serif}
#card{position:absolute;inset:0 0 150px;display:flex;flex-direction:column;justify-content:center;padding:0 200px;background:#10233a;z-index:2}
#card h1{font-size:84px;line-height:1.1;margin-bottom:40px;max-width:1400px}#card li{font-size:42px;margin:0 0 22px 40px}
#side{position:absolute;left:90px;top:120px;width:640px}#side h2{font-size:62px;line-height:1.15}
.phone{position:absolute;top:70px;width:436px;height:850px;border:12px solid #000;border-radius:48px;overflow:hidden;background:#e6edf1}
.phone iframe{width:412px;height:826px;border:0}.tag{position:absolute;top:18px;width:436px;text-align:center;font-size:28px;color:#bccffb}
#a,#ta{left:860px}#b,#tb{left:1370px}
#wide{position:absolute;left:760px;top:40px;width:1080px;height:880px;border:0;border-radius:24px;background:#e6edf1}[hidden]{display:none!important}
#cap{position:absolute;left:0;right:0;bottom:0;height:150px;background:#0a1828;display:flex;align-items:center;justify-content:center;text-align:center;padding:0 160px;z-index:3;font-weight:600}
.dot{position:absolute;width:54px;height:54px;border-radius:50%;background:#1546d888;border:4px solid #fff;z-index:9;transform:translate(-50%,-50%);animation:d .7s forwards}@keyframes d{to{opacity:0;transform:translate(-50%,-50%) scale(1.8)}}
</style><div id="side"><h2></h2></div>
<div class="tag" id="ta">Phone 1</div><div class="tag" id="tb">Phone 2</div>
<div class="phone" id="a"><iframe name="a"></iframe></div><div class="phone" id="b"><iframe name="b"></iframe></div>
<iframe id="wide" name="wide" hidden></iframe><section id="card"></section><div id="cap"></div>`;

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  locale: "en-GB",
  timezoneId: "Europe/Kyiv",
  acceptDownloads: true,
});
await context.addCookies([{ name: "lang", value: "en", url: base }]);
// Headless Chromium reports notifications as blocked; a real phone asks first, so show that state.
await context.addInitScript(() => Object.defineProperty(Notification, "permission", { get: () => "default" }));
// The site forbids framing; that header is dropped here, in the recording browser only.
await context.route(`${base}/**`, async (route) => {
  const url = new URL(route.request().url());
  if (url.pathname === "/__stage") return route.fulfill({ contentType: "text/html", body: stage });
  if (route.request().resourceType() !== "document") return route.continue();
  const response = await route.fetch();
  const headers = response.headers();
  delete headers["x-frame-options"];
  return route.fulfill({ response, headers });
});

const page = await context.newPage();
await page.goto(`${base}/__stage`);
const frame = (name) => page.frame({ name });
const show = (html) =>
  page.evaluate((h) => {
    const c = document.querySelector("#card");
    c.hidden = !h;
    c.innerHTML = h ?? "";
  }, html);
const side = (text) => page.evaluate((t) => void (document.querySelector("#side h2").textContent = t), text);
const open = (name, url) => page.evaluate(([n, u]) => void (document.querySelector(`iframe[name=${n}]`).src = u), [name, url]);
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

async function tap(locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (box) {
    await page.evaluate(([x, y]) => {
      const d = Object.assign(document.createElement("i"), { className: "dot" });
      d.style.left = `${x}px`;
      d.style.top = `${y}px`;
      document.body.append(d);
      setTimeout(() => d.remove(), 700);
    }, [box.x + box.width / 2, box.y + box.height / 2]);
  }
  await page.waitForTimeout(250);
  await locator.click();
}

// ---------------------------------------------------------------- recording

const cdp = await context.newCDPSession(page);
const shots = [];
const writes = [];
cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
  const file = `${String(shots.length).padStart(6, "0")}.jpg`;
  shots.push({ file, at: metadata.timestamp });
  writes.push(writeFile(path.join(frames, file), Buffer.from(data, "base64")));
  void cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
});

const cues = [];
/** Shows a caption for at least `seconds` while `action` runs. */
async function say(text, seconds, action) {
  await page.evaluate((t) => void (document.querySelector("#cap").textContent = t), text);
  const from = Date.now() / 1000;
  await Promise.all([page.waitForTimeout(seconds * 1000), action?.()]);
  cues.push({ text, from, to: Date.now() / 1000 });
}

const demo = `${base}/l/demo`;
await open("a", demo);
await open("b", `${demo}?phone=2`);
await page.waitForTimeout(1500);
const a = frame("a");
const b = frame("b");
const washer = (f, n) => f.getByTestId(`machine-${n}`);
await washer(a, 1).waitFor();
await washer(b, 1).waitFor();
if ((await washer(a, 1).getAttribute("data-status")) !== "free") {
  throw new Error("Washer 1 of the demo is taken; wait for the hourly reset.");
}

await show("<h1>DormLoop</h1><p style='font-size:46px'>The laundry queue for student dorms</p>");
await page.waitForTimeout(500);
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 1920, maxHeight: 1080 });

// 1. Problem and evidence
await say("I live in a student dorm in Kyiv. We share a few washing machines, and the queue lives in a group chat.", 8);
await show(
  "<h1>What goes wrong</h1><ul><li>Messages get lost in a large group chat</li><li>Finished laundry blocks a machine</li><li>You walk down just to check if one is free</li></ul>",
);
await say("Messages get lost. Finished laundry blocks machines. People walk down just to check.", 9);
await show(`<h1>${evidence ? "What my neighbours said" : "What I know so far"}</h1><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`);
await say(evidence ? "I asked my neighbours in the dorm chat. These are their real answers." : "This is my own observation from living in a dorm. I have not carried out a survey yet.", 10);

// 2. Two phones
await show(null);
await side("Two phones, one laundry room");
await say("A QR code on the laundry door opens this page. No app, no sign-up. The data here is a labelled demo.", 8);
await side("Take a machine");
await say("Washer 1 is free. I take it, pick a programme and type my room number.", 9, async () => {
  await page.waitForTimeout(1200);
  await tap(washer(a, 1).getByRole("button", { name: "Take it" }));
  await page.waitForTimeout(900);
  await tap(a.getByText("1 min", { exact: true }));
  await a.getByLabel("Room number").pressSequentially("412", { delay: 160 });
});
await say("The timer starts. The other phone sees it straight away, without a reload.", 8, async () => {
  await tap(a.getByRole("button", { name: "Start the timer" }));
  await washer(b, 1).getByText("room 412").waitFor();
});
await side("Join the queue");
await say("Every washer is taken now, so my neighbour taps “I am next”.", 9, async () => {
  await tap(b.getByTestId("queue-washer").getByRole("button", { name: "I am next" }));
  await page.waitForTimeout(600);
  await b.getByLabel("Room number").pressSequentially("305", { delay: 160 });
  await tap(b.getByRole("dialog").getByRole("button", { name: "I am next" }));
});
await say("I can see that room 305 is waiting for me.", 6, () => a.getByTestId("queue-washer").scrollIntoViewIfNeeded());
await side("Forgotten laundry");
await say("Washer 3 finished long ago. After 15 minutes the next person may move the load. Each laundry sets its own rule.", 12, () =>
  washer(b, 3).scrollIntoViewIfNeeded(),
);
await side("The wash is done");
await say("For the video I chose a one-minute wash. When it ends, my phone tells me to pick up my things.", 10, async () => {
  await washer(a, 1).evaluate((el) => el.scrollIntoView({ block: "center", behavior: "smooth" }));
  await a.getByTestId("done-alert").waitFor({ timeout: 80_000 });
  await a.getByTestId("done-alert").scrollIntoViewIfNeeded();
});
await say("With notifications on, the reminder is also sent when the page is closed.", 6);
await side("Next, please");
await say("I pick up my laundry, and room 305 learns at once that the machine is held for them.", 11, async () => {
  await tap(washer(a, 1).getByRole("button", { name: "Picked up" }));
  await b.getByTestId("called-alert").waitFor();
  await b.getByTestId("called-alert").scrollIntoViewIfNeeded();
});

// 3. Admin page and poster
await page.evaluate(() => {
  for (const id of ["a", "b", "ta", "tb"]) document.getElementById(id).hidden = true;
  document.getElementById("wide").hidden = false;
});
await side("The admin page");
await open("wide", `${base}/admin/00000000-0000-4000-8000-000000000001#demo`);
const admin = frame("wide");
await say("A floor representative sets this up: add machines, mark a broken one, print the QR poster.", 10, async () => {
  await admin.getByRole("button", { name: "A4 poster (PDF)" }).waitFor();
  await page.waitForTimeout(3000);
  const download = page.waitForEvent("download");
  await tap(admin.getByRole("button", { name: "A4 poster (PDF)" }));
  await download;
});
await say("Weekly statistics show the busiest hours. This week is made-up demo data.", 8, () =>
  admin.getByTestId("stats").evaluate((el) => el.scrollIntoView({ block: "center", behavior: "smooth" })),
);

// 4. Business model
await show(
  "<h1>Who pays</h1><ul><li>Free for students, always</li><li>The campus or student council pays a small yearly fee per building</li><li>They get admin tools and usage statistics</li></ul>",
);
await say("Students never pay. The campus or the student council pays a small yearly fee for admin tools and statistics.", 11);
await show(
  "<h1>What is next</h1><ul><li>A pilot in one KPI dorm building</li><li>Measure repeat use and how long finished laundry waits</li><li>Then decide with the campus whether it is worth paying for</li></ul>",
);
await say("Next step: a pilot in one building, to learn whether people keep using it after the first weeks.", 11);

// 5. Links
await show(
  `<h1>DormLoop</h1><p style="font-size:52px">${esc(base.replace(/^https?:\/\//, ""))}</p><p style="font-size:38px;margin-top:20px">github.com/Kuzemskyi-Maksym/dormloop</p>`,
);
await say("Open the demo in two tabs and try it yourself. Thank you for watching.", 8);

const end = Date.now() / 1000;
await cdp.send("Page.stopScreencast");
await browser.close();
await Promise.all(writes);
await writeFile(`${frames}/capture.json`, JSON.stringify({ shots, cues, end }));
}

// ---------------------------------------------------------------- encoding

if (!process.argv.includes("--encode")) await record();
const { shots, cues, end } = JSON.parse(await readFile(`${frames}/capture.json`, "utf8"));
const start = cues[0].from;
const fps = 30;
/** The screenshot that was on the screen at each output frame, so captions and picture cannot drift apart. */
async function* timeline() {
  let i = 0;
  let loaded = -1;
  let image;
  for (let n = 0; n < Math.floor((end - start) * fps); n++) {
    while (shots[i + 1] && shots[i + 1].at <= start + n / fps) i++;
    if (loaded !== i) image = await readFile(path.join(frames, shots[(loaded = i)].file));
    yield image;
  }
}

const stamp = (t) => new Date(Math.max(0, t) * 1000).toISOString().slice(11, 23).replace(".", ",");
const srt = cues.map((c, i) => `${i + 1}\n${stamp(c.from - start)} --> ${stamp(c.to - start)}\n${c.text}\n`).join("\n");
const out = draft ? `${dir}/tmp/draft` : `${dir}/dormloop-demo`;
await writeFile(`${out}.srt`, srt);
const ffmpeg = spawn(
  "ffmpeg",
  ["-v", "error", "-y", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", `${fps}`, "-i", "-", "-vf", "scale=1920:1080,format=yuv420p",
    "-c:v", "libx264", "-threads", "2", "-preset", "veryfast", "-crf", "20", "-movflags", "+faststart", `${out}.mp4`],
  { stdio: ["pipe", "inherit", "inherit"] },
);
const closed = once(ffmpeg, "close");
await pipeline(Readable.from(timeline(), { objectMode: true }), ffmpeg.stdin);
const [code] = await closed;
if (code !== 0) throw new Error(`ffmpeg failed with code ${code}`);
await rm(frames, { recursive: true, force: true });
const length = end - start;
console.log(`${out}.mp4: ${length.toFixed(1)} s${length > 180 ? " (TOO LONG, the limit is 3 minutes)" : ""}`);
if (length > 180) process.exitCode = 1;
