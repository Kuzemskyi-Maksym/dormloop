// The whole rule book of a laundry room as one pure function.
// No clock, no database, no randomness: everything comes in through the arguments.

export type Kind = "washer" | "dryer";
export type Status = "free" | "busy" | "done" | "broken";

export interface Machine {
  id: string;
  label: string;
  kind: Kind;
  status: Status;
  startedAt: number | null;
  busyUntil: number | null;
  holderDevice: string | null;
  holderRoom: string | null;
}

export interface QueueEntry {
  id: string;
  kind: Kind;
  device: string;
  room: string;
  createdAt: number;
  /** Set when a machine is being held for this person. */
  calledAt: number | null;
}

export interface LaundryState {
  machines: Machine[];
  queue: QueueEntry[];
  /** Minutes a finished load may sit before it may be moved. null = never. */
  overdueMinutes: number | null;
}

export interface Actor {
  device: string;
  room: string;
  admin?: boolean;
}

export type Action =
  | { type: "tick" }
  | { type: "start"; actor: Actor; machineId: string; minutes: number }
  | { type: "release"; actor: Actor; machineId: string }
  | { type: "collect"; actor: Actor; machineId: string }
  | { type: "move"; actor: Actor; machineId: string }
  | { type: "join"; actor: Actor; kind: Kind; entryId: string }
  | { type: "leave"; actor: Actor; kind: Kind }
  | { type: "set_broken"; actor: Actor; machineId: string; broken: boolean };

export type ErrorCode =
  | "not_found"
  | "not_yours"
  | "not_free"
  | "not_done"
  | "not_overdue"
  | "not_next"
  | "reserved"
  | "already_queued"
  | "machine_available"
  | "bad_duration"
  | "admin_only";

export interface LogEvent {
  machineId: string | null;
  type: "start" | "finish" | "release" | "collect" | "move" | "join" | "leave" | "expire" | "broken" | "repaired";
  minutes: number | null;
  at: number;
}

export interface Notice {
  device: string;
  type: "done" | "called" | "moved";
  kind: Kind;
  label: string | null;
}

export type Result =
  | { ok: true; state: LaundryState; events: LogEvent[]; notices: Notice[]; changed: boolean }
  | { ok: false; error: ErrorCode };

export const MINUTE = 60_000;
/** How long a free machine is held for the next person in line. */
export const HOLD_MINUTES = 10;
export const MIN_MINUTES = 1;
export const MAX_MINUTES = 240;

const FREE = { status: "free", startedAt: null, busyUntil: null, holderDevice: null, holderRoom: null } as const;

export function queueOf(state: LaundryState, kind: Kind): QueueEntry[] {
  return state.queue
    .filter((q) => q.kind === kind)
    .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
}

export function isOverdue(m: Machine, overdueMinutes: number | null, now: number): boolean {
  return (
    m.status === "done" &&
    m.busyUntil !== null &&
    overdueMinutes !== null &&
    now >= m.busyUntil + overdueMinutes * MINUTE
  );
}

/** The next person in line may move an overdue load. With no line, anyone may. */
export function mayMove(state: LaundryState, m: Machine, device: string, now: number): boolean {
  if (!isOverdue(m, state.overdueMinutes, now)) return false;
  const line = queueOf(state, m.kind);
  return line.length === 0 || line[0]!.device === device;
}

/** A free machine is open to you if it is held for you, or if nobody in line needs it. */
export function mayStart(state: LaundryState, m: Machine, device: string): boolean {
  if (m.status !== "free") return false;
  const called = queueOf(state, m.kind).filter((q) => q.calledAt !== null);
  const free = state.machines.filter((x) => x.kind === m.kind && x.status === "free").length;
  return free > called.length || called.some((q) => q.device === device);
}

/** Applies everything that time alone changes: finished timers, expired holds, new calls. */
function settle(state: LaundryState, now: number) {
  const events: LogEvent[] = [];
  const notices: Notice[] = [];
  let changed = false;

  const machines = state.machines.map((m) => {
    if (m.status !== "busy" || m.busyUntil === null || now < m.busyUntil) return m;
    changed = true;
    events.push({ machineId: m.id, type: "finish", minutes: null, at: m.busyUntil });
    if (m.holderDevice) notices.push({ device: m.holderDevice, type: "done", kind: m.kind, label: m.label });
    return { ...m, status: "done" as const };
  });

  const queue: QueueEntry[] = [];
  for (const kind of ["washer", "dryer"] as const) {
    const free = machines.filter((m) => m.kind === kind && m.status === "free").length;
    const line = queueOf(state, kind).filter((q) => {
      const expired = q.calledAt !== null && now >= q.calledAt + HOLD_MINUTES * MINUTE;
      if (expired) {
        changed = true;
        events.push({ machineId: null, type: "expire", minutes: null, at: now });
      }
      return !expired;
    });
    line.forEach((q, i) => {
      if (i < free && q.calledAt === null) {
        changed = true;
        notices.push({ device: q.device, type: "called", kind, label: null });
        queue.push({ ...q, calledAt: now });
      } else if (i >= free && q.calledAt !== null) {
        changed = true; // the machine held for them broke or was taken by the person before them
        queue.push({ ...q, calledAt: null });
      } else {
        queue.push(q);
      }
    });
  }
  return { state: { ...state, machines, queue }, events, notices, changed };
}

export function transition(input: LaundryState, action: Action, now: number): Result {
  const before = settle(input, now);
  const state = before.state;
  const fail = (error: ErrorCode): Result => ({ ok: false, error });

  const events = [...before.events];
  const notices = [...before.notices];
  const log = (machineId: string | null, type: LogEvent["type"], minutes: number | null = null) =>
    events.push({ machineId, type, minutes, at: now });

  /** Settles once more, so that a machine freed by this action is offered to the line at once. */
  const done = (next: LaundryState): Result => {
    const after = settle(next, now);
    return {
      ok: true,
      state: after.state,
      events: [...events, ...after.events],
      notices: [...notices, ...after.notices],
      changed: true,
    };
  };
  const withMachine = (id: string, patch: Partial<Machine>, base = state): LaundryState => ({
    ...base,
    machines: base.machines.map((m) => (m.id === id ? { ...m, ...patch } : m)),
  });
  const idle = (m: Machine) => Math.max(0, Math.round((now - (m.busyUntil ?? now)) / MINUTE));

  if (action.type === "tick") return { ok: true, ...before };

  const { actor } = action;

  if (action.type === "join") {
    const line = queueOf(state, action.kind);
    if (line.some((q) => q.device === actor.device)) return fail("already_queued");
    const usable = state.machines.filter((m) => m.kind === action.kind && m.status !== "broken");
    if (usable.length === 0) return fail("not_found");
    if (usable.some((m) => mayStart(state, m, actor.device))) return fail("machine_available");
    log(null, "join");
    // Keep arrival order even if two people join in the same millisecond.
    const createdAt = Math.max(now, (line.at(-1)?.createdAt ?? 0) + 1);
    return done({
      ...state,
      queue: [
        ...state.queue,
        { id: action.entryId, kind: action.kind, device: actor.device, room: actor.room, createdAt, calledAt: null },
      ],
    });
  }

  if (action.type === "leave") {
    const mine = state.queue.find((q) => q.kind === action.kind && q.device === actor.device);
    if (!mine) return fail("not_found");
    log(null, "leave");
    return done({ ...state, queue: state.queue.filter((q) => q !== mine) });
  }

  const machine = state.machines.find((m) => m.id === action.machineId);
  if (!machine) return fail("not_found");
  const owns = machine.holderDevice === actor.device || actor.admin === true;

  switch (action.type) {
    case "start": {
      const { minutes } = action;
      if (!Number.isInteger(minutes) || minutes < MIN_MINUTES || minutes > MAX_MINUTES) return fail("bad_duration");
      if (machine.status !== "free") return fail("not_free");
      if (!mayStart(state, machine, actor.device)) return fail("reserved");
      log(machine.id, "start", minutes);
      const next = withMachine(machine.id, {
        status: "busy",
        startedAt: now,
        busyUntil: now + minutes * MINUTE,
        holderDevice: actor.device,
        holderRoom: actor.room,
      });
      return done({
        ...next,
        queue: next.queue.filter((q) => !(q.kind === machine.kind && q.device === actor.device)),
      });
    }
    case "release":
      if (machine.status !== "busy" && machine.status !== "done") return fail("not_found");
      if (!owns) return fail("not_yours");
      log(machine.id, machine.status === "done" ? "collect" : "release", idle(machine));
      return done(withMachine(machine.id, FREE));
    case "collect":
      if (machine.status !== "done") return fail("not_done");
      if (!owns) return fail("not_yours");
      log(machine.id, "collect", idle(machine));
      return done(withMachine(machine.id, FREE));
    case "move":
      if (!isOverdue(machine, state.overdueMinutes, now)) return fail("not_overdue");
      if (!mayMove(state, machine, actor.device, now)) return fail("not_next");
      log(machine.id, "move", idle(machine));
      if (machine.holderDevice) {
        notices.push({ device: machine.holderDevice, type: "moved", kind: machine.kind, label: machine.label });
      }
      return done(withMachine(machine.id, FREE));
    case "set_broken": {
      if (!actor.admin) return fail("admin_only");
      if (action.broken === (machine.status === "broken")) return { ok: true, ...before };
      log(machine.id, action.broken ? "broken" : "repaired");
      return done(withMachine(machine.id, action.broken ? { ...FREE, status: "broken" } : FREE));
    }
  }
}
