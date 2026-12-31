// A tiny database port with two adapters:
//  - Supabase, used in production;
//  - PGlite (Postgres compiled to WebAssembly) running the very same SQL migrations,
//    used by the tests and on a computer without Supabase keys. Its data lives in memory.
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { createClient } from "@supabase/supabase-js";

export type Row = Record<string, unknown>;
export type Filter = [column: string, op: "eq" | "lte" | "is", value: string | number | boolean | null];

export interface Db {
  select<T = Row>(table: string, where: Filter[], opts?: { order?: string; desc?: boolean; limit?: number }): Promise<T[]>;
  insert<T = Row>(table: string, rows: Row | Row[]): Promise<T[]>;
  upsert(table: string, row: Row, conflict: string): Promise<void>;
  update<T = Row>(table: string, where: Filter[], patch: Row): Promise<T[]>;
  remove(table: string, where: Filter[]): Promise<void>;
  rpc<T = unknown>(fn: string, args: Row): Promise<T>;
}

function supabaseDb(url: string, key: string): Db {
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const unwrap = <T>(r: { data: unknown; error: { message: string } | null }): T => {
    if (r.error) throw new Error(`Database: ${r.error.message}`);
    return r.data as T;
  };
  return {
    async select(table, where, opts = {}) {
      let q = client.from(table).select("*");
      for (const [c, op, v] of where) q = q.filter(c, op, v);
      if (opts.order) q = q.order(opts.order, { ascending: !opts.desc });
      if (opts.limit) q = q.limit(opts.limit);
      return unwrap(await q);
    },
    insert: async (table, rows) => unwrap(await client.from(table).insert(rows).select()),
    upsert: async (table, row, onConflict) => void unwrap(await client.from(table).upsert(row, { onConflict })),
    async update(table, where, patch) {
      let q = client.from(table).update(patch);
      for (const [c, op, v] of where) q = q.filter(c, op, v);
      return unwrap(await q.select());
    },
    async remove(table, where) {
      let q = client.from(table).delete();
      for (const [c, op, v] of where) q = q.filter(c, op, v);
      unwrap(await q);
    },
    rpc: async (fn, args) => unwrap(await client.rpc(fn, args)),
  };
}

/** Table and column names only ever come from our own code; this guards against mistakes. */
function ident(name: string): string {
  if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new Error(`Bad identifier: ${name}`);
  return `"${name}"`;
}

function whereSql(where: Filter[], params: unknown[]): string {
  if (where.length === 0) throw new Error("Refusing to run without a filter");
  const ops = { eq: "=", lte: "<=" } as const;
  return where
    .map(([c, op, v]) => (op === "is" ? `${ident(c)} is ${v === null ? "null" : v ? "true" : "false"}` : `${ident(c)} ${ops[op]} $${params.push(v)}`))
    .join(" and ");
}

export function pgliteDb(pg: PGlite): Db {
  const insertSql = (table: string, rows: Row[], params: unknown[]) => {
    const cols = Object.keys(rows[0]!);
    const values = rows.map((r) => `(${cols.map((c) => `$${params.push(r[c])}`).join(", ")})`);
    return `insert into ${ident(table)} (${cols.map(ident).join(", ")}) values ${values.join(", ")}`;
  };
  return {
    async select<T>(table: string, where: Filter[], opts: { order?: string; desc?: boolean; limit?: number } = {}) {
      const params: unknown[] = [];
      let sql = `select * from ${ident(table)} where ${whereSql(where, params)}`;
      if (opts.order) sql += ` order by ${ident(opts.order)} ${opts.desc ? "desc" : "asc"}`;
      if (opts.limit) sql += ` limit ${Math.trunc(opts.limit)}`;
      return (await pg.query<T>(sql, params)).rows;
    },
    async insert<T>(table: string, rows: Row | Row[]) {
      const params: unknown[] = [];
      const sql = insertSql(table, Array.isArray(rows) ? rows : [rows], params);
      return (await pg.query<T>(`${sql} returning *`, params)).rows;
    },
    async upsert(table, row, conflict) {
      const params: unknown[] = [];
      const set = Object.keys(row).map((c) => `${ident(c)} = excluded.${ident(c)}`).join(", ");
      await pg.query(`${insertSql(table, [row], params)} on conflict (${ident(conflict)}) do update set ${set}`, params);
    },
    async update<T>(table: string, where: Filter[], patch: Row) {
      const params: unknown[] = [];
      const set = Object.entries(patch).map(([c, v]) => `${ident(c)} = $${params.push(v)}`).join(", ");
      const sql = `update ${ident(table)} set ${set} where ${whereSql(where, params)} returning *`;
      return (await pg.query<T>(sql, params)).rows;
    },
    async remove(table, where) {
      const params: unknown[] = [];
      await pg.query(`delete from ${ident(table)} where ${whereSql(where, params)}`, params);
    },
    async rpc<T>(fn: string, args: Row) {
      const params: unknown[] = [];
      const list = Object.entries(args).map(([k, v]) => `${ident(k)} => $${params.push(v)}`).join(", ");
      const r = await pg.query<{ value: T }>(`select ${ident(fn)}(${list}) as value`, params);
      return r.rows[0]!.value;
    },
  };
}

/** A fresh in-memory Postgres with the roles Supabase provides and all migrations applied. */
export async function openPglite(): Promise<PGlite> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite();
  await pg.exec("create role anon; create role authenticated; create role service_role;");
  const dir = path.join(process.cwd(), "supabase", "migrations");
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    await pg.exec(await readFile(path.join(dir, file), "utf8"));
  }
  return pg;
}

// Route handlers are bundled separately, so the connection is shared through globalThis.
const shared = globalThis as typeof globalThis & { dormloopDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  return (shared.dormloopDb ??= connect().catch((e) => {
    shared.dormloopDb = undefined;
    throw e;
  }));
}

async function connect(): Promise<Db> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (url && key) return supabaseDb(url, key);
  if (process.env.VERCEL) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel.");
  return pgliteDb(await openPglite());
}
