import type { LocalDb } from "./local-db";
import { byPosition } from "./repo";
import { parseDateKey, toDateKey } from "./dates";
import { unitOf, type Exercise, type Routine, type RoutineExercise, type Schedule, type SetRow, type WeightUnit, type Workout, type WorkoutExercise } from "./types";

const alive = <T extends { deleted_at: string | null }>(r: T | undefined): r is T => !!r && !r.deleted_at;

export const sortWorkouts = (a: Workout, b: Workout) =>
  b.date.localeCompare(a.date) || b.started_at.localeCompare(a.started_at);

export async function listExercises(db: LocalDb): Promise<Exercise[]> {
  const rows = (await db.exercises.toArray()).filter(alive);
  return rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/** The most recent unfinished workout, if any. */
export async function activeWorkout(db: LocalDb): Promise<Workout | null> {
  const rows = (await db.workouts.toArray()).filter((w) => alive(w) && !w.ended_at);
  rows.sort((a, b) => b.started_at.localeCompare(a.started_at));
  return rows[0] ?? null;
}

export async function recentWorkouts(db: LocalDb, limit = 5): Promise<WorkoutSummary[]> {
  const rows = (await db.workouts.toArray()).filter((w) => alive(w) && !!w.ended_at).sort(sortWorkouts);
  return Promise.all(rows.slice(0, limit).map((w) => summarize(db, w)));
}

export async function workoutsBetween(db: LocalDb, from: string, to: string): Promise<Workout[]> {
  const rows = await db.workouts.where("date").between(from, to, true, true).toArray();
  return rows.filter(alive).sort((a, b) => a.started_at.localeCompare(b.started_at));
}

export interface WorkoutSummary {
  workout: Workout;
  exerciseNames: string[];
  setCount: number;
}

export async function summarize(db: LocalDb, workout: Workout): Promise<WorkoutSummary> {
  const wes = (await db.workout_exercises.where("workout_id").equals(workout.id).toArray())
    .filter(alive)
    .sort(byPosition);
  const exercises = await db.exercises.bulkGet(wes.map((w) => w.exercise_id));
  let setCount = 0;
  for (const we of wes) {
    setCount += (await db.sets.where("workout_exercise_id").equals(we.id).toArray()).filter(alive).length;
  }
  return {
    workout,
    exerciseNames: exercises.map((e) => e?.name ?? "Unknown exercise"),
    setCount,
  };
}

export interface WorkoutEntry {
  we: WorkoutExercise;
  exercise: Exercise | undefined;
  sets: SetRow[];
}

export interface WorkoutDetail {
  workout: Workout;
  entries: WorkoutEntry[];
}

export async function workoutDetail(db: LocalDb, workoutId: string): Promise<WorkoutDetail | null> {
  const workout = await db.workouts.get(workoutId);
  if (!alive(workout)) return null;
  const wes = (await db.workout_exercises.where("workout_id").equals(workoutId).toArray())
    .filter(alive)
    .sort(byPosition);
  const exercises = await db.exercises.bulkGet(wes.map((w) => w.exercise_id));
  const entries = await Promise.all(
    wes.map(async (we, i) => ({
      we,
      exercise: exercises[i],
      sets: (await db.sets.where("workout_exercise_id").equals(we.id).toArray()).filter(alive).sort(byPosition),
    })),
  );
  return { workout, entries };
}

/** Sets from the most recent earlier session that included this exercise. */
export async function previousPerformance(
  db: LocalDb,
  exerciseId: string,
  current: Pick<Workout, "id" | "date" | "started_at">,
): Promise<{ workout: Workout; sets: SetRow[]; unit: WeightUnit } | null> {
  const wes = (await db.workout_exercises.where("exercise_id").equals(exerciseId).toArray()).filter(
    (w) => alive(w) && w.workout_id !== current.id,
  );
  if (!wes.length) return null;
  const workouts = await db.workouts.bulkGet(wes.map((w) => w.workout_id));
  const candidates = wes
    .map((we, i) => ({ we, workout: workouts[i] }))
    .filter((c): c is { we: WorkoutExercise; workout: Workout } => alive(c.workout))
    // Only sessions before this one count as "last time".
    .filter((c) => sortWorkouts(c.workout, current as Workout) > 0)
    .sort((a, b) => sortWorkouts(a.workout, b.workout));
  for (const c of candidates) {
    const sets = (await db.sets.where("workout_exercise_id").equals(c.we.id).toArray())
      .filter((s) => alive(s) && (s.weight !== null || s.reps !== null || s.rir !== null))
      .sort(byPosition);
    if (sets.length) return { workout: c.workout, sets, unit: unitOf(c.we) };
  }
  return null;
}

/** Number of times each exercise has been used (for the library list). */
export async function exerciseUsage(db: LocalDb): Promise<Map<string, number>> {
  const wes = (await db.workout_exercises.toArray()).filter(alive);
  const liveWorkouts = new Set((await db.workouts.toArray()).filter(alive).map((w) => w.id));
  const counts = new Map<string, number>();
  for (const we of wes) {
    if (!liveWorkouts.has(we.workout_id)) continue;
    counts.set(we.exercise_id, (counts.get(we.exercise_id) ?? 0) + 1);
  }
  return counts;
}

// ------------------------------------------------------------------ schedules

export interface RoutineDetail {
  routine: Routine;
  items: { item: RoutineExercise; exercise: Exercise | undefined }[];
}

export interface ScheduleDetail {
  schedule: Schedule;
  routines: RoutineDetail[];
}

export async function listSchedules(db: LocalDb): Promise<Schedule[]> {
  const rows = (await db.schedules.toArray()).filter(alive);
  return rows.sort((a, b) => Number(b.is_active) - Number(a.is_active) || b.created_at.localeCompare(a.created_at));
}

/** The schedule shown on the calendar (the most recently activated one). */
export async function activeSchedule(db: LocalDb): Promise<Schedule | null> {
  const rows = (await db.schedules.toArray()).filter((s) => alive(s) && s.is_active);
  rows.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  return rows[0] ?? null;
}

export async function scheduleDetail(db: LocalDb, scheduleId: string): Promise<ScheduleDetail | null> {
  const schedule = await db.schedules.get(scheduleId);
  if (!alive(schedule)) return null;
  const routines = (await db.routines.where("schedule_id").equals(scheduleId).toArray()).filter(alive).sort(byPosition);
  const details = await Promise.all(
    routines.map(async (routine) => {
      const items = (await db.routine_exercises.where("routine_id").equals(routine.id).toArray())
        .filter(alive)
        .sort(byPosition);
      const exercises = await db.exercises.bulkGet(items.map((i) => i.exercise_id));
      return { routine, items: items.map((item, i) => ({ item, exercise: exercises[i] })) };
    }),
  );
  return { schedule, routines: details };
}

export async function activeScheduleDetail(db: LocalDb): Promise<ScheduleDetail | null> {
  const s = await activeSchedule(db);
  return s ? scheduleDetail(db, s.id) : null;
}

/** Routines planned on a calendar day by the given schedule. */
/**
 * The first day a schedule plans anything: the day it was created. (Before
 * 0.4, switching schedules moved start_date to the switch day, so the earlier
 * of start_date and the creation day is used.) Only the current schedule is
 * ever shown, so its planned and missed days appear only while it's chosen.
 */
export function scheduleStartKey(schedule: Pick<Schedule, "start_date" | "created_at">): string {
  const created = toDateKey(new Date(schedule.created_at));
  return created < schedule.start_date ? created : schedule.start_date;
}

export function plannedOn(detail: ScheduleDetail | null | undefined, dateKey: string): RoutineDetail[] {
  if (!detail || dateKey < scheduleStartKey(detail.schedule)) return [];
  const weekday = parseDateKey(dateKey).getDay();
  return detail.routines.filter((r) => r.routine.weekdays.includes(weekday));
}

/** The next day after `fromKey` (within a week) that the schedule plans training. */
export function nextPlanned(
  detail: ScheduleDetail | null | undefined,
  fromKey: string,
): { date: string; routines: RoutineDetail[] } | null {
  if (!detail) return null;
  const d = parseDateKey(fromKey);
  for (let i = 1; i <= 7; i++) {
    d.setDate(d.getDate() + 1);
    const key = toDateKey(d);
    const routines = plannedOn(detail, key);
    if (routines.length) return { date: key, routines };
  }
  return null;
}

/** Most recent completed session started from this schedule workout. */
export async function lastRoutineSession(db: LocalDb, routineId: string): Promise<Workout | null> {
  const rows = (await db.workouts.toArray()).filter((w) => alive(w) && w.routine_id === routineId && !!w.ended_at);
  return rows.sort(sortWorkouts)[0] ?? null;
}

/** Every completed session, newest first. */
export async function pastWorkouts(db: LocalDb): Promise<WorkoutSummary[]> {
  const rows = (await db.workouts.toArray()).filter((w) => alive(w) && !!w.ended_at).sort(sortWorkouts);
  return Promise.all(rows.map((w) => summarize(db, w)));
}
