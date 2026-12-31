// Checks what the e2e tests cannot see: database permissions, Supabase Realtime and real push delivery.
// Run: BASE_URL=https://… node scripts/live-check.mjs      (needs Google Chrome; a window opens for a moment)
// Without Supabase (local run) only the push part is meaningful; the other two are reported as skipped.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";

const base = (process.env.BASE_URL ?? "http://localhost:3100").replace(/\/$/, "");
let failed = false;
const report = (name, ok, detail = "") => {
  if (ok === false) failed = true;
  console.log(`${ok === null ? "SKIP" : ok ? "PASS" : "FAIL"}  ${name}${detail ? ` (${detail})` : ""}`);
};

const json = async (url, { device, admin, body } = {}) => {
  const headers = { "Content-Type": "application/json" };
  if (device) headers["x-device-id"] = device;
  if (admin) headers["x-admin-secret"] = admin;
  const res = await fetch(base + url, { method: body ? "POST" : "GET", headers, body: body && JSON.stringify(body) });
  if (!res.ok) throw new Error(`${url}: ${res.status} ${await res.text()}`);
  return res.json();
};
async function newLaundry() {
  const { dormId, secret } = await json("/api/dorms", { body: { dormName: "E2E", laundryName: "E2E laundry", washers: 1, dryers: 0 } });
  return (await json(`/api/admin/${dormId}`, { admin: secret })).laundries[0].code;
}

const jwts = (code) =>
  [...code.matchAll(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g)].map(([token]) => {
    try {
      return { token, role: JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).role };
    } catch {
      return { token, role: "unreadable" };
    }
  });

/** The address and the public key that every visitor receives inside the page's scripts. */
async function publicSupabase() {
  const html = await (await fetch(`${base}/l/demo`)).text();
  const files = [...new Set([...html.matchAll(/\/_next\/static\/[^"\\ ]+\.js/g)].map((m) => m[0]))];
  const code = (await Promise.all(files.map(async (f) => (await fetch(base + f)).text()))).join("\n");
  report("no secret key in the page's scripts", !/sb_secret_/.test(code) && !jwts(code).some((j) => j.role === "service_role"));
  const url = code.match(/https:\/\/[a-z0-9]+\.supabase\.co/)?.[0];
  const key = code.match(/sb_publishable_[\w-]+/)?.[0] ?? jwts(code).find((j) => j.role === "anon")?.token;
  return url && key ? { url, key } : null;
}

async function permissions() {
  const supabase = await publicSupabase();
  if (!supabase) return report("database permissions", null, "no Supabase in this build");
  const call = (route, init = {}) =>
    fetch(`${supabase.url}/rest/v1/${route}`, {
      ...init,
      headers: { apikey: supabase.key, Authorization: `Bearer ${supabase.key}`, "Content-Type": "application/json" },
    });
  const denied = async (name, promise) => {
    const res = await promise;
    const text = await res.text();
    // 42501 is Postgres' "permission denied"; any other error could hide a missing table.
    report(name, !res.ok && text.includes("42501"), `${res.status}`);
  };
  await Promise.all([
    ...["dorms", "laundries", "machines", "queue", "items", "events", "push_subs"].map((t) =>
      denied(`a visitor cannot read ${t}`, call(`${t}?select=*&limit=1`)),
    ),
    denied("a visitor cannot write pulse", call("pulse", { method: "POST", body: JSON.stringify({ topic: crypto.randomUUID() }) })),
    denied("a visitor cannot reset the demo", call("rpc/reset_demo", { method: "POST", body: JSON.stringify({ p_force: false }) })),
    call("pulse?select=*&limit=1").then((r) => report("a visitor can read the change counters", r.ok, `${r.status}`)),
  ]);
}

async function realtime() {
  const code = await newLaundry();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ locale: "en-GB" });
    const [first, second] = await Promise.all([context.newPage(), context.newPage()]);
    let subscribed = false;
    let changes = 0;
    second.on("websocket", (ws) =>
      ws.on("framereceived", ({ payload }) => {
        const text = String(payload);
        if (text.includes("Subscribed to PostgreSQL")) subscribed = true;
        if (text.includes('"postgres_changes"') && text.includes('"UPDATE"')) changes++;
      }),
    );
    await Promise.all([first.goto(`${base}/l/${code}`), second.goto(`${base}/l/${code}`)]);
    for (let i = 0; i < 40 && !subscribed; i++) await second.waitForTimeout(250);
    if (!subscribed && base.includes("localhost")) return report("realtime between two tabs", null, "no Supabase in this build");
    report("the page subscribes to Supabase Realtime", subscribed);

    const washer = (page) => page.getByTestId("machine-1");
    await washer(first).getByRole("button").first().click();
    await first.locator("[name=room]").fill("214");
    await first.getByRole("button", { name: /Start the timer|Запустити таймер/ }).click();
    const from = Date.now();
    await washer(second).getByText("214").waitFor({ timeout: 30_000 });
    const ms = Date.now() - from;
    await second.waitForTimeout(500);
    report("the second tab changes through a Realtime message, not polling", changes > 0 && ms < 5000, `${ms} ms after the tap`);
  } finally {
    await browser.close();
  }
}

async function push() {
  const code = await newLaundry();
  const owner = `live-check-${crypto.randomUUID()}`;
  const { machines } = await json(`/api/l/${code}`, { device: owner });
  await json(`/api/l/${code}`, { device: owner, body: { type: "start", machineId: machines[0].id, minutes: 30, room: "214" } });

  // Real Chrome with its own empty profile: Playwright's Chromium has no access to Google's push service.
  const profile = await mkdtemp(path.join(tmpdir(), "dormloop-push-"));
  const context = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: false, locale: "en-GB" });
  try {
    await context.grantPermissions(["notifications"], { origin: base });
    const page = context.pages()[0] ?? (await context.newPage());
    const saved = page.waitForResponse((r) => r.url().endsWith("/api/push"), { timeout: 30_000 });
    await page.goto(`${base}/l/${code}`);
    report("Chrome subscribes and the server saves it", (await saved).ok());
    const device = await page.evaluate(() => localStorage.getItem("dormloop.device"));
    await json(`/api/l/${code}`, { device, body: { type: "join", kind: "washer", room: "307" } });

    // Under automation getNotifications() stays empty on Windows, so note what the site's own worker shows successfully.
    const worker = context.serviceWorkers()[0];
    await worker.evaluate(() => {
      self.shown = [];
      const show = self.registration.showNotification.bind(self.registration);
      self.registration.showNotification = (title, options) => show(title, options).then(() => void self.shown.push(`${title}: ${options.body}`));
    });

    // The laundry page is closed; only the service worker can receive the message now.
    await page.goto(`${base}/new`);
    await json(`/api/l/${code}`, { device: owner, body: { type: "release", machineId: machines[0].id } });
    const from = Date.now();
    let shown = [];
    while (shown.length === 0 && Date.now() - from < 30_000) {
      await page.waitForTimeout(250);
      shown = await worker.evaluate(() => self.shown);
    }
    report("a push arrives while the laundry page is closed", shown.length > 0, shown[0] ? `${Date.now() - from} ms, "${shown[0]}"` : "nothing in 30 s");
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  }
}

const parts = { permissions, realtime, push };
await Promise.all(
  Object.entries(parts).map(([name, run]) => run().catch((e) => report(name, false, String(e.message).split("\n")[0]))),
);
process.exitCode = failed ? 1 : 0;
