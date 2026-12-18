import type { LocalDb } from "./local-db";
import { TABLES, type BaseRow, type OutboxEntry, type TableName } from "./types";

/**
 * The server side of sync, kept behind a tiny interface so the engine can be
 * tested against a real Postgres without a network.
 */
export interface RemoteStore {
  upsert(table: TableName, rows: Record<string, unknown>[]): Promise<RemoteError | null>;
  /** Rows whose server_updated_at is strictly after `since` (all rows if null), oldest first. */
  fetchChanged(
    table: TableName,
    since: string | null,
    offset: number,
    limit: number,
  ): Promise<{ data: BaseRow[] | null; error: RemoteError | null }>;
}

export interface RemoteError {
  message: string;
  /** Postgres SQLSTATE or PostgREST code when the server answered. */
  code?: string;
}

export class SyncNetworkError extends Error {}

const PUSH_CHUNK = 200;
const PULL_PAGE = 1000;
/** Re-read a little behind the cursor so rows committed out of order are never missed. Merging is idempotent. */
const PULL_OVERLAP_MS = 2 * 60 * 1000;

const time = (iso: string | null | undefined) => (iso ? Date.parse(iso) : 0);

/**
 * Errors the server will keep returning for this row no matter how often we
 * retry (bad value, broken reference, not allowed). Everything else is treated
 * as transient (offline, timeout, expired token) and retried later.
 */
export function isPermanentError(err: RemoteError): boolean {
  const code = err.code ?? "";
  // 42501 is only a bad row when it's a Row Level Security rejection; "permission
  // denied for table" means no signed-in session, which is fixed by signing in.
  if (code === "42501") return /row-level security/i.test(err.message);
  return /^(22|23)/.test(code) || code === "PGRST204";
}

export interface RejectedRow {
  table: TableName;
  id: string;
  message: string;
  at: string;
}

function toPayload(row: BaseRow): Record<string, unknown> {
  // server_updated_at belongs to the server.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { server_updated_at, ...rest } = row;
  return rest;
}

async function clearIfUnchanged(db: LocalDb, sent: OutboxEntry[]) {
  await db.transaction("rw", db.outbox, async () => {
    for (const entry of sent) {
      const current = await db.outbox.get(entry.key);
      // If the row was edited again while we were pushing, keep the entry so
      // the newer version is pushed next time.
      if (current && current.rev === entry.rev) await db.outbox.delete(entry.key);
    }
  });
}

/** Uploads every pending local change. Returns the number of rows accepted. */
export async function push(db: LocalDb, remote: RemoteStore): Promise<number> {
  const entries = await db.outbox.toArray();
  if (entries.length === 0) return 0;
  let accepted = 0;

  for (const table of TABLES) {
    const pending = entries.filter((e) => e.table === table);
    for (let i = 0; i < pending.length; i += PUSH_CHUNK) {
      const chunk = pending.slice(i, i + PUSH_CHUNK);
      const rows = (await db.rows(table).bulkGet(chunk.map((e) => e.id))) as (BaseRow | undefined)[];
      const present = chunk.filter((_, idx) => rows[idx]);
      const missing = chunk.filter((_, idx) => !rows[idx]);
      if (missing.length) await clearIfUnchanged(db, missing);
      const payload = rows.filter((r): r is BaseRow => !!r).map(toPayload);
      if (!payload.length) continue;

      const error = await remote.upsert(table, payload);
      if (!error) {
        await clearIfUnchanged(db, present);
        accepted += present.length;
        continue;
      }
      if (!isPermanentError(error)) throw new SyncNetworkError(error.message);

      // One bad row fails the whole batch: retry row by row so the good ones
      // still go through and only the bad one is set aside.
      const rejected = (await db.getMeta<RejectedRow[]>("rejected")) ?? [];
      for (let k = 0; k < present.length; k++) {
        const rowError = await remote.upsert(table, [payload[k]]);
        if (!rowError) {
          accepted++;
        } else if (isPermanentError(rowError)) {
          rejected.push({ table, id: present[k].id, message: rowError.message, at: new Date().toISOString() });
        } else {
          await db.setMeta("rejected", rejected.slice(-50));
          throw new SyncNetworkError(rowError.message);
        }
        await clearIfUnchanged(db, [present[k]]);
      }
      await db.setMeta("rejected", rejected.slice(-50));
    }
  }
  return accepted;
}

/** Downloads changes made on other devices and merges them (last write wins). */
export async function pull(db: LocalDb, remote: RemoteStore): Promise<number> {
  let merged = 0;
  for (const table of TABLES) {
    const cursorKey = `cursor:${table}`;
    const cursor = await db.getMeta<string>(cursorKey);
    const since = cursor ? new Date(time(cursor) - PULL_OVERLAP_MS).toISOString() : null;
    let maxSeen = cursor ?? null;

    for (let offset = 0; ; offset += PULL_PAGE) {
      const { data, error } = await remote.fetchChanged(table, since, offset, PULL_PAGE);
      if (error) throw new SyncNetworkError(error.message);
      if (!data || data.length === 0) break;

      await db.transaction("rw", db.rows(table), db.outbox, async () => {
        for (const raw of data) {
          const incoming = normalize(table, raw);
          const local = (await db.rows(table).get(incoming.id)) as BaseRow | undefined;
          const key = `${table}:${incoming.id}`;
          const remoteTime = time(incoming.updated_at);
          const localTime = local ? time(local.updated_at) : -1;
          if (remoteTime > localTime) {
            await db.rows(table).put(incoming);
            // A newer version from another device beats our unsent edit.
            await db.outbox.delete(key);
            merged++;
          } else if (remoteTime === localTime) {
            // Our own write echoed back: take the server stamp, keep local fields.
            await db.rows(table).put({ ...local, server_updated_at: incoming.server_updated_at } as BaseRow);
          }
          // remoteTime < localTime: our local edit is newer and still queued.
          if (incoming.server_updated_at && time(incoming.server_updated_at) > time(maxSeen)) {
            maxSeen = incoming.server_updated_at;
          }
        }
      });
      if (data.length < PULL_PAGE) break;
    }
    if (maxSeen && maxSeen !== cursor) await db.setMeta(cursorKey, maxSeen);
  }
  return merged;
}

/** Coerces values PostgREST may send as strings (e.g. numeric) into JS types. */
function normalize(table: TableName, row: BaseRow): BaseRow {
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const r = row as BaseRow & Record<string, unknown>;
  switch (table) {
    case "sets":
      return { ...r, weight: num(r.weight), reps: num(r.reps), rir: num(r.rir), position: Number(r.position) } as BaseRow;
    case "workout_exercises":
    case "routines":
    case "routine_exercises": {
      const out: Record<string, unknown> = { ...r, position: Number(r.position) };
      if (table === "routines") out.weekdays = ((r.weekdays as unknown[]) ?? []).map(Number);
      if (table === "routine_exercises") out.target_sets = Number(r.target_sets);
      if (table === "workout_exercises") out.weight_unit = r.weight_unit === "lb" ? "lb" : "kg";
      return out as unknown as BaseRow;
    }
    case "workouts":
      return { ...r, routine_id: r.routine_id ?? null } as BaseRow;
    default:
      return row;
  }
}

export async function syncOnce(db: LocalDb, remote: RemoteStore) {
  const pushed = await push(db, remote);
  const pulled = await pull(db, remote);
  return { pushed, pulled };
}
