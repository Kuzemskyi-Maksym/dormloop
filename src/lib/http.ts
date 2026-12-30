import { after, NextResponse } from "next/server";
import { getDb, type Db } from "./db";
import { sendNotices } from "./push";
import { AppError, sha256, type AppErrorCode, type LaundryNotice } from "./service";

const STATUS: Partial<Record<AppErrorCode, number>> = {
  bad_input: 400,
  bad_duration: 400,
  forbidden: 403,
  not_yours: 403,
  admin_only: 403,
  not_found: 404,
  too_many: 429,
};

/** Runs a handler and turns known errors into short codes the client can translate. */
export async function handle(fn: (db: Db) => Promise<unknown>): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  try {
    return NextResponse.json(await fn(await getDb()), { headers });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.code }, { status: STATUS[e.code] ?? 409, headers });
    console.error(e);
    return NextResponse.json({ error: "server" }, { status: 500, headers });
  }
}

/** Sends pushes after the response has gone out, so nobody waits for them. */
export function notifyLater(db: Db, notices: LaundryNotice[]) {
  if (notices.length > 0) after(() => sendNotices(db, notices));
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > 5000) throw new AppError("bad_input");
  try {
    const body: unknown = JSON.parse(text);
    if (typeof body === "object" && body !== null && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // falls through
  }
  throw new AppError("bad_input");
}

/** The browser sends its random id; only the hash is ever stored or compared. */
export function deviceOf(req: Request, required = true): string {
  const id = req.headers.get("x-device-id") ?? "";
  if (/^[\w-]{16,64}$/.test(id)) return sha256(id);
  if (required) throw new AppError("bad_input");
  return "";
}

// Best effort: counters live in one server instance. Enough against a stuck client or a bored
// neighbour, not against a real attack. A whole dorm can share one IP, so IP limits are generous.
const hits = new Map<string, { n: number; until: number }>();

export function limit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  if (hits.size > 5000) for (const [k, v] of hits) if (v.until < now) hits.delete(k);
  const hit = hits.get(key);
  if (!hit || hit.until < now) {
    hits.set(key, { n: 1, until: now + windowMs });
  } else if (++hit.n > max) {
    throw new AppError("too_many");
  }
}

export const ipOf = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
