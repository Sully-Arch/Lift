import Dexie, { type Table } from "dexie";
import type {
  Exercise,
  MetaEntry,
  OutboxEntry,
  Routine,
  RoutineExercise,
  Schedule,
  SetRow,
  TableName,
  Workout,
  WorkoutExercise,
} from "./types";

/**
 * On-device database (IndexedDB). The UI reads and writes only this, which is
 * what makes the app instant and usable offline. The sync engine mirrors it to
 * Supabase in the background.
 */
export class LocalDb extends Dexie {
  exercises!: Table<Exercise, string>;
  schedules!: Table<Schedule, string>;
  routines!: Table<Routine, string>;
  routine_exercises!: Table<RoutineExercise, string>;
  workouts!: Table<Workout, string>;
  workout_exercises!: Table<WorkoutExercise, string>;
  sets!: Table<SetRow, string>;
  outbox!: Table<OutboxEntry, string>;
  meta!: Table<MetaEntry, string>;

  constructor(name = "lift") {
    super(name);
    this.version(1).stores({
      exercises: "id, name",
      workouts: "id, date",
      workout_exercises: "id, workout_id, exercise_id",
      sets: "id, workout_exercise_id",
      outbox: "key, table",
      meta: "key",
    });
    this.version(2)
      .stores({
        schedules: "id",
        routines: "id, schedule_id",
        routine_exercises: "id, routine_id, exercise_id",
      })
      .upgrade(async (tx) => {
        // Rows created before schedules and weight existed.
        await tx.table("workouts").toCollection().modify((w) => {
          if (w.routine_id === undefined) w.routine_id = null;
        });
        await tx.table("sets").toCollection().modify((s) => {
          if (s.weight === undefined) s.weight = null;
        });
      });
  }

  rows(table: TableName): Table<{ id: string; updated_at: string }, string> {
    return this.table(table);
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    return (await this.meta.get(key))?.value as T | undefined;
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    await this.meta.put({ key, value });
  }

  /** Wipes every table (used when a different account signs in). */
  async clearAll(): Promise<void> {
    await this.transaction("rw", this.tables, async () => {
      await Promise.all(this.tables.map((t) => t.clear()));
    });
  }
}

let instance: LocalDb | null = null;

/** Browser singleton. */
export function localDb(): LocalDb {
  if (typeof window === "undefined") {
    throw new Error("localDb() is only available in the browser");
  }
  if (!instance) instance = new LocalDb();
  return instance;
}
