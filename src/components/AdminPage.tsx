"use client";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/client";
import { useLang, type T } from "@/lib/i18n";
import { downloadPoster } from "@/lib/poster";
import type { AdminView } from "@/lib/service";
import { errorText } from "./LaundryPage";
import { Problem, Shell } from "./Shell";

type Laundry = AdminView["laundries"][number];

export function AdminPage({ dormId }: { dormId: string }) {
  const { t } = useLang();
  const [secret, setSecret] = useState<string | null>(null);
  const [data, setData] = useState<AdminView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => setSecret(location.hash.slice(1)), []);

  const url = `/api/admin/${dormId}`;
  const send = useCallback(
    async (body?: Record<string, unknown>) => {
      if (secret === null) return false;
      setPending(true);
      try {
        setData(await api<AdminView>(url, body, secret));
        setError(null);
        return true;
      } catch (e) {
        setError(e instanceof ApiError ? e.message : "server");
        return false;
      } finally {
        setPending(false);
      }
    },
    [url, secret],
  );
  useEffect(() => void send(), [send]);

  if (!data) {
    if (error === "forbidden" || error === "not_found") return <Problem title={t("forbiddenTitle")} body={t("forbiddenBody")} />;
    return (
      <Shell>
        <p className="py-10 text-soft" role="status">{error ? errorText(t, error) : t("loading")}</p>
      </Shell>
    );
  }

  return (
    <Shell>
      {data.isDemo && <p className="mb-4 rounded-2xl bg-ink px-4 py-3 text-sm text-white">{t("demoBanner")}</p>}
      <p className="text-soft">{t("adminTitle")}</p>
      <h1 className="text-2xl">{data.name}</h1>

      {!data.isDemo && (
        <div className="mt-4 rounded-2xl bg-wait-pale p-4">
          <p>{t("saveLink")}</p>
          <button
            type="button"
            className="btn btn-line mt-3"
            onClick={() => void navigator.clipboard.writeText(location.href).then(() => setCopied(true), () => setCopied(false))}
          >
            {t(copied ? "copied" : "copy")}
          </button>
        </div>
      )}
      <p role="alert" className="mt-3 font-semibold text-wait empty:hidden">{error && errorText(t, error)}</p>

      {data.laundries.map((l) => (
        <LaundryCard key={l.id} l={l} dorm={data} t={t} pending={pending} send={send} />
      ))}

      <details className="panel mt-8 p-5">
        <summary className="min-h-11 content-center font-semibold">{t("addLaundry")}</summary>
        <form
          className="mt-3 space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const f = new FormData(form);
            const ok = await send({
              op: "add_laundry",
              laundryName: f.get("laundryName"),
              washers: Number(f.get("washers")),
              dryers: Number(f.get("dryers")),
            });
            if (ok) form.reset();
          }}
        >
          <label className="block">
            <span className="mb-1 block font-semibold">{t("laundryName")}</span>
            <input className="field" name="laundryName" required maxLength={60} placeholder={t("laundryPh")} />
          </label>
          <div className="flex gap-3">
            {(["washers", "dryers"] as const).map((k) => (
              <label key={k} className="flex-1">
                <span className="mb-1 block font-semibold">{t(k === "washers" ? "nWashers" : "nDryers")}</span>
                <input className="field" name={k} type="number" inputMode="numeric" required min={0} max={20} defaultValue={k === "washers" ? 3 : 0} />
              </label>
            ))}
          </div>
          <button className="btn btn-main" disabled={pending}>{t("add")}</button>
        </form>
      </details>
    </Shell>
  );
}

function LaundryCard({ l, dorm, t, pending, send }: {
  l: Laundry;
  dorm: AdminView;
  t: T;
  pending: boolean;
  send: (body: Record<string, unknown>) => Promise<boolean>;
}) {
  const [removing, setRemoving] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const op = (body: Record<string, unknown>) => void send({ laundryId: l.id, ...body });
  const rules = [...new Set([5, 10, 15, 30, 60, ...(l.overdueMinutes ? [l.overdueMinutes] : [])])].sort((a, b) => a - b);

  return (
    <section className="panel mt-6 p-5" aria-labelledby={`l-${l.id}`}>
      <h2 id={`l-${l.id}`} className="text-lg">{l.name}</h2>
      <div className="mt-3 flex flex-wrap gap-3">
        <button
          type="button"
          className="btn btn-main"
          disabled={drawing}
          onClick={() => {
            setDrawing(true);
            void downloadPoster({ dormName: dorm.name, laundryName: l.name, url: `${location.origin}/l/${l.code}` }).finally(() => setDrawing(false));
          }}
        >
          {t("poster")}
        </button>
        <a className="btn btn-line" href={`/l/${l.code}`} target="_blank" rel="noopener">{t("openPage")}</a>
      </div>

      <h3 className="mt-7 text-base">{t("machines")}</h3>
      <ul className="mt-1 divide-y-2 divide-enamel">
        {l.machines.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3" data-testid={`admin-machine-${m.label}`} data-status={m.status}>
            <p>
              <span className="font-semibold">{t(m.kind, { n: m.label })}</span>
              {m.status === "broken" && <span className="text-wait"> · {t("broken")}</span>}
              {m.room && <span className="text-soft"> · {t("room", { r: m.room })}</span>}
            </p>
            <div className="flex flex-wrap gap-2 text-sm">
              {(m.status === "busy" || m.status === "done") && (
                <button type="button" className="btn btn-line" disabled={pending} onClick={() => op({ op: "release", machineId: m.id })}>{t("freeUp")}</button>
              )}
              <button type="button" className="btn btn-line" disabled={pending} onClick={() => op({ op: "set_broken", machineId: m.id, broken: m.status !== "broken" })}>
                {t(m.status === "broken" ? "markFixed" : "markBroken")}
              </button>
              <button
                type="button"
                className={`btn btn-line ${removing === m.id ? "text-wait" : ""}`}
                disabled={pending}
                onBlur={() => setRemoving(null)}
                onClick={() => {
                  if (removing !== m.id) return setRemoving(m.id);
                  setRemoving(null);
                  op({ op: "remove_machine", machineId: m.id });
                }}
              >
                {t(removing === m.id ? "removeSure" : "remove")}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="btn btn-line" disabled={pending} onClick={() => op({ op: "add_machine", kind: "washer" })}>{t("addWasher")}</button>
        <button type="button" className="btn btn-line" disabled={pending} onClick={() => op({ op: "add_machine", kind: "dryer" })}>{t("addDryer")}</button>
      </div>

      <label className="mt-7 block">
        <span className="mb-1 block font-semibold">{t("rule")}</span>
        <select
          className="field"
          disabled={pending}
          value={l.overdueMinutes ?? "never"}
          onChange={(e) => op({ op: "set_overdue", minutes: e.target.value === "never" ? null : Number(e.target.value) })}
        >
          {rules.map((n) => <option key={n} value={n}>{t("ruleAfter", { n })}</option>)}
          <option value="never">{t("ruleNever")}</option>
        </select>
      </label>

      <Stats stats={l.stats} isDemo={dorm.isDemo} t={t} />
    </section>
  );
}

// One hue, light to dark; zero keeps the surface colour so that empty hours recede.
const STEPS = ["#e6edf1", "#bccffb", "#7f9ff3", "#3f69e4", "#0f36ab"];

function Stats({ stats, isDemo, t }: { stats: Laundry["stats"]; isDemo: boolean; t: T }) {
  const { lang } = useLang();
  const [pick, setPick] = useState<{ dow: number; hour: number } | null>(null);
  if (stats.starts === 0) {
    return (
      <>
        <h3 className="mt-7 text-base">{t("stats")}</h3>
        <p className="mt-1 text-soft">{t("statEmpty")}</p>
      </>
    );
  }
  const at = (dow: number, hour: number) => stats.heat.find((h) => h.dow === dow && h.hour === hour)?.n ?? 0;
  // A floor of 4 keeps a single load from looking like a rush.
  const max = Math.max(4, ...stats.heat.map((h) => h.n));
  const color = (n: number) => STEPS[n === 0 ? 0 : Math.max(1, Math.ceil((n / max) * (STEPS.length - 1)))];
  // 1 January 2024 was a Monday.
  const day = (dow: number, weekday: "short" | "long") =>
    new Date(Date.UTC(2024, 0, dow)).toLocaleDateString(lang === "uk" ? "uk-UA" : "en-GB", { weekday, timeZone: "UTC" });
  const days = [1, 2, 3, 4, 5, 6, 7];
  const hours = Array.from({ length: 24 }, (_, h) => h);
  const perHour = hours.map((h) => days.reduce((sum, d) => sum + at(d, h), 0));
  const peak = perHour.indexOf(Math.max(...perHour));

  return (
    <div data-testid="stats">
      <h3 className="mt-7 text-base">{t("stats")}</h3>
      {isDemo && <p className="text-sm text-soft">{t("statDemo")}</p>}
      <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-3">
        {([[stats.starts, "statStarts"], [stats.idle === null ? "–" : Math.round(stats.idle), "statIdle"], [stats.moved, "statMoved"]] as const).map(
          ([value, label]) => (
            <div key={label} className="flex max-w-40 flex-col-reverse justify-end">
              <dt className="text-sm text-soft">{t(label)}</dt>
              <dd className="text-2xl font-semibold">{value}</dd>
            </div>
          ),
        )}
      </dl>
      <p className="mt-5 font-semibold">{t("statPeak", { h: peak, h2: peak + 1 })}</p>
      <p className="mt-1 text-sm text-soft">
        {pick ? `${day(pick.dow, "long")}, ${pick.hour}:00–${pick.hour + 1}:00: ${at(pick.dow, pick.hour)} ${t("statStarts")}` : t("heatLabel")}
      </p>
      <div className="mt-2 grid grid-cols-[2rem_repeat(24,minmax(0,1fr))] gap-0.5" aria-hidden="true" onPointerLeave={() => setPick(null)}>
        {days.map((dow) => [
          <span key={dow} className="self-center text-xs text-soft">{day(dow, "short")}</span>,
          ...hours.map((hour) => (
            <span
              key={`${dow}-${hour}`}
              className={`h-6 rounded-xs ${pick?.dow === dow && pick.hour === hour ? "outline-2 outline-ink" : ""}`}
              style={{ background: color(at(dow, hour)) }}
              onPointerEnter={() => setPick({ dow, hour })}
              onPointerDown={() => setPick({ dow, hour })}
            />
          )),
        ])}
        <span />
        {hours.map((h) => (
          <span key={h} className="text-xs whitespace-nowrap text-soft">{h % 6 === 0 ? h : ""}</span>
        ))}
      </div>
      <div className="sr-only">
      <table>
        <caption>{t("heatLabel")}</caption>
        <tbody>
          {stats.heat.map((h) => (
            <tr key={`${h.dow}-${h.hour}`}>
              <th scope="row">{day(h.dow, "long")}, {h.hour}:00</th>
              <td>{h.n}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}
