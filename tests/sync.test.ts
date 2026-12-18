/**
 * End-to-end sync between two simulated devices (separate IndexedDB stores)
 * through the real database schema, RLS and conflict trigger.
 */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { LocalDb } from "@/lib/local-db";
import { createRepo } from "@/lib/repo";
import { activeScheduleDetail, activeWorkout, listExercises, previousPerformance, workoutDetail } from "@/lib/queries";
import { syncOnce, type RemoteStore } from "@/lib/sync-engine";
import { buildCsvExport, buildJsonExport } from "@/lib/export";
import { createServer } from "./pg-remote";

const USER = "33333333-3333-4333-8333-333333333333";
const OTHER = "44444444-4444-4444-8444-444444444444";
const tick = () => new Promise((r) => setTimeout(r, 5));

let server: Awaited<ReturnType<typeof createServer>>;
let n = 0;

function device(userId = USER, remote?: RemoteStore) {
  const db = new LocalDb(`device-${++n}-${Math.random()}`);
  return { db, repo: createRepo(db, userId), remote: remote ?? server.remoteFor(userId) };
}

beforeEach(async () => {
  server = await createServer([USER, OTHER]);
});

describe("sync", () => {
  it("uploads a workout logged offline and downloads it on another device", async () => {
    const phone = device();
    const laptop = device();

    server.setOnline(false);
    const bench = await phone.repo.createExercise("Bench Press");
    const w = await phone.repo.startWorkout({ date: "2026-12-17" });
    const we = await phone.repo.addExerciseToWorkout(w.id, bench.id);
    const [first] = (await workoutDetail(phone.db, w.id))!.entries[0].sets;
    await phone.repo.updateSet(first.id, { reps: 8, rir: 2 });
    await phone.repo.addSet(we.id); // copies 8 reps @ 2 RIR
    const third = await phone.repo.addSet(we.id);
    await phone.repo.updateSet(third.id, { reps: 6, rir: 0.5 });

    await expect(syncOnce(phone.db, phone.remote)).rejects.toThrow();
    expect(await phone.db.outbox.count()).toBe(6);

    server.setOnline(true);
    await syncOnce(phone.db, phone.remote);
    expect(await phone.db.outbox.count()).toBe(0);

    await syncOnce(laptop.db, laptop.remote);
    const detail = await workoutDetail(laptop.db, w.id);
    expect(detail?.entries).toHaveLength(1);
    expect(detail?.entries[0].exercise?.name).toBe("Bench Press");
    expect(detail?.entries[0].sets.map((s) => [s.reps, s.rir])).toEqual([
      [8, 2],
      [8, 2],
      [6, 0.5],
    ]);
    // Unfinished workout is preserved as active on the other device too.
    expect((await activeWorkout(laptop.db))?.id).toBe(w.id);
  });

  it("propagates edits and deletions in both directions", async () => {
    const a = device();
    const b = device();
    const ex = await a.repo.createExercise("Squat");
    const w = await a.repo.startWorkout();
    const we = await a.repo.addExerciseToWorkout(w.id, ex.id);
    const s2 = await a.repo.addSet(we.id);
    await syncOnce(a.db, a.remote);
    await syncOnce(b.db, b.remote);

    await tick();
    await b.repo.updateExercise(ex.id, { name: "Back Squat" });
    await b.repo.deleteSet(s2.id);
    await b.repo.finishWorkout(w.id);
    await syncOnce(b.db, b.remote);
    await syncOnce(a.db, a.remote);

    expect((await listExercises(a.db)).map((e) => e.name)).toEqual(["Back Squat"]);
    const detail = await workoutDetail(a.db, w.id);
    expect(detail?.entries[0].sets).toHaveLength(1);
    expect(detail?.workout.ended_at).not.toBeNull();
    expect(await activeWorkout(a.db)).toBeNull();

    await a.repo.deleteWorkout(w.id);
    await syncOnce(a.db, a.remote);
    await syncOnce(b.db, b.remote);
    expect(await workoutDetail(b.db, w.id)).toBeNull();
  });

  it("resolves conflicting offline edits with last write wins, whichever device syncs first", async () => {
    for (const order of ["newerFirst", "olderFirst"] as const) {
      const a = device();
      const b = device();
      const ex = await a.repo.createExercise("Row");
      const w = await a.repo.startWorkout();
      const we = await a.repo.addExerciseToWorkout(w.id, ex.id);
      const set = (await workoutDetail(a.db, w.id))!.entries[0].sets[0];
      void we;
      await syncOnce(a.db, a.remote);
      await syncOnce(b.db, b.remote);

      // Both offline; b edits first, a edits later (a's edit is the newest).
      await b.repo.updateSet(set.id, { reps: 5 });
      await tick();
      await a.repo.updateSet(set.id, { reps: 12 });

      const [first, second] = order === "newerFirst" ? [a, b] : [b, a];
      await syncOnce(first.db, first.remote);
      await syncOnce(second.db, second.remote);
      await syncOnce(first.db, first.remote);

      for (const d of [a, b]) {
        expect((await d.db.sets.get(set.id))?.reps).toBe(12);
        expect(await d.db.outbox.count()).toBe(0);
      }
    }
  });

  it("keeps an edit made while a push is in flight", async () => {
    const holder: { repo?: ReturnType<typeof createRepo>; setId?: string } = {};
    const base = server.remoteFor(USER);
    let injected = false;
    const racy: RemoteStore = {
      ...base,
      async upsert(table, rows) {
        const res = await base.upsert(table, rows);
        if (table === "sets" && !injected) {
          injected = true;
          await tick();
          await holder.repo!.updateSet(holder.setId!, { reps: 99 });
        }
        return res;
      },
    };
    const d = device(USER, racy);
    holder.repo = d.repo;
    const ex = await d.repo.createExercise("Curl");
    const w = await d.repo.startWorkout();
    await d.repo.addExerciseToWorkout(w.id, ex.id);
    holder.setId = (await workoutDetail(d.db, w.id))!.entries[0].sets[0].id;

    await syncOnce(d.db, d.remote);
    expect(await d.db.outbox.count()).toBe(1); // the mid-push edit is still queued
    await syncOnce(d.db, d.remote);
    expect(await d.db.outbox.count()).toBe(0);

    const other = device();
    await syncOnce(other.db, other.remote);
    expect((await other.db.sets.get(holder.setId))?.reps).toBe(99);
  });

  it("sets aside a row the server rejects without blocking the rest", async () => {
    const d = device();
    const ex = await d.repo.createExercise("Press");
    const w = await d.repo.startWorkout();
    const we = await d.repo.addExerciseToWorkout(w.id, ex.id);
    const good = await d.repo.addSet(we.id);
    await d.repo.updateSet(good.id, { reps: 10, rir: 1 });
    const bad = await d.repo.addSet(we.id);
    await d.repo.updateSet(bad.id, { rir: 42 }); // violates the RIR check constraint

    await syncOnce(d.db, d.remote);
    expect(await d.db.outbox.count()).toBe(0);
    const rejected = await d.db.getMeta<{ id: string }[]>("rejected");
    expect(rejected?.map((r) => r.id)).toEqual([bad.id]);

    const other = device();
    await syncOnce(other.db, other.remote);
    expect((await other.db.sets.get(good.id))?.reps).toBe(10);
    expect(await other.db.sets.get(bad.id)).toBeUndefined();
  });

  it("never downloads another account's data", async () => {
    const mine = device(USER);
    await mine.repo.createExercise("Deadlift");
    await syncOnce(mine.db, mine.remote);

    const theirs = device(OTHER);
    await syncOnce(theirs.db, theirs.remote);
    expect(await listExercises(theirs.db)).toEqual([]);
  });

  it("exports JSON and CSV", async () => {
    const d = device();
    const ex = await d.repo.createExercise('Incline, "DB" Press');
    const w = await d.repo.startWorkout({ date: "2026-12-01" });
    const we = await d.repo.addExerciseToWorkout(w.id, ex.id);
    const s1 = (await workoutDetail(d.db, w.id))!.entries[0].sets[0];
    await d.repo.updateSet(s1.id, { weight: 32.5, reps: 10, rir: 2 });
    await d.repo.addSet(we.id);
    await d.repo.finishWorkout(w.id);

    const json = await buildJsonExport(d.db);
    expect(json.workouts[0].exercises[0].sets).toEqual([
      { set: 1, weight: 32.5, reps: 10, rir: 2 },
      { set: 2, weight: 32.5, reps: 10, rir: 2 },
    ]);
    const csv = await buildCsvExport(d.db);
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe("date,workout,started_at,ended_at,exercise,set,weight,weight_unit,reps,rir");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('"Incline, ""DB"" Press",1,32.5,kg,10,2');
    expect(json.workouts[0].exercises[0].weight_unit).toBe("kg");
  });

  it("remembers kg/lb per exercise, syncs it and exports it", async () => {
    const phone = device();
    const laptop = device();
    const curl = await phone.repo.createExercise("DB Curl");
    const w1 = await phone.repo.startWorkout({ date: "2026-12-01" });
    const we1 = await phone.repo.addExerciseToWorkout(w1.id, curl.id);
    expect(we1.weight_unit).toBe("kg"); // default
    await phone.repo.setWeightUnit(we1.id, "lb");
    const s1 = (await workoutDetail(phone.db, w1.id))!.entries[0].sets[0];
    await phone.repo.updateSet(s1.id, { weight: 25, reps: 12 });
    await phone.repo.finishWorkout(w1.id);
    // Next time, the exercise starts in pounds.
    const w2 = await phone.repo.startWorkout({ date: "2026-12-03" });
    expect((await phone.repo.addExerciseToWorkout(w2.id, curl.id)).weight_unit).toBe("lb");
    expect((await previousPerformance(phone.db, curl.id, w2))?.unit).toBe("lb");

    await syncOnce(phone.db, phone.remote);
    await syncOnce(laptop.db, laptop.remote);
    const synced = await laptop.db.workout_exercises.get(we1.id);
    expect(synced?.weight_unit).toBe("lb");
    const csv = await buildCsvExport(laptop.db);
    expect(csv).toContain(",1,25,lb,12,");
  });

  it("syncs a full schedule and workouts started from it", async () => {
    const phone = device();
    const laptop = device();
    const bench = await phone.repo.createExercise("Bench Press");
    const plan = await phone.repo.createSchedule("Upper Lower");
    const upperA = await phone.repo.addRoutine(plan.id, "Upper day A");
    await phone.repo.addRoutineExercise(upperA.id, bench.id, 2);
    await phone.repo.toggleRoutineWeekday(upperA.id, 1);
    await phone.repo.toggleRoutineWeekday(upperA.id, 4);
    await phone.repo.activateSchedule(plan.id);
    const w = await phone.repo.startWorkout({ routineId: upperA.id });
    const set = (await workoutDetail(phone.db, w.id))!.entries[0].sets[0];
    await phone.repo.updateSet(set.id, { weight: 80, reps: 8, rir: 2 });
    await syncOnce(phone.db, phone.remote);

    await syncOnce(laptop.db, laptop.remote);
    const detail = await activeScheduleDetail(laptop.db);
    expect(detail?.schedule.name).toBe("Upper Lower");
    expect(detail?.routines[0].routine.weekdays).toEqual([1, 4]);
    expect(detail?.routines[0].items.map((i) => [i.exercise?.name, i.item.target_sets])).toEqual([["Bench Press", 2]]);
    const logged = await workoutDetail(laptop.db, w.id);
    expect(logged?.workout.routine_id).toBe(upperA.id);
    expect(logged?.entries[0].sets.map((s) => [s.weight, s.reps, s.rir])).toEqual([
      [80, 8, 2],
      [null, null, null],
    ]);
  });
});

describe("permanent vs transient errors", () => {
  it("never treats a missing session as a bad row", async () => {
    const { isPermanentError } = await import("@/lib/sync-engine");
    expect(isPermanentError({ code: "42501", message: "permission denied for table sets" })).toBe(false);
    expect(isPermanentError({ code: "42501", message: 'new row violates row-level security policy for table "sets"' })).toBe(true);
    expect(isPermanentError({ code: "23514", message: "check constraint" })).toBe(true);
    expect(isPermanentError({ message: "Failed to fetch" })).toBe(false);
  });
});
