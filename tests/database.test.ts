/**
 * Runs the real Supabase migration against an embedded Postgres (PGlite) with a
 * minimal stand-in for Supabase's `auth` schema and API roles, then checks
 * Row Level Security, ownership integrity and the sync trigger.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

let db: PGlite;

async function asUser(uid: string | null, sql: string, params: unknown[] = []) {
  await db.exec("reset role;");
  if (uid) {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid]);
    await db.exec("set role authenticated;");
  } else {
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
    await db.exec("set role anon;");
  }
  try {
    return await db.query<Record<string, unknown>>(sql, params);
  } finally {
    await db.exec("reset role;");
  }
}

beforeAll(async () => {
  db = new PGlite();
  // Minimal Supabase environment.
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create role anon nologin;
    create role authenticated nologin;
    grant usage on schema public, auth to anon, authenticated;
    insert into auth.users (id) values ('${A}'), ('${B}');
  `);
  const dir = join(__dirname, "..", "supabase", "migrations");
  for (const file of readdirSync(dir).sort()) {
    await db.exec(readFileSync(join(dir, file), "utf8"));
  }
}, 60_000);

describe("database security", () => {
  it("lets a user create and read their own rows", async () => {
    await asUser(A, `insert into public.exercises (id, user_id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', $1, 'Bench Press')`, [A]);
    const res = await asUser(A, "select name from public.exercises");
    expect(res.rows.map((r) => r.name)).toEqual(["Bench Press"]);
  });

  it("defaults user_id to the signed-in user", async () => {
    await asUser(A, `insert into public.exercises (id, name) values ('aaaaaaaa-0000-4000-8000-000000000002', 'Squat')`);
    const res = await asUser(A, `select user_id from public.exercises where id = 'aaaaaaaa-0000-4000-8000-000000000002'`);
    expect(res.rows[0].user_id).toBe(A);
  });

  it("hides other users' rows", async () => {
    const res = await asUser(B, "select * from public.exercises");
    expect(res.rows).toHaveLength(0);
  });

  it("refuses inserting rows owned by someone else", async () => {
    await expect(
      asUser(B, `insert into public.exercises (user_id, name) values ($1, 'Sneaky')`, [A]),
    ).rejects.toThrow(/row-level security/);
  });

  it("prevents updating or deleting other users' rows", async () => {
    const upd = await asUser(B, `update public.exercises set name = 'Hacked' returning id`);
    expect(upd.rows).toHaveLength(0);
    const del = await asUser(B, `delete from public.exercises returning id`);
    expect(del.rows).toHaveLength(0);
    const res = await asUser(A, "select count(*)::int as n from public.exercises");
    expect(res.rows[0].n).toBe(2);
  });

  it("gives the anonymous role no access at all", async () => {
    await expect(asUser(null, "select * from public.exercises")).rejects.toThrow(/permission denied/);
    await expect(asUser(null, "select * from public.sets")).rejects.toThrow(/permission denied/);
  });

  it("blocks linking a workout to another user's exercise", async () => {
    await asUser(B, `insert into public.workouts (id, user_id, date) values ('bbbbbbbb-0000-4000-8000-000000000001', $1, '2026-12-17')`, [B]);
    await expect(
      asUser(
        B,
        `insert into public.workout_exercises (user_id, workout_id, exercise_id)
         values ($1, 'bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001')`,
        [B],
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it("validates reps and RIR ranges", async () => {
    await asUser(A, `insert into public.workouts (id, user_id, date) values ('aaaaaaaa-1111-4000-8000-000000000001', $1, '2026-12-17')`, [A]);
    await asUser(
      A,
      `insert into public.workout_exercises (id, user_id, workout_id, exercise_id)
       values ('aaaaaaaa-2222-4000-8000-000000000001', $1, 'aaaaaaaa-1111-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001')`,
      [A],
    );
    await asUser(A, `insert into public.sets (user_id, workout_exercise_id, position, reps, rir) values ($1, 'aaaaaaaa-2222-4000-8000-000000000001', 1, 8, 2.5)`, [A]);
    await expect(
      asUser(A, `insert into public.sets (user_id, workout_exercise_id, reps, rir) values ($1, 'aaaaaaaa-2222-4000-8000-000000000001', 8, 11)`, [A]),
    ).rejects.toThrow(/check constraint/);
    await expect(
      asUser(A, `insert into public.sets (user_id, workout_exercise_id, reps, rir) values ($1, 'aaaaaaaa-2222-4000-8000-000000000001', -1, 1)`, [A]),
    ).rejects.toThrow(/check constraint/);
  });
});

describe("sync trigger", () => {
  const id = "aaaaaaaa-0000-4000-8000-000000000009";

  it("stamps server_updated_at on insert and update", async () => {
    await asUser(A, `insert into public.exercises (id, user_id, name, updated_at) values ($1, $2, 'Row', '2026-12-17T10:00:00Z')`, [id, A]);
    const first = await asUser(A, `select server_updated_at from public.exercises where id = $1`, [id]);
    await new Promise((r) => setTimeout(r, 5));
    await asUser(A, `update public.exercises set name = 'Row v2', updated_at = '2026-12-17T10:05:00Z' where id = $1`, [id]);
    const second = await asUser(A, `select name, server_updated_at from public.exercises where id = $1`, [id]);
    expect(second.rows[0].name).toBe("Row v2");
    expect(new Date(second.rows[0].server_updated_at as string).getTime()).toBeGreaterThan(
      new Date(first.rows[0].server_updated_at as string).getTime(),
    );
  });

  it("ignores stale writes (last write wins) through an upsert", async () => {
    await asUser(
      A,
      `insert into public.exercises (id, user_id, name, updated_at) values ($1, $2, 'Stale', '2026-12-17T09:00:00Z')
       on conflict (id) do update set name = excluded.name, updated_at = excluded.updated_at`,
      [id, A],
    );
    const res = await asUser(A, `select name from public.exercises where id = $1`, [id]);
    expect(res.rows[0].name).toBe("Row v2");
  });

  it("accepts newer writes through an upsert", async () => {
    await asUser(
      A,
      `insert into public.exercises (id, user_id, name, updated_at) values ($1, $2, 'Fresh', '2026-12-17T11:00:00Z')
       on conflict (id) do update set name = excluded.name, updated_at = excluded.updated_at`,
      [id, A],
    );
    const res = await asUser(A, `select name from public.exercises where id = $1`, [id]);
    expect(res.rows[0].name).toBe("Fresh");
  });

  it("keeps ownership immutable on update", async () => {
    // The trigger restores the original owner, so the row can never be handed
    // to another account.
    await asUser(A, `update public.exercises set user_id = $1, updated_at = '2026-12-17T12:00:00Z' where id = $2`, [B, id]);
    const mine = await asUser(A, `select user_id from public.exercises where id = $1`, [id]);
    expect(mine.rows[0].user_id).toBe(A);
    const theirs = await asUser(B, `select id from public.exercises where id = $1`, [id]);
    expect(theirs.rows).toHaveLength(0);
  });
});

describe("schedules", () => {
  const S = "cccccccc-0000-4000-8000-000000000001";
  const R = "cccccccc-1111-4000-8000-000000000001";

  it("stores a schedule with weekday routines and exercises", async () => {
    await asUser(A, `insert into public.schedules (id, user_id, name, is_active) values ($1, $2, 'Upper Lower', true)`, [S, A]);
    await asUser(A, `insert into public.routines (id, user_id, schedule_id, name, weekdays) values ($1, $2, $3, 'Upper day A', '{1,4}')`, [R, A, S]);
    await asUser(
      A,
      `insert into public.routine_exercises (user_id, routine_id, exercise_id, target_sets)
       values ($1, $2, 'aaaaaaaa-0000-4000-8000-000000000001', 4)`,
      [A, R],
    );
    const res = await asUser(A, `select r.name, r.weekdays from public.routines r where r.id = $1`, [R]);
    expect(res.rows[0]).toEqual({ name: "Upper day A", weekdays: [1, 4] });
    expect((await asUser(B, `select * from public.schedules`)).rows).toHaveLength(0);
    expect((await asUser(B, `select * from public.routines`)).rows).toHaveLength(0);
    expect((await asUser(B, `select * from public.routine_exercises`)).rows).toHaveLength(0);
  });

  it("rejects invalid weekdays and target sets", async () => {
    await expect(
      asUser(A, `insert into public.routines (user_id, schedule_id, name, weekdays) values ($1, $2, 'Bad', '{7}')`, [A, S]),
    ).rejects.toThrow(/check constraint/);
    await expect(
      asUser(
        A,
        `insert into public.routine_exercises (user_id, routine_id, exercise_id, target_sets)
         values ($1, $2, 'aaaaaaaa-0000-4000-8000-000000000001', 0)`,
        [A, R],
      ),
    ).rejects.toThrow(/check constraint/);
  });

  it("blocks adding a routine to another user's schedule", async () => {
    await expect(
      asUser(B, `insert into public.routines (user_id, schedule_id, name) values ($1, $2, 'Sneaky')`, [B, S]),
    ).rejects.toThrow(/foreign key/);
  });

  it("links workouts to routines and records weight", async () => {
    const W = "cccccccc-2222-4000-8000-000000000001";
    await asUser(A, `insert into public.workouts (id, user_id, routine_id, date, name) values ($1, $2, $3, '2026-12-17', 'Upper day A')`, [W, A, R]);
    await asUser(
      A,
      `insert into public.workout_exercises (id, user_id, workout_id, exercise_id)
       values ('cccccccc-3333-4000-8000-000000000001', $1, $2, 'aaaaaaaa-0000-4000-8000-000000000001')`,
      [A, W],
    );
    await asUser(A, `insert into public.sets (user_id, workout_exercise_id, weight, reps, rir) values ($1, 'cccccccc-3333-4000-8000-000000000001', 82.5, 8, 2)`, [A]);
    await expect(
      asUser(A, `insert into public.sets (user_id, workout_exercise_id, weight) values ($1, 'cccccccc-3333-4000-8000-000000000001', -5)`, [A]),
    ).rejects.toThrow(/check constraint/);
    await expect(
      asUser(B, `insert into public.workouts (user_id, routine_id, date) values ($1, $2, '2026-12-17')`, [B, R]),
    ).rejects.toThrow(/foreign key/);
  });
});
