/** Row shapes mirror the Postgres tables one-to-one (snake_case on purpose). */

export interface BaseRow {
  id: string;
  user_id: string;
  created_at: string;
  /** Client edit time; decides conflicts (last write wins). */
  updated_at: string;
  /** Soft delete marker so deletions sync to other devices. */
  deleted_at: string | null;
  /** Set by the database; only present on rows that came from the server. */
  server_updated_at?: string | null;
}

export interface Exercise extends BaseRow {
  name: string;
  notes: string | null;
}

/** A training plan, e.g. "Upper Lower". */
export interface Schedule extends BaseRow {
  name: string;
  /** Planned days show on the calendar from this local date (YYYY-MM-DD) on. */
  start_date: string;
  is_active: boolean;
}

/** A workout inside a schedule, e.g. "Upper day A". */
export interface Routine extends BaseRow {
  schedule_id: string;
  name: string;
  position: number;
  /** 0 = Sunday … 6 = Saturday. */
  weekdays: number[];
}

/** An exercise planned in a routine, e.g. Bench Press × 3 sets. */
export interface RoutineExercise extends BaseRow {
  routine_id: string;
  exercise_id: string;
  position: number;
  target_sets: number;
}

export interface Workout extends BaseRow {
  /** The routine this session was started from, if any. */
  routine_id: string | null;
  name: string;
  /** Local calendar day, YYYY-MM-DD. */
  date: string;
  started_at: string;
  /** null while the workout is in progress. */
  ended_at: string | null;
  notes: string | null;
}

export type WeightUnit = "kg" | "lb";

export interface WorkoutExercise extends BaseRow {
  workout_id: string;
  exercise_id: string;
  position: number;
  /** Unit the weights of this exercise were logged in. Rows from before 0.4 have none: kilograms. */
  weight_unit?: WeightUnit;
}

export function unitOf(we: Pick<WorkoutExercise, "weight_unit">): WeightUnit {
  return we.weight_unit === "lb" ? "lb" : "kg";
}

export interface SetRow extends BaseRow {
  workout_exercise_id: string;
  position: number;
  weight: number | null;
  reps: number | null;
  rir: number | null;
}

export interface RowByTable {
  exercises: Exercise;
  schedules: Schedule;
  routines: Routine;
  routine_exercises: RoutineExercise;
  workouts: Workout;
  workout_exercises: WorkoutExercise;
  sets: SetRow;
}

export type TableName = keyof RowByTable;

/** Parents before children, so foreign keys are satisfied when pushing. */
export const TABLES: readonly TableName[] = [
  "exercises",
  "schedules",
  "routines",
  "routine_exercises",
  "workouts",
  "workout_exercises",
  "sets",
] as const;

export interface OutboxEntry {
  /** `${table}:${id}` — one pending entry per row, newer edits overwrite it. */
  key: string;
  table: TableName;
  id: string;
  /** Changes on every local edit; lets a push know whether it is stale. */
  rev: string;
}

export interface MetaEntry {
  key: string;
  value: unknown;
}
