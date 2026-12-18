/**
 * A RemoteStore backed by the real migration running in PGlite, executing the
 * same SQL PostgREST would (upsert on id, filtered/ordered select) as the
 * `authenticated` role with RLS in force.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { RemoteStore } from "@/lib/sync-engine";
import type { BaseRow, TableName } from "@/lib/types";

export async function createServer(userIds: string[]) {
  // Keep DATE values as plain strings, like PostgREST does.
  const pg = new PGlite({ parsers: { 1082: (v: string) => v } });
  await pg.exec(`
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create role anon nologin;
    create role authenticated nologin;
    grant usage on schema public, auth to anon, authenticated;
  `);
  for (const id of userIds) await pg.query("insert into auth.users (id) values ($1)", [id]);
  const dir = join(__dirname, "..", "supabase", "migrations");
  for (const file of readdirSync(dir).sort()) await pg.exec(readFileSync(join(dir, file), "utf8"));

  let online = true;
  // PGlite is single-connection; serialize role switches.
  let queue: Promise<unknown> = Promise.resolve();
  function asUser<T>(uid: string, fn: () => Promise<T>): Promise<T> {
    const run = queue.then(async () => {
      await pg.query("select set_config('request.jwt.claim.sub', $1, false)", [uid]);
      await pg.exec("set role authenticated");
      try {
        return await fn();
      } finally {
        await pg.exec("reset role");
      }
    });
    queue = run.catch(() => {});
    return run;
  }

  function remoteFor(uid: string): RemoteStore {
    return {
      async upsert(table: TableName, rows) {
        if (!online) return { message: "Failed to fetch" };
        try {
          await asUser(uid, async () => {
            await pg.exec("begin");
            try {
              for (const row of rows) {
                const cols = Object.keys(row);
                const sql = `insert into public.${table} (${cols.map((c) => `"${c}"`).join(",")})
                  values (${cols.map((_, i) => `$${i + 1}`).join(",")})
                  on conflict (id) do update set ${cols.map((c) => `"${c}" = excluded."${c}"`).join(",")}`;
                await pg.query(sql, cols.map((c) => row[c]));
              }
              await pg.exec("commit");
            } catch (e) {
              await pg.exec("rollback");
              throw e;
            }
          });
          return null;
        } catch (e) {
          const err = e as { message: string; code?: string };
          return { message: err.message, code: err.code };
        }
      },
      async fetchChanged(table: TableName, since, offset, limit) {
        if (!online) return { data: null, error: { message: "Failed to fetch" } };
        const res = await asUser(uid, () =>
          pg.query<Record<string, unknown>>(
            `select * from public.${table}
             where ($1::timestamptz is null or server_updated_at > $1::timestamptz)
             order by server_updated_at, id offset $2 limit $3`,
            [since, offset, limit],
          ),
        );
        // Serialize like PostgREST: timestamps as ISO strings.
        const data = res.rows.map((r) => {
          const out: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(r)) {
            if (v instanceof Date) out[k] = v.toISOString();
            else out[k] = v;
          }
          return out as unknown as BaseRow;
        });
        return { data, error: null };
      },
    };
  }

  return {
    pg,
    remoteFor,
    setOnline(v: boolean) {
      online = v;
    },
  };
}
