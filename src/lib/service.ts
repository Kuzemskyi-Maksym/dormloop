// Everything the API can do, independent of HTTP. Loads state, asks `transition`, commits.
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import type { Db } from "./db";
import {
  HOLD_MINUTES,
  MINUTE,
  mayMove,
  mayStart,
  queueOf,
  transition,
  type Action,
  type ErrorCode,
  type Kind,
  type LaundryState,
  type Notice,
  type Status,
} from "./transition";

export type AppErrorCode = ErrorCode | "bad_input" | "forbidden" | "conflict" | "too_many";

export class AppError extends Error {
  constructor(public code: AppErrorCode) {
    super(code);
  }
}

/** A notice plus the laundry it is about, so that a tap on the push opens the right page. */
export type LaundryNotice = Notice & { code: string };

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

// ---------------------------------------------------------------- input checks

const str = (v: unknown, max: number): string => {
  if (typeof v !== "string") throw new AppError("bad_input");
  const s = v.replace(/\s+/g, " ").trim();
  if (s.length < 1 || s.length > max) throw new AppError("bad_input");
  return s;
};
const int = (v: unknown, min: number, max: number): number => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) throw new AppError("bad_input");
  return v;
};
export const parseRoom = (v: unknown): string => {
  const s = str(v, 8);
  if (!/^[\p{L}\d][\p{L}\d\-/ ]*$/u.test(s)) throw new AppError("bad_input");
  return s;
};
const parseKind = (v: unknown): Kind => {
  if (v !== "washer" && v !== "dryer") throw new AppError("bad_input");
  return v;
};
const parseId = (v: unknown): string => {
  if (typeof v !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v)) throw new AppError("not_found");
  return v;
};

// ---------------------------------------------------------------- rows

interface DormRow {
  id: string;
  name: string;
  admin_secret_hash: string;
  is_demo: boolean;
}
interface LaundryRow {
  id: string;
  dorm_id: string;
  name: string;
  code: string;
  overdue_minutes: number | null;
  version: number;
}
type Time = string | Date | null;
interface MachineRow {
  id: string;
  label: string;
  kind: Kind;
  status: Status;
  started_at: Time;
  busy_until: Time;
  holder_device: string | null;
  holder_room: string | null;
  position: number;
}
interface QueueRow {
  id: string;
  kind: Kind;
  device_id: string;
  room: string;
  created_at: Time;
  called_at: Time;
}
interface ItemRow {
  id: string;
  type: "offer" | "request";
  title: string;
  room: string;
  device_id: string;
  created_at: Time;
}

const ms = (t: Time) => (t === null ? null : new Date(t).getTime());
const iso = (t: number | null) => (t === null ? null : new Date(t).toISOString());

// ---------------------------------------------------------------- loading and committing

async function findLaundry(db: Db, code: string): Promise<LaundryRow> {
  if (!/^[a-z0-9]{4,12}$/.test(code)) throw new AppError("not_found");
  if (code === "demo") await db.rpc("reset_demo", { p_force: false });
  const [row] = await db.select<LaundryRow>("laundries", [["code", "eq", code]]);
  if (!row) throw new AppError("not_found");
  return row;
}

async function loadState(db: Db, laundry: LaundryRow): Promise<LaundryState> {
  const [machines, queue] = await Promise.all([
    db.select<MachineRow>("machines", [["laundry_id", "eq", laundry.id]], { order: "position" }),
    db.select<QueueRow>("queue", [["laundry_id", "eq", laundry.id]]),
  ]);
  return {
    overdueMinutes: laundry.overdue_minutes,
    machines: machines.map((m) => ({
      id: m.id,
      label: m.label,
      kind: m.kind,
      status: m.status,
      startedAt: ms(m.started_at),
      busyUntil: ms(m.busy_until),
      holderDevice: m.holder_device,
      holderRoom: m.holder_room,
    })),
    queue: queue.map((q) => ({
      id: q.id,
      kind: q.kind,
      device: q.device_id,
      room: q.room,
      createdAt: ms(q.created_at)!,
      calledAt: ms(q.called_at),
    })),
  };
}

/** Load → transition → commit, retried when another phone was faster. */
async function apply(
  db: Db,
  find: () => Promise<LaundryRow>,
  action: Action,
  now: number,
): Promise<{ laundry: LaundryRow; state: LaundryState; notices: LaundryNotice[] }> {
  for (let attempt = 0; attempt < 6; attempt++) {
    // The version is read before the state, so a state that changed in between fails to commit.
    const laundry = await find();
    const result = transition(await loadState(db, laundry), action, now);
    if (!result.ok) throw new AppError(result.error);
    if (!result.changed) return { laundry, state: result.state, notices: [] };
    const { machines, queue } = result.state;
    const committed = await db.rpc<boolean>("commit_laundry", {
      p_laundry: laundry.id,
      p_version: laundry.version,
      p_machines: machines.map((m) => ({
        id: m.id,
        status: m.status,
        started_at: iso(m.startedAt),
        busy_until: iso(m.busyUntil),
        holder_device: m.holderDevice,
        holder_room: m.holderRoom,
      })),
      p_queue: queue.map((q) => ({
        id: q.id,
        kind: q.kind,
        device_id: q.device,
        room: q.room,
        created_at: iso(q.createdAt),
        called_at: iso(q.calledAt),
      })),
      p_events: result.events.map((e) => ({ machine_id: e.machineId, type: e.type, minutes: e.minutes, at: iso(e.at) })),
    });
    if (committed) {
      const notices = result.notices.map((n) => ({ ...n, code: laundry.code }));
      return { laundry, state: result.state, notices };
    }
    await new Promise((r) => setTimeout(r, randomInt(10, 60) * (attempt + 1)));
  }
  throw new AppError("conflict");
}

// ---------------------------------------------------------------- the laundry page

function publicView(laundry: LaundryRow, dorm: DormRow, state: LaundryState, device: string, now: number) {
  const line = (kind: Kind) =>
    queueOf(state, kind).map((q) => ({
      room: q.room,
      mine: q.device === device,
      heldUntil: q.calledAt === null ? null : q.calledAt + HOLD_MINUTES * MINUTE,
    }));
  return {
    id: laundry.id,
    dormId: dorm.id,
    code: laundry.code,
    name: laundry.name,
    dormName: dorm.name,
    isDemo: dorm.is_demo,
    overdueMinutes: laundry.overdue_minutes,
    now,
    machines: state.machines.map((m) => ({
      id: m.id,
      label: m.label,
      kind: m.kind,
      status: m.status,
      startedAt: m.startedAt,
      busyUntil: m.busyUntil,
      room: m.holderRoom,
      mine: m.holderDevice === device,
      canStart: mayStart(state, m, device),
      canMove: mayMove(state, m, device, now),
    })),
    queue: { washer: line("washer"), dryer: line("dryer") },
  };
}
export type LaundryView = ReturnType<typeof publicView>;
export type MachineView = LaundryView["machines"][number];

async function getDorm(db: Db, id: string): Promise<DormRow> {
  const [dorm] = await db.select<DormRow>("dorms", [["id", "eq", id]]);
  if (!dorm) throw new AppError("not_found");
  return dorm;
}

export async function viewLaundry(db: Db, code: string, device: string, now = Date.now()) {
  const r = await apply(db, () => findLaundry(db, code), { type: "tick" }, now);
  const dorm = await getDorm(db, r.laundry.dorm_id);
  return { view: publicView(r.laundry, dorm, r.state, device, now), notices: r.notices };
}

export async function actOnLaundry(
  db: Db,
  code: string,
  device: string,
  body: Record<string, unknown>,
  now = Date.now(),
) {
  const needsRoom = body.type === "start" || body.type === "join";
  const actor = { device, room: needsRoom ? parseRoom(body.room) : "" };
  let action: Action;
  switch (body.type) {
    case "start":
      action = { type: "start", actor, machineId: parseId(body.machineId), minutes: int(body.minutes, 1, 240) };
      break;
    case "release":
    case "collect":
    case "move":
      action = { type: body.type, actor, machineId: parseId(body.machineId) };
      break;
    case "join":
      action = { type: "join", actor, kind: parseKind(body.kind), entryId: randomUUID() };
      break;
    case "leave":
      action = { type: "leave", actor, kind: parseKind(body.kind) };
      break;
    default:
      throw new AppError("bad_input");
  }
  const r = await apply(db, () => findLaundry(db, code), action, now);
  const dorm = await getDorm(db, r.laundry.dorm_id);
  return { view: publicView(r.laundry, dorm, r.state, device, now), notices: r.notices };
}

// ---------------------------------------------------------------- shared things

export async function listItems(db: Db, code: string, device: string) {
  const laundry = await findLaundry(db, code);
  const rows = await db.select<ItemRow>("items", [["dorm_id", "eq", laundry.dorm_id], ["closed_at", "is", null]], {
    order: "created_at",
    desc: true,
    limit: 200,
  });
  return {
    dormId: laundry.dorm_id,
    isDemo: laundry.code === "demo",
    items: rows.map((i) => ({
      id: i.id,
      type: i.type,
      title: i.title,
      room: i.room,
      createdAt: ms(i.created_at)!,
      mine: i.device_id === device,
    })),
  };
}
export type ItemsView = Awaited<ReturnType<typeof listItems>>;

export async function changeItems(db: Db, code: string, device: string, body: Record<string, unknown>) {
  const laundry = await findLaundry(db, code);
  if (body.op === "add") {
    if (body.type !== "offer" && body.type !== "request") throw new AppError("bad_input");
    await db.insert("items", {
      dorm_id: laundry.dorm_id,
      type: body.type,
      title: str(body.title, 80),
      room: parseRoom(body.room),
      device_id: device,
    });
  } else if (body.op === "close") {
    const closed = await db.update(
      "items",
      [["id", "eq", parseId(body.id)], ["dorm_id", "eq", laundry.dorm_id], ["device_id", "eq", device]],
      { closed_at: new Date().toISOString() },
    );
    if (closed.length === 0) throw new AppError("not_yours");
  } else throw new AppError("bad_input");
  return listItems(db, code, device);
}

// ---------------------------------------------------------------- administration

const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no look-alikes: these get typed by hand
const newCode = () => Array.from({ length: 7 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");

async function insertLaundry(db: Db, dormId: string, body: Record<string, unknown>) {
  const name = str(body.laundryName, 60);
  const washers = int(body.washers, 0, 20);
  const dryers = int(body.dryers, 0, 20);
  if (washers + dryers < 1) throw new AppError("bad_input");
  const [laundry] = await db.insert<LaundryRow>("laundries", { dorm_id: dormId, name, code: newCode(), overdue_minutes: 15 });
  await db.insert(
    "machines",
    Array.from({ length: washers + dryers }, (_, i) => ({
      laundry_id: laundry!.id,
      label: String(i + 1),
      kind: i < washers ? "washer" : "dryer",
      position: i + 1,
    })),
  );
  return laundry!;
}

export async function createDorm(db: Db, body: Record<string, unknown>) {
  const name = str(body.dormName, 60);
  // Validate everything before the first write, so that a bad form leaves nothing behind.
  str(body.laundryName, 60);
  if (int(body.washers, 0, 20) + int(body.dryers, 0, 20) < 1) throw new AppError("bad_input");
  const secret = randomBytes(24).toString("base64url");
  const [dorm] = await db.insert<DormRow>("dorms", { name, admin_secret_hash: sha256(secret) });
  await insertLaundry(db, dorm!.id, body);
  return { dormId: dorm!.id, secret };
}

async function requireAdmin(db: Db, dormId: string, secret: string): Promise<DormRow> {
  const [dorm] = await db.select<DormRow>("dorms", [["id", "eq", parseId(dormId)]]);
  // Same answer for a wrong dorm and a wrong secret.
  const expected = Buffer.from(dorm?.admin_secret_hash ?? sha256(randomUUID()), "hex");
  if (!timingSafeEqual(expected, createHash("sha256").update(secret).digest()) || !dorm) throw new AppError("forbidden");
  return dorm;
}

interface Stats {
  starts: number;
  moved: number;
  idle: number | null;
  heat: { dow: number; hour: number; n: number }[];
}

export async function viewAdmin(db: Db, dormId: string, secret: string) {
  if (secret === "demo") await db.rpc("reset_demo", { p_force: false });
  const dorm = await requireAdmin(db, dormId, secret);
  const laundries = await db.select<LaundryRow>("laundries", [["dorm_id", "eq", dorm.id]], { order: "created_at" });
  return {
    name: dorm.name,
    isDemo: dorm.is_demo,
    laundries: await Promise.all(
      laundries.map(async (l) => ({
        id: l.id,
        name: l.name,
        code: l.code,
        overdueMinutes: l.overdue_minutes,
        machines: (await loadState(db, l)).machines.map(({ id, label, kind, status, holderRoom }) => ({
          id,
          label,
          kind,
          status,
          room: holderRoom,
        })),
        stats: await db.rpc<Stats>("laundry_stats", { p_laundry: l.id }),
      })),
    ),
  };
}
export type AdminView = Awaited<ReturnType<typeof viewAdmin>>;

export async function changeAdmin(db: Db, dormId: string, secret: string, body: Record<string, unknown>, now = Date.now()) {
  const dorm = await requireAdmin(db, dormId, secret);
  let notices: LaundryNotice[] = [];

  const ownLaundry = async () => {
    const [l] = await db.select<LaundryRow>("laundries", [["id", "eq", parseId(body.laundryId)], ["dorm_id", "eq", dorm.id]]);
    if (!l) throw new AppError("not_found");
    return l;
  };

  switch (body.op) {
    case "add_laundry": {
      const existing = await db.select("laundries", [["dorm_id", "eq", dorm.id]]);
      if (existing.length >= 30) throw new AppError("too_many");
      await insertLaundry(db, dorm.id, body);
      break;
    }
    case "set_overdue": {
      const laundry = await ownLaundry();
      const minutes = body.minutes === null ? null : int(body.minutes, 1, 240);
      await db.update("laundries", [["id", "eq", laundry.id]], { overdue_minutes: minutes });
      await db.rpc("touch_laundry", { p_laundry: laundry.id });
      break;
    }
    case "add_machine": {
      const laundry = await ownLaundry();
      const { machines } = await loadState(db, laundry);
      if (machines.length >= 40) throw new AppError("too_many");
      const rows = await db.select<MachineRow>("machines", [["laundry_id", "eq", laundry.id]], { order: "position", desc: true, limit: 1 });
      const position = (rows[0]?.position ?? 0) + 1;
      await db.insert("machines", {
        laundry_id: laundry.id,
        kind: parseKind(body.kind),
        label: body.label === undefined ? String(position) : str(body.label, 20),
        position,
      });
      await db.rpc("touch_laundry", { p_laundry: laundry.id });
      break;
    }
    case "remove_machine": {
      const laundry = await ownLaundry();
      await db.remove("machines", [["id", "eq", parseId(body.machineId)], ["laundry_id", "eq", laundry.id]]);
      await db.rpc("touch_laundry", { p_laundry: laundry.id });
      break;
    }
    case "set_broken":
    case "release": {
      const machineId = parseId(body.machineId);
      const actor = { device: "admin", room: "", admin: true };
      const action: Action =
        body.op === "release"
          ? { type: "release", actor, machineId }
          : { type: "set_broken", actor, machineId, broken: body.broken === true };
      notices = (await apply(db, ownLaundry, action, now)).notices;
      break;
    }
    default:
      throw new AppError("bad_input");
  }
  return { view: await viewAdmin(db, dormId, secret), notices };
}

// ---------------------------------------------------------------- notifications

export async function saveSubscription(db: Db, device: string, body: Record<string, unknown>) {
  const sub = body.subscription as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null | undefined;
  const endpoint = str(sub?.endpoint, 1000);
  if (!isPushEndpoint(endpoint)) throw new AppError("bad_input");
  await db.upsert(
    "push_subs",
    {
      endpoint,
      device_id: device,
      p256dh: str(sub?.keys?.p256dh, 200),
      auth: str(sub?.keys?.auth, 100),
      lang: body.lang === "en" ? "en" : "uk",
    },
    "endpoint",
  );
}

/** The server will POST to this address, so only the browsers' own push services are allowed. */
export function isPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  const hosts = ["fcm.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"];
  return url.protocol === "https:" && url.port === "" && hosts.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
}

/** Called every minute: finishes timers and expired holds in laundries nobody is looking at. */
export async function sweep(db: Db, now = Date.now()): Promise<LaundryNotice[]> {
  await db.rpc("reset_demo", { p_force: false });
  const [due, held] = await Promise.all([
    db.select<{ laundry_id: string }>("machines", [["status", "eq", "busy"], ["busy_until", "lte", iso(now)]], { limit: 500 }),
    db.select<{ laundry_id: string }>("queue", [["called_at", "lte", iso(now - HOLD_MINUTES * MINUTE)]], { limit: 500 }),
  ]);
  const ids = [...new Set([...due, ...held].map((r) => r.laundry_id))];
  const results = await Promise.allSettled(
    ids.map((id) =>
      apply(
        db,
        async () => {
          const [l] = await db.select<LaundryRow>("laundries", [["id", "eq", id]]);
          if (!l) throw new AppError("not_found");
          return l;
        },
        { type: "tick" },
        now,
      ),
    ),
  );
  return results.flatMap((r) => {
    if (r.status === "fulfilled") return r.value.notices;
    console.error("sweep failed", r.reason);
    return [];
  });
}
