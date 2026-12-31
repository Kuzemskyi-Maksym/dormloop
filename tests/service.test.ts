import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openPglite, pgliteDb, type Db } from "@/lib/db";
import * as s from "@/lib/service";
import { MINUTE } from "@/lib/transition";

// These tests run the real SQL migrations in an embedded Postgres.
let pg: PGlite;
let db: Db;
let code: string;
let admin: { dormId: string; secret: string };
let ids: string[];

const anna = s.sha256("anna");
const bohdan = s.sha256("bohdan");
const code_ = (e: unknown) => (e instanceof s.AppError ? e.code : e);
const failure = (p: Promise<unknown>) => p.then(() => null, code_);

beforeAll(async () => {
  pg = await openPglite();
  db = pgliteDb(pg);
});
beforeEach(async () => {
  admin = await s.createDorm(db, { dormName: "Dorm", laundryName: "Floor 2", washers: 2, dryers: 1 });
  const view = await s.viewAdmin(db, admin.dormId, admin.secret);
  code = view.laundries[0]!.code;
  ids = view.laundries[0]!.machines.map((m) => m.id);
});
const start = (device: string, i = 0, now?: number) =>
  s.actOnLaundry(db, code, device, { type: "start", machineId: ids[i], minutes: 30, room: "214" }, now);

describe("laundry", () => {
  it("shows one phone's action to another without leaking device ids", async () => {
    await start(anna);
    const { view } = await s.viewLaundry(db, code, bohdan);
    expect(view.machines[0]).toMatchObject({ status: "busy", room: "214", mine: false });
    expect(JSON.stringify(view)).not.toContain(anna);
    expect((await s.viewLaundry(db, code, anna)).view.machines[0]!.mine).toBe(true);
  });

  it("does not let anybody else free the machine", async () => {
    await start(anna);
    expect(await failure(s.actOnLaundry(db, code, bohdan, { type: "release", machineId: ids[0] }))).toBe("not_yours");
    // Claiming to be an admin in the request body changes nothing.
    const forged = { type: "release", machineId: ids[0], admin: true, actor: { admin: true } };
    expect(await failure(s.actOnLaundry(db, code, bohdan, forged))).toBe("not_yours");
    expect((await s.viewLaundry(db, code, bohdan)).view.machines[0]!.status).toBe("busy");
    expect(await failure(s.actOnLaundry(db, code, anna, { type: "release", machineId: ids[0] }))).toBeNull();
  });

  it("gives a machine to exactly one of many simultaneous requests", async () => {
    const results = await Promise.all(["a", "b", "c", "d"].map((d) => failure(start(d))));
    expect(results.filter((r) => r === null)).toHaveLength(1);
    expect(results.filter((r) => r === "not_free")).toHaveLength(3);
  });

  it("refuses a commit that is based on an old version", async () => {
    const [l] = await db.select<{ id: string; version: number }>("laundries", [["code", "eq", code]]);
    const args = { p_laundry: l!.id, p_version: l!.version, p_machines: [], p_queue: [], p_events: [] };
    expect(await db.rpc("commit_laundry", args)).toBe(true);
    expect(await db.rpc("commit_laundry", args)).toBe(false);
  });

  it("sends each notification once, from the sweep or from a page view", async () => {
    const now = Date.now();
    // Demo residents are swept too; they are not what this test is about.
    const sweep = async (at: number) => (await s.sweep(db, at)).filter((n) => n.code === code);
    await start(anna, 0, now);
    await start(anna, 1, now);
    await s.actOnLaundry(db, code, bohdan, { type: "join", kind: "washer", room: "307" }, now);
    expect(await sweep(now + 29 * MINUTE)).toEqual([]);
    const notices = await sweep(now + 31 * MINUTE);
    expect(notices.map((n) => [n.device, n.type])).toEqual([[anna, "done"], [anna, "done"]]);
    expect(await sweep(now + 32 * MINUTE)).toEqual([]);

    const moved = await s.actOnLaundry(db, code, bohdan, { type: "move", machineId: ids[0] }, now + 46 * MINUTE);
    expect(moved.notices.map((n) => [n.device, n.type])).toEqual([[anna, "moved"], [bohdan, "called"]]);
    expect(moved.view.queue.washer[0]).toMatchObject({ mine: true, room: "307" });
  });

  it("rejects bad input", async () => {
    for (const room of ["", "123456789", "<b>", 5, undefined]) {
      expect(await failure(s.actOnLaundry(db, code, anna, { type: "start", machineId: ids[0], minutes: 30, room }))).toBe("bad_input");
    }
    expect(await failure(s.actOnLaundry(db, code, anna, { type: "set_broken", machineId: ids[0] }))).toBe("bad_input");
    expect(await failure(s.viewLaundry(db, "nosuch1", anna))).toBe("not_found");
    expect(await failure(s.viewLaundry(db, "x' or 1=1", anna))).toBe("not_found");
  });
});

describe("administration", () => {
  it("needs the secret, and only the secret of that dorm", async () => {
    const other = await s.createDorm(db, { dormName: "Other", laundryName: "L", washers: 1, dryers: 0 });
    expect(await failure(s.viewAdmin(db, admin.dormId, ""))).toBe("forbidden");
    expect(await failure(s.viewAdmin(db, admin.dormId, other.secret))).toBe("forbidden");
    const [l] = await db.select<{ id: string }>("laundries", [["code", "eq", code]]);
    const op = { op: "set_broken", laundryId: l!.id, machineId: ids[0], broken: true };
    expect(await failure(s.changeAdmin(db, other.dormId, other.secret, op))).toBe("not_found");
    const { view } = await s.changeAdmin(db, admin.dormId, admin.secret, op);
    expect(view.laundries[0]!.machines[0]!.status).toBe("broken");
    expect(await failure(start(anna))).toBe("not_free");
  });

  it("adds and removes machines, changes the rule and counts events", async () => {
    const [l] = await db.select<{ id: string }>("laundries", [["code", "eq", code]]);
    const op = (body: object) => s.changeAdmin(db, admin.dormId, admin.secret, { laundryId: l!.id, ...body });
    await op({ op: "add_machine", kind: "dryer" });
    await op({ op: "remove_machine", machineId: ids[1] });
    await op({ op: "set_overdue", minutes: null });
    await start(anna, 0, Date.now() - 1000);
    const view = await s.viewAdmin(db, admin.dormId, admin.secret);
    expect(view.laundries[0]).toMatchObject({ overdueMinutes: null, stats: { starts: 1, moved: 0 } });
    expect(view.laundries[0]!.machines.map((m) => m.label)).toEqual(["1", "3", "4"]);
    expect(view.laundries[0]!.stats.heat).toHaveLength(1);
  });

  it("leaves nothing behind after a bad form", async () => {
    expect(await failure(s.createDorm(db, { dormName: "Ghost", laundryName: "L", washers: 0, dryers: 0 }))).toBe("bad_input");
    expect(await db.select("dorms", [["name", "eq", "Ghost"]])).toEqual([]);
  });
});

describe("shared things", () => {
  it("can be added by anyone and closed only by the author", async () => {
    const { items } = await s.changeItems(db, code, anna, { op: "add", type: "offer", title: " Iron ", room: "214" });
    expect(items).toMatchObject([{ title: "Iron", room: "214", mine: true }]);
    expect(await failure(s.changeItems(db, code, bohdan, { op: "close", id: items[0]!.id }))).toBe("not_yours");
    expect((await s.changeItems(db, code, anna, { op: "close", id: items[0]!.id })).items).toEqual([]);
  });
});

describe("demo", () => {
  it("resets once an hour and is marked as a demo", async () => {
    const { view } = await s.viewLaundry(db, "demo", anna);
    expect(view).toMatchObject({ isDemo: true, name: "Demo laundry" });
    await s.actOnLaundry(db, "demo", anna, { type: "start", machineId: view.machines[0]!.id, minutes: 30, room: "1" });
    expect((await s.viewLaundry(db, "demo", anna)).view.machines[0]!.status).toBe("busy");
    await pg.query("update dorms set demo_reset_at = now() - interval '61 min' where is_demo");
    expect((await s.viewLaundry(db, "demo", anna)).view.machines[0]!.status).toBe("free");
    const stats = (await s.viewAdmin(db, view.dormId, "demo")).laundries[0]!.stats;
    expect(stats.starts).toBeGreaterThan(20);
  });
});

describe("row level security", () => {
  it("lets the public key read change counters and nothing else", async () => {
    await start(anna);
    await pg.exec("set role anon");
    try {
      expect((await pg.query("select * from pulse")).rows.length).toBeGreaterThan(0);
      for (const t of ["dorms", "laundries", "machines", "queue", "items", "events", "push_subs"]) {
        await expect(pg.query(`select * from ${t}`), t).rejects.toThrow(/permission denied/);
      }
      await expect(pg.query("update pulse set rev = 0")).rejects.toThrow(/permission denied/);
      await expect(pg.query("select reset_demo(true)")).rejects.toThrow(/permission denied/);
      await expect(pg.query("select touch_laundry(gen_random_uuid())")).rejects.toThrow(/permission denied/);
    } finally {
      await pg.exec("reset role");
    }
  });

  it("lets the service role do its job", async () => {
    await pg.exec("set role service_role");
    try {
      expect(await failure(start(anna))).toBeNull();
      expect(await failure(s.viewLaundry(db, "demo", anna))).toBeNull();
    } finally {
      await pg.exec("reset role");
    }
  });

  it("bumps the counter on every change", async () => {
    const { view } = await s.viewLaundry(db, code, anna);
    const rev = async () => (await db.select<{ rev: number }>("pulse", [["topic", "eq", view.id]]))[0]!.rev;
    const before = await rev();
    await start(anna);
    expect(await rev()).toBeGreaterThan(before);
  });
});

describe("push endpoints", () => {
  it("accepts only real push services", () => {
    expect(s.isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(s.isPushEndpoint("https://web.push.apple.com/abc")).toBe(true);
    for (const bad of ["http://fcm.googleapis.com/x", "https://evil.com/fcm.googleapis.com", "https://xfcm.googleapis.com.evil.com", "http://169.254.169.254/", "nope"]) {
      expect(s.isPushEndpoint(bad), bad).toBe(false);
    }
  });

  it("saves a browser's subscription and moves it to the latest device id", async () => {
    const endpoint = "https://fcm.googleapis.com/fcm/send/abc";
    const subscription = { endpoint, keys: { p256dh: "key", auth: "auth" } };
    await s.saveSubscription(db, anna, { subscription, lang: "en" });
    await s.saveSubscription(db, bohdan, { subscription, lang: "uk" });
    const rows = await db.select("push_subs", [["endpoint", "eq", endpoint]]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ device_id: bohdan, p256dh: "key", auth: "auth", lang: "uk" });
  });
});
