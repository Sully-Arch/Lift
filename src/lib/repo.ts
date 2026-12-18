import type { LocalDb } from "./local-db";
import { todayKey } from "./dates";
import type {
  BaseRow,
  Exercise,
  Routine,
  RoutineExercise,
  RowByTable,
  Schedule,
  SetRow,
  TableName,
  WeightUnit,
  Workout,
  WorkoutExercise,
} from "./types";

export const LIMITS = {
  nameLength: 120,
  notesLength: 2000,
  maxReps: 1000,
  maxRir: 10,
  maxWeight: 10000,
  maxTargetSets: 20,
} as const;

let revCounter = 0;
const newRev = () => `${Date.now().toString(36)}-${(++revCounter).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const nowIso = () => new Date().toISOString();

const byPosition = <T extends { position: number; created_at: string }>(a: T, b: T) =>
  a.position - b.position || a.created_at.localeCompare(b.created_at);

/** Parses a reps field. Returns undefined for invalid input (caller ignores it). */
export function parseReps(input: string): number | null | undefined {
  const s = input.trim();
  if (s === "") return null;
  if (!/^\d+$/.test(s)) return undefined;
  const n = Number(s);
  return n <= LIMITS.maxReps ? n : undefined;
}

/** Parses an RIR field (0–10, one decimal, comma or dot). */
export function parseRir(input: string): number | null | undefined {
  const s = input.trim().replace(",", ".");
  if (s === "") return null;
  if (!/^\d+(\.\d?)?$/.test(s)) return undefined;
  const n = Math.round(Number(s) * 10) / 10;
  return n <= LIMITS.maxRir ? n : undefined;
}

/** Parses a weight field (0–10000, up to two decimals, comma or dot). */
export function parseWeight(input: string): number | null | undefined {
  const s = input.trim().replace(",", ".");
  if (s === "") return null;
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return undefined;
  const n = Math.round(Number(s) * 100) / 100;
  return n <= LIMITS.maxWeight ? n : undefined;
}

const cleanName = (name: string) => name.trim().replace(/\s+/g, " ").slice(0, LIMITS.nameLength);

/**
 * Every write goes through here: it updates IndexedDB and queues the row for
 * upload in one transaction, so a change is never lost even if the app is
 * closed or offline right after.
 */
export function createRepo(db: LocalDb, userId: string, onChange: () => void = () => {}) {
  function base(): BaseRow {
    const now = nowIso();
    return { id: crypto.randomUUID(), user_id: userId, created_at: now, updated_at: now, deleted_at: null };
  }

  /**
   * Runs reads and writes as one IndexedDB transaction. Transactions touching
   * the same tables run strictly one after another, so rapid edits (typing
   * reps then RIR, double-tapping "Add set") can never overwrite each other.
   */
  async function tx<R>(tables: TableName[], fn: () => Promise<R>): Promise<R> {
    const result = await db.transaction("rw", [...tables.map((t) => db.rows(t)), db.outbox], fn);
    onChange();
    return result;
  }

  /** The unit this exercise was last logged in (kg if never). Must run inside a tx with workout_exercises. */
  async function lastUnit(exerciseId: string): Promise<WeightUnit> {
    const latest = (await db.workout_exercises.where("exercise_id").equals(exerciseId).toArray())
      .filter((w) => !w.deleted_at && w.weight_unit)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
    return latest?.weight_unit === "lb" ? "lb" : "kg";
  }

  /** Writes rows and queues them for upload. Must run inside tx(). */
  async function put<T extends TableName>(table: T, rows: RowByTable[T][]) {
    if (!rows.length) return;
    await db.rows(table).bulkPut(rows);
    await db.outbox.bulkPut(rows.map((r) => ({ key: `${table}:${r.id}`, table, id: r.id, rev: newRev() })));
  }

  function patch<T extends TableName>(table: T, id: string, changes: Partial<RowByTable[T]>) {
    return tx([table], async () => {
      const current = (await db.rows(table).get(id)) as RowByTable[T] | undefined;
      if (!current) throw new Error(`${table} ${id} not found`);
      const next = { ...current, ...changes, updated_at: nowIso() } as RowByTable[T];
      await put(table, [next]);
      return next;
    });
  }

  /** Must run inside tx(). */
  async function softDelete<T extends TableName>(table: T, rows: RowByTable[T][]) {
    const now = nowIso();
    await put(
      table,
      rows.filter((r) => !r.deleted_at).map((r) => ({ ...r, deleted_at: now, updated_at: now })),
    );
  }

  async function liveSets(workoutExerciseId: string) {
    const sets = await db.sets.where("workout_exercise_id").equals(workoutExerciseId).toArray();
    return sets.filter((s) => !s.deleted_at).sort(byPosition);
  }

  return {
    // ---------------------------------------------------------------- exercises
    async createExercise(name: string, notes: string | null = null): Promise<Exercise> {
      const clean = name.trim().replace(/\s+/g, " ").slice(0, LIMITS.nameLength);
      if (!clean) throw new Error("Name is required");
      const row: Exercise = { ...base(), name: clean, notes: notes?.trim().slice(0, LIMITS.notesLength) || null };
      await tx(["exercises"], () => put("exercises", [row]));
      return row;
    },

    async updateExercise(id: string, changes: { name?: string; notes?: string | null }) {
      const next: Partial<Exercise> = {};
      if (changes.name !== undefined) {
        const clean = changes.name.trim().replace(/\s+/g, " ").slice(0, LIMITS.nameLength);
        if (!clean) throw new Error("Name is required");
        next.name = clean;
      }
      if (changes.notes !== undefined) next.notes = changes.notes?.trim().slice(0, LIMITS.notesLength) || null;
      return patch("exercises", id, next);
    },

    /** Hides the exercise from the library. Past workouts keep showing it. */
    deleteExercise(id: string) {
      return tx(["exercises"], async () => {
        const row = await db.exercises.get(id);
        if (row) await softDelete("exercises", [row]);
      });
    },

    // ---------------------------------------------------------------- schedules
    async createSchedule(name: string): Promise<Schedule> {
      const clean = cleanName(name);
      if (!clean) throw new Error("Name is required");
      // A new schedule always becomes the current one (on the calendar); the
      // schedule it replaces moves to "Other schedules".
      return tx(["schedules"], async () => {
        const now = nowIso();
        const replaced = (await db.schedules.toArray())
          .filter((s) => !s.deleted_at && s.is_active)
          .map((s) => ({ ...s, is_active: false, updated_at: now }));
        const row: Schedule = { ...base(), name: clean, start_date: todayKey(), is_active: true };
        await put("schedules", [...replaced, row]);
        return row;
      });
    },

    renameSchedule(id: string, name: string) {
      const clean = cleanName(name);
      if (!clean) throw new Error("Name is required");
      return patch("schedules", id, { name: clean });
    },

    /** Makes this the schedule shown on the calendar; any other one is switched off. */
    activateSchedule(id: string) {
      return tx(["schedules"], async () => {
        const all = await db.schedules.toArray();
        const now = nowIso();
        const changed: Schedule[] = [];
        for (const s of all) {
          if (s.id === id && !s.is_active) {
            // start_date stays the day the schedule was created: missed days count from then.
            changed.push({ ...s, is_active: true, deleted_at: null, updated_at: now });
          } else if (s.id !== id && s.is_active) {
            changed.push({ ...s, is_active: false, updated_at: now });
          }
        }
        await put("schedules", changed);
      });
    },

    deleteSchedule(id: string) {
      return tx(["schedules", "routines", "routine_exercises"], async () => {
        const schedule = await db.schedules.get(id);
        if (!schedule) return;
        const routines = await db.routines.where("schedule_id").equals(id).toArray();
        const items = (
          await Promise.all(routines.map((r) => db.routine_exercises.where("routine_id").equals(r.id).toArray()))
        ).flat();
        await softDelete("routine_exercises", items);
        await softDelete("routines", routines);
        await softDelete("schedules", [{ ...schedule, is_active: false }]);
        // Deleting the current schedule promotes the most recently used other one.
        if (schedule.is_active) {
          const next = (await db.schedules.toArray())
            .filter((s) => !s.deleted_at && s.id !== id)
            .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
          if (next) await put("schedules", [{ ...next, is_active: true, updated_at: nowIso() }]);
        }
      });
    },

    // ---------------------------------------------------- routines (workout days)
    addRoutine(scheduleId: string, name: string): Promise<Routine> {
      const clean = cleanName(name);
      if (!clean) throw new Error("Name is required");
      return tx(["routines"], async () => {
        const siblings = (await db.routines.where("schedule_id").equals(scheduleId).toArray()).filter(
          (r) => !r.deleted_at,
        );
        const row: Routine = {
          ...base(),
          schedule_id: scheduleId,
          name: clean,
          position: siblings.reduce((m, r) => Math.max(m, r.position), 0) + 1,
          weekdays: [],
        };
        await put("routines", [row]);
        return row;
      });
    },

    renameRoutine(id: string, name: string) {
      const clean = cleanName(name);
      if (!clean) throw new Error("Name is required");
      return patch("routines", id, { name: clean });
    },

    /** Turns one day of the week on or off for a routine. */
    /**
     * Turns a weekday on or off for a workout. A day can belong to only one
     * workout in a schedule: returns false (and changes nothing) if another
     * workout already has it.
     */
    toggleRoutineWeekday(id: string, weekday: number): Promise<boolean> {
      return tx(["routines"], async () => {
        const r = await db.routines.get(id);
        if (!r) return false;
        const removing = r.weekdays.includes(weekday);
        if (!removing) {
          const siblings = await db.routines.where("schedule_id").equals(r.schedule_id).toArray();
          if (siblings.some((o) => o.id !== id && !o.deleted_at && o.weekdays.includes(weekday))) return false;
        }
        const days = removing ? r.weekdays.filter((d) => d !== weekday) : [...r.weekdays, weekday].sort((a, b) => a - b);
        await put("routines", [{ ...r, weekdays: days, updated_at: nowIso() }]);
        return true;
      });
    },

    deleteRoutine(id: string) {
      return tx(["routines", "routine_exercises"], async () => {
        const r = await db.routines.get(id);
        if (!r) return;
        await softDelete("routine_exercises", await db.routine_exercises.where("routine_id").equals(id).toArray());
        await softDelete("routines", [r]);
      });
    },

    addRoutineExercise(routineId: string, exerciseId: string, targetSets = 3): Promise<RoutineExercise> {
      return tx(["routine_exercises"], async () => {
        const siblings = (await db.routine_exercises.where("routine_id").equals(routineId).toArray()).filter(
          (r) => !r.deleted_at,
        );
        // Each exercise appears once per workout; its set count is adjusted instead.
        const existing = siblings.find((r) => r.exercise_id === exerciseId);
        if (existing) return existing;
        const row: RoutineExercise = {
          ...base(),
          routine_id: routineId,
          exercise_id: exerciseId,
          position: siblings.reduce((m, r) => Math.max(m, r.position), 0) + 1,
          target_sets: targetSets,
        };
        await put("routine_exercises", [row]);
        return row;
      });
    },

    setTargetSets(id: string, targetSets: number) {
      const n = Math.min(LIMITS.maxTargetSets, Math.max(1, Math.round(targetSets)));
      return patch("routine_exercises", id, { target_sets: n });
    },

    moveRoutineExercise(id: string, direction: -1 | 1) {
      return tx(["routine_exercises"], async () => {
        const item = await db.routine_exercises.get(id);
        if (!item) return;
        const siblings = (await db.routine_exercises.where("routine_id").equals(item.routine_id).toArray())
          .filter((r) => !r.deleted_at)
          .sort(byPosition);
        const i = siblings.findIndex((r) => r.id === id);
        const j = i + direction;
        if (i < 0 || j < 0 || j >= siblings.length) return;
        [siblings[i], siblings[j]] = [siblings[j], siblings[i]];
        const now = nowIso();
        await put(
          "routine_exercises",
          siblings
            .map((r, idx) => ({ r, position: idx + 1 }))
            .filter(({ r, position }) => r.position !== position)
            .map(({ r, position }) => ({ ...r, position, updated_at: now })),
        );
      });
    },

    removeRoutineExercise(id: string) {
      return tx(["routine_exercises"], async () => {
        const row = await db.routine_exercises.get(id);
        if (row) await softDelete("routine_exercises", [row]);
      });
    },

    // ----------------------------------------------------------------- workouts
    /**
     * Starts (or, with completed, logs) a session. From a routine, its
     * exercises and target number of empty sets are laid out ready to fill in.
     */
    startWorkout(
      opts: { date?: string; completed?: boolean; name?: string; routineId?: string } = {},
    ): Promise<Workout> {
      return tx(["routines", "routine_exercises", "workouts", "workout_exercises", "sets"], async () => {
        const b = base();
        const routine = opts.routineId ? await db.routines.get(opts.routineId) : undefined;
        const row: Workout = {
          ...b,
          routine_id: routine?.id ?? null,
          name: opts.name?.trim().slice(0, LIMITS.nameLength) || routine?.name || "Workout",
          date: opts.date ?? todayKey(),
          started_at: b.created_at,
          ended_at: opts.completed ? b.created_at : null,
          notes: null,
        };
        await put("workouts", [row]);
        if (routine) {
          const items = (await db.routine_exercises.where("routine_id").equals(routine.id).toArray())
            .filter((r) => !r.deleted_at)
            .sort(byPosition);
          const wes: WorkoutExercise[] = [];
          const sets: SetRow[] = [];
          const units = await Promise.all(items.map((item) => lastUnit(item.exercise_id)));
          items.forEach((item, i) => {
            const we: WorkoutExercise = {
              ...base(),
              workout_id: row.id,
              exercise_id: item.exercise_id,
              position: i + 1,
              weight_unit: units[i],
            };
            wes.push(we);
            for (let n = 1; n <= item.target_sets; n++) {
              sets.push({ ...base(), workout_exercise_id: we.id, position: n, weight: null, reps: null, rir: null });
            }
          });
          await put("workout_exercises", wes);
          await put("sets", sets);
        }
        return row;
      });
    },

    updateWorkout(id: string, changes: Partial<Pick<Workout, "name" | "date" | "notes">>) {
      const next = { ...changes };
      if (next.name !== undefined) next.name = next.name.trim().slice(0, LIMITS.nameLength) || "Workout";
      if (next.notes !== undefined) next.notes = next.notes?.slice(0, LIMITS.notesLength) || null;
      // A workout can't be moved to a day that hasn't happened yet.
      if (next.date !== undefined && next.date > todayKey()) {
        return Promise.reject(new Error("A workout can't be dated after today"));
      }
      return patch("workouts", id, next);
    },

    /** Switch an exercise in a workout between kilograms and pounds (numbers aren't converted). */
    setWeightUnit(workoutExerciseId: string, unit: WeightUnit) {
      return patch("workout_exercises", workoutExerciseId, { weight_unit: unit });
    },

    finishWorkout(id: string) {
      return patch("workouts", id, { ended_at: nowIso() });
    },

    resumeWorkout(id: string) {
      return patch("workouts", id, { ended_at: null });
    },

    deleteWorkout(id: string) {
      return tx(["workouts", "workout_exercises", "sets"], async () => {
        const workout = await db.workouts.get(id);
        if (!workout) return;
        const wes = await db.workout_exercises.where("workout_id").equals(id).toArray();
        const sets = (
          await Promise.all(wes.map((we) => db.sets.where("workout_exercise_id").equals(we.id).toArray()))
        ).flat();
        await softDelete("sets", sets);
        await softDelete("workout_exercises", wes);
        await softDelete("workouts", [workout]);
      });
    },

    // ------------------------------------------------------ exercises in workout
    /** Adds the exercise with one empty set, ready to fill in. */
    addExerciseToWorkout(workoutId: string, exerciseId: string): Promise<WorkoutExercise> {
      return tx(["workouts", "workout_exercises", "sets"], async () => {
        const workout = await db.workouts.get(workoutId);
        if (!workout || workout.deleted_at) throw new Error("Workout not found");
        if (workout.ended_at) throw new Error("Exercises can't be added to a finished workout");
        const existing = (await db.workout_exercises.where("workout_id").equals(workoutId).toArray()).filter(
          (w) => !w.deleted_at,
        );
        const position = existing.reduce((m, w) => Math.max(m, w.position), 0) + 1;
        const we: WorkoutExercise = {
          ...base(),
          workout_id: workoutId,
          exercise_id: exerciseId,
          position,
          weight_unit: await lastUnit(exerciseId),
        };
        const firstSet: SetRow = {
          ...base(),
          workout_exercise_id: we.id,
          position: 1,
          weight: null,
          reps: null,
          rir: null,
        };
        await put("workout_exercises", [we]);
        await put("sets", [firstSet]);
        return we;
      });
    },

    removeWorkoutExercise(id: string) {
      return tx(["workout_exercises", "sets"], async () => {
        const we = await db.workout_exercises.get(id);
        if (!we) return;
        await softDelete("sets", await db.sets.where("workout_exercise_id").equals(id).toArray());
        await softDelete("workout_exercises", [we]);
      });
    },

    moveWorkoutExercise(id: string, direction: -1 | 1) {
      return tx(["workout_exercises"], async () => {
        const we = await db.workout_exercises.get(id);
        if (!we) return;
        const siblings = (await db.workout_exercises.where("workout_id").equals(we.workout_id).toArray())
          .filter((w) => !w.deleted_at)
          .sort(byPosition);
        const i = siblings.findIndex((w) => w.id === id);
        const j = i + direction;
        if (i < 0 || j < 0 || j >= siblings.length) return;
        // Renumber everything so positions stay clean integers.
        [siblings[i], siblings[j]] = [siblings[j], siblings[i]];
        const now = nowIso();
        await put(
          "workout_exercises",
          siblings
            .map((w, idx) => ({ w, position: idx + 1 }))
            .filter(({ w, position }) => w.position !== position)
            .map(({ w, position }) => ({ ...w, position, updated_at: now })),
        );
      });
    },

    // --------------------------------------------------------------------- sets
    /** Adds a set, pre-filled with the previous set's weight, reps and RIR. */
    addSet(workoutExerciseId: string): Promise<SetRow> {
      return tx(["sets"], async () => {
        const sets = await liveSets(workoutExerciseId);
        const last = sets[sets.length - 1];
        const row: SetRow = {
          ...base(),
          workout_exercise_id: workoutExerciseId,
          position: (last?.position ?? 0) + 1,
          weight: last?.weight ?? null,
          reps: last?.reps ?? null,
          rir: last?.rir ?? null,
        };
        await put("sets", [row]);
        return row;
      });
    },

    updateSet(id: string, changes: Partial<Pick<SetRow, "weight" | "reps" | "rir">>) {
      return patch("sets", id, changes);
    },

    deleteSet(id: string) {
      return tx(["sets"], async () => {
        const row = await db.sets.get(id);
        if (row) await softDelete("sets", [row]);
      });
    },
  };
}

export type Repo = ReturnType<typeof createRepo>;
export { byPosition };
