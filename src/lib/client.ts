"use client";
import { useCallback, useEffect, useRef, useState } from "react";

// ---------------------------------------------------------------- the anonymous profile

const memory = new Map<string, string>();

/** localStorage can throw (blocked cookies, private mode), so memory is the fallback. */
export const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key) ?? memory.get(key) ?? null;
    } catch {
      return memory.get(key) ?? null;
    }
  },
  set(key: string, value: string) {
    memory.set(key, value);
    try {
      localStorage.setItem(key, value);
    } catch {
      // Kept in memory until the page is closed.
    }
  },
};

/** In the demo, `?phone=2` acts as another person, so two tabs of one browser are enough. */
export function isSecondPhone(): boolean {
  return location.pathname.startsWith("/l/demo") && new URLSearchParams(location.search).get("phone") === "2";
}
const slot = () => (isSecondPhone() ? ".2" : "");

function deviceId(): string {
  const key = `dormloop.device${slot()}`;
  let id = store.get(key);
  if (!id) {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    store.set(key, id);
  }
  return id;
}

export const getRoom = () => store.get(`dormloop.room${slot()}`) ?? "";
export const saveRoom = (room: string) => store.set(`dormloop.room${slot()}`, room.trim());

// ---------------------------------------------------------------- requests

export class ApiError extends Error {}

export async function api<T>(url: string, body?: unknown, adminSecret?: string): Promise<T> {
  const headers: Record<string, string> = { "x-device-id": deviceId() };
  if (adminSecret !== undefined) headers["x-admin-secret"] = adminSecret;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(url, {
      method: body === undefined ? "GET" : "POST",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ApiError("offline");
  }
  const data = (await res.json().catch(() => ({ error: "server" }))) as { error?: string };
  if (!res.ok) throw new ApiError(data.error ?? "server");
  return data as T;
}

// ---------------------------------------------------------------- live data

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const hasRealtime = Boolean(supabaseUrl && supabaseKey);

let client: Promise<import("@supabase/supabase-js").SupabaseClient> | undefined;
const supabase = () =>
  (client ??= import("@supabase/supabase-js").then(({ createClient }) =>
    createClient(supabaseUrl!, supabaseKey!, { auth: { persistSession: false, autoRefreshToken: false } }),
  ));

/**
 * Loads `url` and keeps it fresh. A change counter in Supabase Realtime says when to reload;
 * polling covers lost connections, and is the only source when Supabase is not configured.
 */
export function useLive<T>(url: string, topicOf: (data: T) => string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const seq = useRef(0);

  /** Newer answers win: a slow old response must not overwrite a fresh one. */
  const accept = useCallback((next: T) => {
    seq.current++;
    setData(next);
    setError(null);
  }, []);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const next = await api<T>(url);
      if (mine === seq.current) accept(next);
    } catch (e) {
      if (mine === seq.current) setError(e instanceof ApiError ? e.message : "server");
    }
  }, [url, accept]);

  // Realtime can need several seconds to start, so until it confirms (and after it drops) polling is quick.
  // The next poll is planned only after an answer, so a slow network never discards every response.
  const topic = data ? topicOf(data) : null;
  const pause = topic && !listening ? 2_000 : 20_000;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let gone = false;
    const plan = () => {
      timer = setTimeout(async () => {
        if (document.visibilityState === "visible") await refresh();
        if (!gone) plan();
      }, pause);
    };
    plan();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [refresh, pause]);

  useEffect(() => {
    void refresh();
    const wake = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [refresh]);

  useEffect(() => {
    if (!topic || !hasRealtime) return;
    let stop = () => {};
    let gone = false;
    void supabase().then((c) => {
      if (gone) return;
      const channel = c
        .channel(`pulse:${topic}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "pulse", filter: `topic=eq.${topic}` }, () => void refresh())
        // Sent when the server starts listening, also after a reconnect. Changes made before that moment were missed.
        .on("system", {}, (message: { status?: string }) => {
          setListening(message.status === "ok");
          if (message.status === "ok") void refresh();
        })
        .subscribe((status) => {
          if (status !== "SUBSCRIBED") setListening(false);
        });
      stop = () => void c.removeChannel(channel);
    });
    return () => {
      gone = true;
      setListening(false);
      stop();
    };
  }, [topic, refresh]);

  return { data, error, refresh, accept };
}

// ---------------------------------------------------------------- push

export type PushState = "unknown" | "none" | "ask" | "denied" | "on";

const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

export function usePush(lang: string) {
  const [state, setState] = useState<PushState>("unknown");

  const subscribe = useCallback(async () => {
    await navigator.serviceWorker.register("/sw.js");
    const reg = await navigator.serviceWorker.ready;
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKey! }));
    await api("/api/push", { subscription: sub.toJSON(), lang });
    setState("on");
  }, [lang]);

  useEffect(() => {
    // A browser has one push subscription, so in the demo it stays with the first "phone".
    if (isSecondPhone()) return;
    if (!vapidKey || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setState("none");
    } else if (Notification.permission === "denied") setState("denied");
    else if (Notification.permission === "granted") subscribe().catch(() => setState("ask"));
    else setState("ask");
  }, [subscribe]);

  const enable = useCallback(async () => {
    const permission = await Notification.requestPermission();
    if (permission === "granted") await subscribe().catch(() => setState("none"));
    else if (permission === "denied") setState("denied");
  }, [subscribe]);

  return { state, enable };
}
