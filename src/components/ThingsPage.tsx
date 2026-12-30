"use client";
import { useEffect, useState } from "react";
import { api, ApiError, getRoom, saveRoom, useLive } from "@/lib/client";
import { useLang } from "@/lib/i18n";
import type { ItemsView } from "@/lib/service";
import { errorText } from "./LaundryPage";
import { Problem, Shell } from "./Shell";
import { Tabs } from "./Tabs";

export function ThingsPage({ code }: { code: string }) {
  const { t } = useLang();
  const url = `/api/l/${code}/items`;
  const { data, error, accept } = useLive<ItemsView>(url, (d) => d.dormId);
  const [type, setType] = useState<"offer" | "request">("offer");
  const [title, setTitle] = useState("");
  const [room, setRoom] = useState("");
  const [failed, setFailed] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => setRoom(getRoom()), []);

  const send = async (body: Record<string, unknown>) => {
    setPending(true);
    setFailed(null);
    try {
      accept(await api<ItemsView>(url, body));
      return true;
    } catch (e) {
      setFailed(e instanceof ApiError ? e.message : "server");
      return false;
    } finally {
      setPending(false);
    }
  };

  if (!data && error === "not_found") return <Problem title={t("notFoundTitle")} body={t("notFoundBody")} />;

  return (
    <Shell>
      {data?.isDemo && <p className="mb-4 rounded-2xl bg-ink px-4 py-3 text-sm text-white">{t("demoBanner")}</p>}
      <Tabs code={code} active="things" />
      <h1 className="mt-6 text-2xl">{t("thingsTitle")}</h1>
      <p className="mt-2 text-soft">{t("thingsIntro")}</p>

      <form
        className="panel mt-6 grid gap-4 p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          saveRoom(room);
          if (await send({ op: "add", type, title, room })) setTitle("");
        }}
      >
        <div className="flex gap-2">
          {(["offer", "request"] as const).map((k) => (
            <label key={k} className="btn btn-line flex-1 has-checked:border-water has-checked:bg-water-pale has-focus-visible:outline-3 has-focus-visible:outline-water">
              <input type="radio" name="type" className="sr-only" checked={type === k} onChange={() => setType(k)} />
              {t(k)}
            </label>
          ))}
        </div>
        <div className="flex gap-3">
          <label className="min-w-0 flex-1">
            <span className="mb-1 block text-sm font-semibold">{t("whatThing")}</span>
            <input className="field" name="title" required maxLength={80} placeholder={t("whatPh")} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="w-28">
            <span className="mb-1 block text-sm font-semibold whitespace-nowrap">{t("yourRoom")}</span>
            <input className="field" name="room" required maxLength={8} autoComplete="off" value={room} onChange={(e) => setRoom(e.target.value)} />
          </label>
        </div>
        <button className="btn btn-main w-full" disabled={pending}>
          {t("publish")}
        </button>
        <p role="alert" className="font-semibold text-wait empty:hidden">
          {failed && errorText(t, failed)}
        </p>
      </form>

      {error && <p className="mt-4 text-wait" role="status">{t("offline")}</p>}
      {!data ? (
        <p className="py-10 text-soft" role="status">{t("loading")}</p>
      ) : (
        (["offer", "request"] as const).map((k) => {
          const items = data.items.filter((i) => i.type === k);
          return (
            <section key={k} className="mt-8" data-testid={`items-${k}`}>
              <h2 className="text-lg">{t(k === "offer" ? "offers" : "requests")}</h2>
              {items.length === 0 ? (
                <p className="mt-2 text-soft">{t(k === "offer" ? "noOffers" : "noRequests")}</p>
              ) : (
                <ul className="panel mt-3 divide-y-2 divide-enamel">
                  {items.map((i) => (
                    <li key={i.id} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <p className="font-semibold break-words">{i.title}</p>
                        <p className="text-sm text-soft">
                          {t("room", { r: i.room })}
                          {i.mine && `, ${t("you")}`}
                        </p>
                      </div>
                      {i.mine && (
                        <button type="button" className="btn btn-line" disabled={pending} onClick={() => void send({ op: "close", id: i.id })}>
                          {t("close")}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })
      )}
    </Shell>
  );
}
