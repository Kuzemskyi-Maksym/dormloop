import { describe, expect, it } from "vitest";
import {
  HOLD_MINUTES,
  MINUTE,
  mayMove,
  transition,
  type Action,
  type Actor,
  type LaundryState,
  type Machine,
} from "@/lib/transition";

const T0 = Date.UTC(2026, 11, 30, 12);
const anna: Actor = { device: "anna", room: "214" };
const bohdan: Actor = { device: "bohdan", room: "307" };
const vira: Actor = { device: "vira", room: "118" };
const warden: Actor = { device: "warden", room: "-", admin: true };

const machine = (id: string, patch: Partial<Machine> = {}): Machine => ({
  id,
  label: id,
  kind: "washer",
  status: "free",
  startedAt: null,
  busyUntil: null,
  holderDevice: null,
  holderRoom: null,
  ...patch,
});
const room = (machines: Machine[], overdueMinutes: number | null = 15): LaundryState => ({
  machines,
  queue: [],
  overdueMinutes,
});

function run(state: LaundryState, action: Action, now: number) {
  const r = transition(state, action, now);
  if (!r.ok) throw new Error(r.error);
  return r;
}
const start = (actor: Actor, machineId = "m1", minutes = 30): Action => ({ type: "start", actor, machineId, minutes });
const join = (actor: Actor): Action => ({ type: "join", actor, kind: "washer", entryId: `q-${actor.device}` });
const err = (state: LaundryState, action: Action, now: number) => {
  const r = transition(state, action, now);
  return r.ok ? null : r.error;
};

/** Anna is washing in the only machine, Bohdan and then Vira are in line. */
const line = () => {
  let s = run(room([machine("m1")]), start(anna), T0).state;
  s = run(s, join(bohdan), T0 + 1).state;
  return run(s, join(vira), T0 + 2).state;
};

describe("machine states", () => {
  it("goes free → busy → done → free", () => {
    const busy = run(room([machine("m1")]), start(anna), T0).state;
    expect(busy.machines[0]).toMatchObject({ status: "busy", busyUntil: T0 + 30 * MINUTE, holderRoom: "214" });

    expect(run(busy, { type: "tick" }, T0 + 30 * MINUTE - 1).changed).toBe(false);
    const done = run(busy, { type: "tick" }, T0 + 30 * MINUTE);
    expect(done.state.machines[0]!.status).toBe("done");
    expect(done.notices).toEqual([{ device: "anna", type: "done", kind: "washer", label: "m1" }]);

    const free = run(done.state, { type: "collect", actor: anna, machineId: "m1" }, T0 + 42 * MINUTE);
    expect(free.state.machines[0]).toMatchObject({ status: "free", holderDevice: null, busyUntil: null });
    expect(free.events).toContainEqual({ machineId: "m1", type: "collect", minutes: 12, at: T0 + 42 * MINUTE });
  });

  it("reports a finished timer only once", () => {
    const busy = run(room([machine("m1")]), start(anna), T0).state;
    const first = run(busy, { type: "tick" }, T0 + 31 * MINUTE);
    expect(run(first.state, { type: "tick" }, T0 + 32 * MINUTE)).toMatchObject({ changed: false, notices: [] });
  });

  it("does not change its input", () => {
    const before = line();
    const copy = structuredClone(before);
    run(before, { type: "release", actor: anna, machineId: "m1" }, T0 + MINUTE);
    expect(before).toEqual(copy);
  });

  it("rejects a taken, broken or unknown machine and a bad duration", () => {
    const s = room([machine("m1"), machine("m2", { status: "broken" })]);
    const busy = run(s, start(anna), T0).state;
    expect(err(busy, start(bohdan), T0)).toBe("not_free");
    expect(err(busy, start(bohdan, "m2"), T0)).toBe("not_free");
    expect(err(busy, start(bohdan, "nope"), T0)).toBe("not_found");
    for (const minutes of [0, -5, 1.5, 241, NaN]) expect(err(s, start(anna, "m1", minutes), T0)).toBe("bad_duration");
  });
});

describe("permissions", () => {
  it("lets only the holder or an admin free a machine", () => {
    const busy = run(room([machine("m1")]), start(anna), T0).state;
    const release = (actor: Actor): Action => ({ type: "release", actor, machineId: "m1" });
    expect(err(busy, release(bohdan), T0)).toBe("not_yours");
    expect(err(busy, release(anna), T0)).toBeNull();
    expect(err(busy, release(warden), T0)).toBeNull();
    expect(err(busy, { type: "collect", actor: bohdan, machineId: "m1" }, T0 + 31 * MINUTE)).toBe("not_yours");
  });

  it("does not accept 'collected' while the machine is still running", () => {
    const busy = run(room([machine("m1")]), start(anna), T0).state;
    expect(err(busy, { type: "collect", actor: anna, machineId: "m1" }, T0)).toBe("not_done");
  });

  it("lets only an admin mark a machine as broken", () => {
    const s = line();
    expect(err(s, { type: "set_broken", actor: anna, machineId: "m1", broken: true }, T0 + 5)).toBe("admin_only");
    const broken = run(s, { type: "set_broken", actor: warden, machineId: "m1", broken: true }, T0 + 5).state;
    expect(broken.machines[0]).toMatchObject({ status: "broken", holderDevice: null });
    const fixed = run(broken, { type: "set_broken", actor: warden, machineId: "m1", broken: false }, T0 + 6);
    expect(fixed.notices).toEqual([{ device: "bohdan", type: "called", kind: "washer", label: null }]);
  });
});

describe("abandoned laundry", () => {
  const finished = T0 + 30 * MINUTE;
  const move = (actor: Actor): Action => ({ type: "move", actor, machineId: "m1" });

  it("can be moved by the next person, and only after the grace period", () => {
    const s = line();
    expect(err(s, move(bohdan), finished + 15 * MINUTE - 1)).toBe("not_overdue");
    expect(err(s, move(vira), finished + 15 * MINUTE)).toBe("not_next");
    const r = run(s, move(bohdan), finished + 15 * MINUTE);
    expect(r.state.machines[0]!.status).toBe("free");
    expect(r.notices.map((n) => `${n.type}:${n.device}`)).toEqual(["done:anna", "moved:anna", "called:bohdan"]);
  });

  it("can be moved by anyone when nobody is in line", () => {
    const s = run(room([machine("m1")]), start(anna), T0).state;
    expect(err(s, move(vira), finished + 15 * MINUTE)).toBeNull();
  });

  it("can never be moved when the laundry forbids it", () => {
    const s = run(room([machine("m1")], null), start(anna), T0).state;
    expect(err(s, move(bohdan), finished + 999 * MINUTE)).toBe("not_overdue");
    const done = run(s, { type: "tick" }, finished).state;
    expect(mayMove(done, done.machines[0]!, "bohdan", finished + 999 * MINUTE)).toBe(false);
  });
});

describe("queue", () => {
  it("offers a freed machine to the first in line and holds it", () => {
    const freed = run(line(), { type: "release", actor: anna, machineId: "m1" }, T0 + MINUTE);
    expect(freed.notices).toEqual([{ device: "bohdan", type: "called", kind: "washer", label: null }]);
    expect(err(freed.state, start(vira), T0 + 2 * MINUTE)).toBe("reserved");
    expect(err(freed.state, start(anna), T0 + 2 * MINUTE)).toBe("reserved");
    const taken = run(freed.state, start(bohdan), T0 + 2 * MINUTE).state;
    expect(taken.queue.map((q) => q.device)).toEqual(["vira"]);
    expect(taken.queue[0]!.calledAt).toBeNull();
  });

  it("passes the turn on when the first person does not show up", () => {
    const freed = run(line(), { type: "release", actor: anna, machineId: "m1" }, T0 + MINUTE).state;
    const later = run(freed, { type: "tick" }, T0 + (1 + HOLD_MINUTES) * MINUTE);
    expect(later.state.queue.map((q) => q.device)).toEqual(["vira"]);
    expect(later.notices).toEqual([{ device: "vira", type: "called", kind: "washer", label: null }]);
  });

  it("passes the turn on when the called person leaves", () => {
    const freed = run(line(), { type: "release", actor: anna, machineId: "m1" }, T0 + MINUTE).state;
    const r = run(freed, { type: "leave", actor: bohdan, kind: "washer" }, T0 + 2 * MINUTE);
    expect(r.notices.map((n) => n.device)).toEqual(["vira"]);
  });

  it("keeps a spare machine open to everyone", () => {
    let s = room([machine("m1"), machine("m2")]);
    s = run(s, start(anna, "m1"), T0).state;
    s = run(s, start(anna, "m2"), T0).state;
    s = run(s, join(bohdan), T0 + 1).state;
    s = run(s, { type: "release", actor: anna, machineId: "m1" }, T0 + 2).state;
    expect(err(s, start(vira, "m1"), T0 + 3)).toBe("reserved");
    s = run(s, { type: "release", actor: anna, machineId: "m2" }, T0 + 3).state;
    expect(err(s, start(vira, "m1"), T0 + 4)).toBeNull();
  });

  it("refuses pointless and duplicate entries", () => {
    expect(err(room([machine("m1")]), join(anna), T0)).toBe("machine_available");
    expect(err(line(), join(bohdan), T0 + 3)).toBe("already_queued");
    expect(err(room([machine("m1", { status: "broken" })]), join(anna), T0)).toBe("not_found");
    expect(err(line(), { type: "leave", actor: anna, kind: "washer" }, T0 + 3)).toBe("not_found");
  });

  it("keeps washers and dryers apart", () => {
    let s = room([machine("m1"), machine("d1", { kind: "dryer" })]);
    s = run(s, start(anna), T0).state;
    s = run(s, join(bohdan), T0 + 1).state;
    expect(err(s, start(vira, "d1"), T0 + 2)).toBeNull();
  });
});
