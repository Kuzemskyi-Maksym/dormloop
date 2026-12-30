"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, getRoom, isSecondPhone, saveRoom, store, useLive, usePush } from "@/lib/client";
import { useLang, type Key, type T } from "@/lib/i18n";
import type { LaundryView, MachineView } from "@/lib/service";
import type { Kind } from "@/lib/transition";
import { Porthole } from "./Porthole";
import { Problem, Shell } from "./Shell";
import { Tabs } from "./Tabs";

const MIN = 60_000;
const clock = (at: number) =>
  new Date(at).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const nameOf = (t: T, m: { kind: Kind; label: string }) => t(m.kind, { n: m.label });

/** What to do next: `start` one machine or `join` the line. Both need a room number. */
type Intent = { type: "start"; machine: MachineView } | { type: "join"; kind: Kind };

export function LaundryPage({ code }: { code: string }) {
  const { t, lang } = useLang();
  const url = `/api/l/${code}`;
  const { data, error, refresh, accept } = useLive<LaundryView>(url, (d) => d.id);
  const push = usePush(lang);
  const [intent, setIntent] = useState<Intent | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [phone2, setPhone2] = useState(false);
  const [moved, setMoved] = useState<MachineView | null>(null);
  const now = useServerNow(data, refresh);

  useEffect(() => setPhone2(isSecondPhone()), []);
  useEffect(() => {
    if (data && !data.isDemo) store.set("dormloop.last", code);
  }, [data, code]);

  // If my finished load disappears without me touching it, somebody moved it.
  const previous = useRef<LaundryView | null>(null);
  const freedByMe = useRef<string | null>(null);
  useEffect(() => {
    const lost = previous.current?.machines.find(
      (m) => m.mine && m.status === "done" && !data?.machines.some((x) => x.id === m.id && x.mine),
    );
    if (lost && data && freedByMe.current !== lost.id) setMoved(lost);
    previous.current = data;
  }, [data]);

  const act = useCallback(
    async (body: Record<string, unknown>) => {
      setPending(true);
      setFailed(null);
      if (body.type === "collect" || body.type === "release") freedByMe.current = String(body.machineId);
      if (body.type === "start") freedByMe.current = null;
      try {
        accept(await api<LaundryView>(url, body));
        return true;
      } catch (e) {
        setFailed(e instanceof ApiError ? e.message : "server");
        void refresh();
        return false;
      } finally {
        setPending(false);
      }
    },
    [url, accept, refresh],
  );

  const mineDone = data?.machines.filter((m) => m.mine && m.status === "done") ?? [];
  const called = data ? (["washer", "dryer"] as const).flatMap((k) => data.queue[k].filter((q) => q.mine && q.heldUntil)) : [];
  const alerts = mineDone.length + called.length;
  const title = mineDone.length ? t("doneTitle") : called.length ? t("calledTitle") : null;
  useEffect(() => {
    if (!title) return;
    const old = document.title;
    document.title = `● ${title}`;
    navigator.vibrate?.([200, 100, 200]);
    return () => {
      document.title = old;
    };
  }, [title, alerts]);

  if (!data) {
    if (error === "not_found") return <Problem title={t("notFoundTitle")} body={t("notFoundBody")} />;
    return (
      <Shell>
        <p className="py-10 text-soft" role="status">
          {error ? errorText(t, error) : t("loading")}
        </p>
      </Shell>
    );
  }

  const free = data.machines.filter((m) => m.canStart).length;
  const nextEnd = Math.min(...data.machines.filter((m) => m.status === "busy").map((m) => m.busyUntil!));
  const joined = data.queue.washer.some((q) => q.mine) || data.queue.dryer.some((q) => q.mine);
  const involved = joined || data.machines.some((m) => m.mine);

  return (
    <Shell>
      {data.isDemo && (
        <aside className="mb-4 rounded-2xl bg-ink px-4 py-3 text-sm text-white">
          <p>{t("demoBanner")}</p>
          <p className="mt-1 flex flex-wrap gap-x-5">
            {phone2 ? (
              <strong className="py-1.5">{t("phone2")}</strong>
            ) : (
              <a className="py-1.5 font-semibold underline underline-offset-3" href="/l/demo?phone=2" target="_blank" rel="noopener">
                {t("secondPhone")}
              </a>
            )}
            <a className="py-1.5 font-semibold underline underline-offset-3" href={`/admin/${data.dormId}#demo`} target="_blank" rel="noopener">
              {t("demoAdmin")}
            </a>
          </p>
        </aside>
      )}

      <Tabs code={code} active="laundry" />

      <h1 className="mt-6 text-2xl">{data.name}</h1>
      <p className="mt-1 text-soft">{data.dormName}</p>
      <p className="mt-3 font-semibold" data-testid="summary">
        {free > 0 ? t("summaryFree", { n: free }) : Number.isFinite(nextEnd) ? t("summaryNext", { t: clock(nextEnd) }) : t("summaryNone")}
      </p>

      <div aria-live="polite" className="mt-4 space-y-3 empty:hidden">
        {error && <Alert tone="wait" title={t("offline")} />}
        {failed && (
          <Alert tone="wait" title={errorText(t, failed)}>
            <button type="button" className="btn btn-line" onClick={() => setFailed(null)}>
              {t("ok")}
            </button>
          </Alert>
        )}
        {mineDone.map((m) => (
          <Alert key={m.id} tone="wait" title={t("doneTitle")} body={t("doneBody", { m: nameOf(t, m), t: clock(m.busyUntil!) })} testId="done-alert" />
        ))}
        {called.map((q) => (
          <Alert key={q.heldUntil} tone="free" title={t("calledTitle")} body={t("calledBody", { t: clock(q.heldUntil!) })} testId="called-alert" />
        ))}
        {moved && (
          <Alert tone="wait" title={t("movedTitle")} body={t("movedBody", { m: nameOf(t, moved) })}>
            <button type="button" className="btn btn-line" onClick={() => setMoved(null)}>
              {t("ok")}
            </button>
          </Alert>
        )}
        {involved && <PushRow push={push} t={t} />}
      </div>

      {(["washer", "dryer"] as const).map((kind) => {
        const machines = data.machines.filter((m) => m.kind === kind);
        if (machines.length === 0) return null;
        const line = data.queue[kind];
        const mine = line.some((q) => q.mine);
        const canJoin = !mine && machines.some((m) => m.status !== "broken") && !machines.some((m) => m.canStart);
        return (
          <section key={kind} className="mt-8" aria-labelledby={`h-${kind}`}>
            <h2 id={`h-${kind}`} className="text-lg">
              {t(kind === "washer" ? "washers" : "dryers")}
            </h2>
            <ul className="panel mt-3 divide-y-2 divide-enamel">
              {machines.map((m) => (
                <MachineRow
                  key={m.id}
                  m={m}
                  now={now}
                  t={t}
                  pending={pending}
                  overdueMinutes={data.overdueMinutes}
                  onStart={() => setIntent({ type: "start", machine: m })}
                  onAct={(type) => void act({ type, machineId: m.id })}
                />
              ))}
            </ul>
            {(line.length > 0 || canJoin) && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 px-1" data-testid={`queue-${kind}`}>
                {line.length === 0 ? (
                  <p className="text-soft">{t("queueEmpty")}</p>
                ) : (
                  <div>
                    <p className="text-sm text-soft">{t("queue")}</p>
                    <ol className="mt-1 flex flex-wrap gap-2">
                      {line.map((q, i) => (
                        <li key={i} className={`rounded-lg px-2.5 py-1 text-sm font-semibold ${q.mine ? "bg-ink text-white" : "bg-panel"}`}>
                          {i + 1}. {t("room", { r: q.room })}
                          {q.mine && `, ${t("you")}`}
                          {q.heldUntil && ` · ${t("queueNow")}`}
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
                {mine ? (
                  <button type="button" className="btn btn-line" disabled={pending} onClick={() => void act({ type: "leave", kind })}>
                    {t("leaveQueue")}
                  </button>
                ) : (
                  canJoin && (
                    <button type="button" className="btn btn-main" disabled={pending} onClick={() => setIntent({ type: "join", kind })}>
                      {t("joinQueue")}
                    </button>
                  )
                )}
              </div>
            )}
          </section>
        );
      })}

      {intent && (
        <IntentDialog
          intent={intent}
          t={t}
          isDemo={data.isDemo}
          pending={pending}
          onClose={() => setIntent(null)}
          onSubmit={async (room, minutes) => {
            saveRoom(room);
            const body =
              intent.type === "start"
                ? { type: "start", machineId: intent.machine.id, minutes, room }
                : { type: "join", kind: intent.kind, room };
            await act(body);
            setIntent(null);
          }}
        />
      )}
    </Shell>
  );
}

export const errorText = (t: T, code: string) => {
  const known = [
    "not_found", "not_yours", "not_free", "not_done", "not_overdue", "not_next", "reserved", "already_queued",
    "machine_available", "bad_duration", "bad_input", "too_many", "conflict", "forbidden", "offline",
  ];
  return t((known.includes(code) ? `e_${code}` : "e_server") as Key);
};

/** Server time that ticks every second, plus a reload the moment a deadline passes. */
function useServerNow(data: LaundryView | null, refresh: () => Promise<void>): number {
  const [local, setLocal] = useState(() => Date.now());
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setLocal(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (!data) return;
    setOffset(data.now - Date.now());
    const deadlines = [
      ...data.machines.flatMap((m) =>
        m.busyUntil === null ? [] : [m.busyUntil, ...(data.overdueMinutes === null ? [] : [m.busyUntil + data.overdueMinutes * MIN])],
      ),
      ...[...data.queue.washer, ...data.queue.dryer].flatMap((q) => (q.heldUntil ? [q.heldUntil] : [])),
    ].filter((d) => d > data.now);
    if (deadlines.length === 0) return;
    const id = setTimeout(() => void refresh(), Math.min(...deadlines) - data.now + 400);
    return () => clearTimeout(id);
  }, [data, refresh]);
  return local + offset;
}

function MachineRow({ m, now, t, pending, overdueMinutes, onStart, onAct }: {
  m: MachineView;
  now: number;
  t: T;
  pending: boolean;
  overdueMinutes: number | null;
  onStart: () => void;
  onAct: (type: "release" | "collect" | "move") => void;
}) {
  const left = m.busyUntil ? Math.max(0, Math.ceil((m.busyUntil - now) / MIN)) : 0;
  const total = m.busyUntil && m.startedAt ? m.busyUntil - m.startedAt : 1;
  const progress = m.busyUntil ? Math.min(1, Math.max(0, 1 - (m.busyUntil - now) / total)) : 0;
  const moveAt = m.status === "done" && !m.mine && !m.canMove && overdueMinutes !== null ? m.busyUntil! + overdueMinutes * MIN : 0;

  const status =
    m.status === "free"
      ? t(m.canStart ? "free" : "heldFor")
      : m.status === "busy"
        ? t("busyUntil", { t: clock(m.busyUntil!) })
        : m.status === "done"
          ? t("waiting", { m: Math.max(0, Math.floor((now - m.busyUntil!) / MIN)) })
          : t("broken");
  const tone = { free: "text-free", busy: "text-water", done: "text-wait", broken: "text-soft" }[m.status];

  return (
    <li className="flex items-center gap-4 p-4" data-testid={`machine-${m.label}`} data-status={m.status}>
      <Porthole status={m.status} left={left} progress={progress} unit={t("minLeft")} />
      <div className="min-w-0 flex-1">
        <h3 className="text-base">{nameOf(t, m)}</h3>
        <p className={`font-semibold ${tone}`}>{status}</p>
        {m.room && (
          <p className="text-sm text-soft">
            {t("room", { r: m.room })}
            {m.mine && `, ${t("you")}`}
          </p>
        )}
        {m.canMove && !m.mine && <p className="mt-1 text-sm">{t("mayMoveNow")}</p>}
        {moveAt > now && <p className="mt-1 text-sm text-soft">{t("mayMoveAt", { t: clock(moveAt) })}</p>}
        <div className="mt-2 flex flex-wrap gap-2 empty:hidden">
          {m.canStart && (
            <button type="button" className="btn btn-main" disabled={pending} onClick={onStart}>
              {t("take")}
            </button>
          )}
          {m.mine && m.status === "busy" && (
            <button type="button" className="btn btn-line" disabled={pending} onClick={() => onAct("release")}>
              {t("release")}
            </button>
          )}
          {m.mine && m.status === "done" && (
            <button type="button" className="btn btn-main" disabled={pending} onClick={() => onAct("collect")}>
              {t("collected")}
            </button>
          )}
          {m.canMove && !m.mine && (
            <button type="button" className="btn btn-line" disabled={pending} onClick={() => onAct("move")}>
              {t("move")}
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

function Alert({ tone, title, body, children, testId }: {
  tone: "free" | "wait";
  title: string;
  body?: string;
  children?: React.ReactNode;
  testId?: string;
}) {
  return (
    <div data-testid={testId} className={`rounded-2xl p-4 ${tone === "free" ? "bg-free-pale" : "bg-wait-pale"}`}>
      <p className={`font-semibold ${tone === "free" ? "text-free" : "text-wait"}`}>{title}</p>
      {body && <p className="mt-0.5">{body}</p>}
      {children && <div className="mt-3">{children}</div>}
    </div>
  );
}

function PushRow({ push, t }: { push: ReturnType<typeof usePush>; t: T }) {
  if (push.state === "unknown") return null;
  if (push.state === "on") return <p className="px-1 text-sm text-soft">{t("pushActive")}</p>;
  if (push.state !== "ask") return <p className="px-1 text-sm text-soft">{t(push.state === "denied" ? "pushDenied" : "pushNone")}</p>;
  return (
    <div className="panel flex flex-wrap items-center justify-between gap-3 p-4">
      <p className="min-w-48 flex-1 text-sm">{t("pushWhy")}</p>
      <button type="button" className="btn btn-main" onClick={() => void push.enable()}>
        {t("pushOn")}
      </button>
    </div>
  );
}

function IntentDialog({ intent, t, isDemo, pending, onClose, onSubmit }: {
  intent: Intent;
  t: T;
  isDemo: boolean;
  pending: boolean;
  onClose: () => void;
  onSubmit: (room: string, minutes: number) => Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [room, setRoom] = useState(getRoom);
  const [choice, setChoice] = useState<number | "own">(60);
  const [own, setOwn] = useState("");
  useEffect(() => ref.current?.showModal(), []);
  const presets = isDemo ? [1, 30, 60, 90] : [30, 60, 90];

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
      aria-labelledby="dialog-title"
      className="m-auto mb-0 w-full max-w-xl rounded-t-3xl bg-panel text-ink sm:mb-auto sm:rounded-3xl"
    >
      <form
        className="space-y-5 p-5 pb-8"
        onSubmit={(e) => {
          e.preventDefault();
          void onSubmit(room, choice === "own" ? Number(own) : choice);
        }}
      >
        <h2 id="dialog-title" className="text-xl">
          {intent.type === "start" ? t("startTitle", { m: nameOf(t, intent.machine) }) : t("joinTitle")}
        </h2>
        {intent.type === "start" && (
          <fieldset>
            <legend className="mb-2 font-semibold">{t("programme")}</legend>
            <div className="flex flex-wrap gap-2">
              {[...presets, "own" as const].map((p) => (
                <label
                  key={p}
                  className="btn btn-line cursor-pointer has-checked:border-water has-checked:bg-water-pale has-focus-visible:outline-3 has-focus-visible:outline-water"
                >
                  <input type="radio" name="minutes" className="sr-only" checked={choice === p} onChange={() => setChoice(p)} />
                  {p === "own" ? t("own") : t("minutes", { n: p })}
                </label>
              ))}
            </div>
            {choice === "own" && (
              <label className="mt-3 block">
                <span className="mb-1 block text-sm text-soft">{t("ownLabel")}</span>
                <input className="field" type="number" inputMode="numeric" min={1} max={240} step={1} required autoFocus value={own} onChange={(e) => setOwn(e.target.value)} />
              </label>
            )}
          </fieldset>
        )}
        <label className="block">
          <span className="mb-1 block font-semibold">{t("yourRoom")}</span>
          <input className="field" name="room" required maxLength={8} pattern="[\p{L}\d][\p{L}\d\-\/ ]*" autoComplete="off" value={room} onChange={(e) => setRoom(e.target.value)} />
          <span className="mt-1 block text-sm text-soft">{t("roomHint")}</span>
        </label>
        <div className="flex gap-3">
          <button type="submit" className="btn btn-main flex-1" disabled={pending}>
            {t(intent.type === "start" ? "startBtn" : "joinQueue")}
          </button>
          <button type="button" className="btn btn-line" onClick={() => ref.current?.close()}>
            {t("cancel")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
