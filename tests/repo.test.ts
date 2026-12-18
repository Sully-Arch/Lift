import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { LocalDb } from "@/lib/local-db";
import { createRepo, parseReps, parseRir, parseWeight } from "@/lib/repo";
import { parseDateKey, toDateKey } from "@/lib/dates";
import {
  activeSchedule,
  activeScheduleDetail,
  activeWorkout,
  plannedOn,
  previousPerformance,
  scheduleDetail,
  workoutDetail,
} from "@/lib/queries";

const USER = "66666666-6666-4666-8666-666666666666";
let n = 0;
const setup = () => {
  const db = new LocalDb(`repo-${++n}-${Math.random()}`);
  return { db, repo: createRepo(db, USER) };
};

describe("repository", () => {
  it("never loses a field when edits fire back to back (typing reps then RIR)", async () => {
    const { db, repo } = setup();
    const ex = await repo.createExercise("Bench");
    const w = await repo.startWorkout();
    const we = await repo.addExerciseToWorkout(w.id, ex.id);
    const set = (await workoutDetail(db, w.id))!.entries[0].sets[0];
    // Not awaited on purpose — this is what keystrokes do.
    const a = repo.updateSet(set.id, { reps: 8 });
    const b = repo.updateSet(set.id, { rir: 0 });
    const c = repo.updateSet(set.id, { rir: 0.5 });
    await Promise.all([a, b, c]);
    const saved = await db.sets.get(set.id);
    expect([saved?.reps, saved?.rir]).toEqual([8, 0.5]);
    void we;
  });

  it("numbers sets correctly on rapid double taps", async () => {
    const { db, repo } = setup();
    const ex = await repo.createExercise("Row");
    const w = await repo.startWorkout();
    const we = await repo.addExerciseToWorkout(w.id, ex.id);
    await Promise.all([repo.addSet(we.id), repo.addSet(we.id), repo.addSet(we.id)]);
    const sets = (await workoutDetail(db, w.id))!.entries[0].sets;
    expect(sets.map((s) => s.position)).toEqual([1, 2, 3, 4]);
  });

  it("adds an exercise together with its first empty set", async () => {
    const { db, repo } = setup();
    const ex = await repo.createExercise("Squat");
    const w = await repo.startWorkout();
    await repo.addExerciseToWorkout(w.id, ex.id);
    const entry = (await workoutDetail(db, w.id))!.entries[0];
    expect(entry.sets).toHaveLength(1);
    expect(entry.sets[0]).toMatchObject({ reps: null, rir: null, position: 1 });
  });

  it("copies the previous set and renumbers after a delete", async () => {
    const { db, repo } = setup();
    const ex = await repo.createExercise("Press");
    const w = await repo.startWorkout();
    const we = await repo.addExerciseToWorkout(w.id, ex.id);
    const first = (await workoutDetail(db, w.id))!.entries[0].sets[0];
    await repo.updateSet(first.id, { reps: 10, rir: 2 });
    const second = await repo.addSet(we.id);
    expect([second.reps, second.rir]).toEqual([10, 2]);
    await repo.addSet(we.id);
    await repo.deleteSet(second.id);
    const sets = (await workoutDetail(db, w.id))!.entries[0].sets;
    expect(sets).toHaveLength(2); // displayed as sets 1 and 2
  });

  it("reorders exercises", async () => {
    const { db, repo } = setup();
    const a = await repo.createExercise("A");
    const b = await repo.createExercise("B");
    const w = await repo.startWorkout();
    await repo.addExerciseToWorkout(w.id, a.id);
    const weB = await repo.addExerciseToWorkout(w.id, b.id);
    await repo.moveWorkoutExercise(weB.id, -1);
    const names = (await workoutDetail(db, w.id))!.entries.map((e) => e.exercise?.name);
    expect(names).toEqual(["B", "A"]);
  });

  it("keeps history readable after an exercise is deleted from the library", async () => {
    const { db, repo } = setup();
    const ex = await repo.createExercise("Dips");
    const w = await repo.startWorkout();
    await repo.addExerciseToWorkout(w.id, ex.id);
    await repo.finishWorkout(w.id);
    await repo.deleteExercise(ex.id);
    const entry = (await workoutDetail(db, w.id))!.entries[0];
    expect(entry.exercise?.name).toBe("Dips");
  });

  it("tracks the unfinished workout and the last performance", async () => {
    const { db, repo } = setup();
    const ex = await repo.createExercise("Curl");
    const past = await repo.startWorkout({ date: "2026-12-01" });
    await repo.addExerciseToWorkout(past.id, ex.id);
    const s = (await workoutDetail(db, past.id))!.entries[0].sets[0];
    await repo.updateSet(s.id, { reps: 12, rir: 1 });
    await repo.finishWorkout(past.id);
    // It can be moved to an earlier day, but never after today.
    await expect(repo.updateWorkout(past.id, { date: "2999-01-01" })).rejects.toThrow(/after today/);
    await repo.updateWorkout(past.id, { date: "2026-11-30" });
    await repo.updateWorkout(past.id, { date: "2026-12-01" });
    // A finished workout is locked to new exercises (sets can still be corrected).
    await expect(repo.addExerciseToWorkout(past.id, ex.id)).rejects.toThrow(/finished workout/);
    await repo.updateSet(s.id, { reps: 12, rir: 1 });

    const now = await repo.startWorkout();
    expect((await activeWorkout(db))?.id).toBe(now.id);
    const prev = await previousPerformance(db, ex.id, now);
    expect(prev?.sets.map((x) => [x.reps, x.rir])).toEqual([[12, 1]]);
    // A session dated before the Dec 1 one has no "last time".
    const older = await repo.startWorkout({ date: "2026-11-20", completed: true });
    expect(await previousPerformance(db, ex.id, older)).toBeNull();
    await repo.finishWorkout(now.id);
    expect(await activeWorkout(db)).toBeNull();
  });

  it("validates reps and RIR input", () => {
    expect(parseReps("")).toBeNull();
    expect(parseReps("12")).toBe(12);
    expect(parseReps("1.5")).toBeUndefined();
    expect(parseReps("abc")).toBeUndefined();
    expect(parseReps("1001")).toBeUndefined();
    expect(parseRir("")).toBeNull();
    expect(parseRir("2")).toBe(2);
    expect(parseRir("0.5")).toBe(0.5);
    expect(parseRir("1,5")).toBe(1.5);
    expect(parseRir("3.")).toBe(3);
    expect(parseRir("11")).toBeUndefined();
    expect(parseRir("-1")).toBeUndefined();
  });

  it("builds a schedule: workouts, exercises, weekdays and the calendar plan", async () => {
    const { db, repo } = setup();
    const plan = await repo.createSchedule("  Upper   Lower ");
    expect(plan.name).toBe("Upper Lower");
    const upper = await repo.addRoutine(plan.id, "Upper day A");
    const lower = await repo.addRoutine(plan.id, "Lower day A");
    const bench = await repo.createExercise("Bench Press");
    const row = await repo.createExercise("Barbell Row");
    const squat = await repo.createExercise("Squat");
    await repo.addRoutineExercise(upper.id, bench.id);
    const rowItem = await repo.addRoutineExercise(upper.id, row.id);
    await repo.addRoutineExercise(lower.id, squat.id, 5);
    await repo.moveRoutineExercise(rowItem.id, -1);
    await repo.setTargetSets(rowItem.id, 99);
    for (const d of [1, 4]) await repo.toggleRoutineWeekday(upper.id, d); // Mon, Thu
    for (const d of [2, 5, 2]) await repo.toggleRoutineWeekday(lower.id, d); // Tue on/off → Fri only

    // The first schedule is current (on the calendar) straight away.
    expect((await activeSchedule(db))?.id).toBe(plan.id);
    const detail = (await activeScheduleDetail(db))!;
    expect(detail.routines.map((r) => [r.routine.name, r.routine.weekdays])).toEqual([
      ["Upper day A", [1, 4]],
      ["Lower day A", [5]],
    ]);
    expect(detail.routines[0].items.map((i) => [i.exercise?.name, i.item.target_sets])).toEqual([
      ["Barbell Row", 20],
      ["Bench Press", 3],
    ]);

    const start = detail.schedule.start_date;
    const nextMonday = (() => {
      const d = parseDateKey(start);
      do d.setDate(d.getDate() + 1);
      while (d.getDay() !== 1);
      return toDateKey(d);
    })();
    expect(plannedOn(detail, nextMonday).map((r) => r.routine.name)).toEqual(["Upper day A"]);
    expect(plannedOn(detail, "2000-01-03")).toEqual([]); // before the schedule started
  });

  it("adding an exercise a workout already has doesn't duplicate it", async () => {
    const { db, repo } = setup();
    const plan = await repo.createSchedule("PPL");
    const pull = await repo.addRoutine(plan.id, "Pull");
    const row = await repo.createExercise("Barbell Row");
    await Promise.all([1, 2, 3].map(() => repo.addRoutineExercise(pull.id, row.id)));
    expect((await scheduleDetail(db, plan.id))!.routines[0].items).toHaveLength(1);
  });

  it("keeps exactly one current schedule: a new one replaces the current", async () => {
    const { db, repo } = setup();
    const a = await repo.createSchedule("A");
    expect((await activeSchedule(db))?.id).toBe(a.id);
    const b = await repo.createSchedule("B");
    expect((await activeSchedule(db))?.id).toBe(b.id);
    expect((await db.schedules.get(a.id))?.is_active).toBe(false);
    // Switch back to A, then current to B again.
    await repo.activateSchedule(a.id);
    expect((await activeSchedule(db))?.id).toBe(a.id);
    await repo.activateSchedule(b.id);
    expect((await activeSchedule(db))?.id).toBe(b.id);
    expect((await db.schedules.get(a.id))?.is_active).toBe(false);
    // Deleting the current one promotes the other.
    await repo.deleteSchedule(b.id);
    expect((await activeSchedule(db))?.id).toBe(a.id);
    await repo.deleteSchedule(a.id);
    expect(await activeSchedule(db)).toBeNull();
    // With none left, the next new schedule is current again.
    const c = await repo.createSchedule("C");
    expect((await activeSchedule(db))?.id).toBe(c.id);
  });

  it("plans (and counts missed) days from the day a schedule was created, even after switching", async () => {
    const { db, repo } = setup();
    const a = await repo.createSchedule("A");
    const mon = await repo.addRoutine(a.id, "Mon workout");
    await repo.toggleRoutineWeekday(mon.id, 1);
    // Pretend A was created on Mon 30 Nov 2026.
    await db.schedules.update(a.id, { created_at: "2026-11-30T09:00:00.000Z", start_date: "2026-11-30" });
    const b = await repo.createSchedule("B");
    await repo.activateSchedule(a.id); // switching back doesn't move its start
    expect((await db.schedules.get(a.id))?.start_date).toBe("2026-11-30");
    expect((await db.schedules.get(b.id))?.is_active).toBe(false);
    const detail = (await activeScheduleDetail(db))!;
    expect(plannedOn(detail, "2026-11-23").map((r) => r.routine.name)).toEqual([]); // before creation
    expect(plannedOn(detail, "2026-12-07").map((r) => r.routine.name)).toEqual(["Mon workout"]);
    // Rows from before this fix had start_date moved to the switch day: the creation day still wins.
    const legacy = { ...detail, schedule: { ...detail.schedule, start_date: "2026-12-15" } };
    expect(plannedOn(legacy, "2026-12-07").map((r) => r.routine.name)).toEqual(["Mon workout"]);
  });

  it("a weekday belongs to only one workout in a schedule", async () => {
    const { db, repo } = setup();
    const plan = await repo.createSchedule("Upper Lower");
    const upper = await repo.addRoutine(plan.id, "Upper day A");
    const lower = await repo.addRoutine(plan.id, "Lower day A");
    expect(await repo.toggleRoutineWeekday(upper.id, 1)).toBe(true);
    expect(await repo.toggleRoutineWeekday(lower.id, 1)).toBe(false); // Monday taken
    expect(await repo.toggleRoutineWeekday(lower.id, 2)).toBe(true);
    // Racing taps can't both win.
    const results = await Promise.all([repo.toggleRoutineWeekday(upper.id, 3), repo.toggleRoutineWeekday(lower.id, 3)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    // Freeing a day makes it available again.
    await repo.toggleRoutineWeekday(upper.id, 1);
    expect(await repo.toggleRoutineWeekday(lower.id, 1)).toBe(true);
    const days = (await scheduleDetail(db, plan.id))!.routines.map((r) => r.routine.weekdays);
    expect(days.flat().sort()).toEqual([...new Set(days.flat())].sort());
  });

  it("starts a workout from a routine with its exercises and target sets", async () => {
    const { db, repo } = setup();
    const plan = await repo.createSchedule("PPL");
    const push = await repo.addRoutine(plan.id, "Push");
    const bench = await repo.createExercise("Bench Press");
    const dips = await repo.createExercise("Dips");
    await repo.addRoutineExercise(push.id, bench.id, 3);
    await repo.addRoutineExercise(push.id, dips.id, 2);
    const w = await repo.startWorkout({ routineId: push.id });
    expect(w.name).toBe("Push");
    const d = (await workoutDetail(db, w.id))!;
    expect(d.entries.map((e) => [e.exercise?.name, e.sets.length])).toEqual([
      ["Bench Press", 3],
      ["Dips", 2],
    ]);
    // Editing the routine later doesn't change the logged session.
    await repo.deleteRoutine(push.id);
    expect((await workoutDetail(db, w.id))!.entries).toHaveLength(2);
  });

  it("validates weight input and copies weight to the next set", async () => {
    expect(parseWeight("")).toBeNull();
    expect(parseWeight("82.5")).toBe(82.5);
    expect(parseWeight("82,25")).toBe(82.25);
    expect(parseWeight("1.234")).toBeUndefined();
    expect(parseWeight("10001")).toBeUndefined();
    const { db, repo } = setup();
    const ex = await repo.createExercise("Squat");
    const w = await repo.startWorkout();
    const we = await repo.addExerciseToWorkout(w.id, ex.id);
    const first = (await workoutDetail(db, w.id))!.entries[0].sets[0];
    await Promise.all([repo.updateSet(first.id, { weight: 100 }), repo.updateSet(first.id, { reps: 5 })]);
    const next = await repo.addSet(we.id);
    expect([next.weight, next.reps]).toEqual([100, 5]);
  });
});
