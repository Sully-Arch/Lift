import type { LocalDb } from "./local-db";
import { byPosition } from "./repo";
import { sortWorkouts } from "./queries";
import { unitOf } from "./types";

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const alive = <T extends { deleted_at: string | null }>(r: T) => !r.deleted_at;

export async function buildJsonExport(db: LocalDb) {
  const [exercises, workouts, wes, sets, schedules, routines, routineItems] = await Promise.all([
    db.exercises.toArray(),
    db.workouts.toArray(),
    db.workout_exercises.toArray(),
    db.sets.toArray(),
    db.schedules.toArray(),
    db.routines.toArray(),
    db.routine_exercises.toArray(),
  ]);
  const exerciseById = new Map(exercises.map((e) => [e.id, e]));
  const setsByWe = new Map<string, typeof sets>();
  for (const s of sets.filter(alive)) {
    const list = setsByWe.get(s.workout_exercise_id) ?? [];
    list.push(s);
    setsByWe.set(s.workout_exercise_id, list);
  }
  const wesByWorkout = new Map<string, typeof wes>();
  for (const we of wes.filter(alive)) {
    const list = wesByWorkout.get(we.workout_id) ?? [];
    list.push(we);
    wesByWorkout.set(we.workout_id, list);
  }

  return {
    app: "Lift",
    version: 1,
    exported_at: new Date().toISOString(),
    exercises: exercises
      .filter(alive)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((e) => ({ id: e.id, name: e.name, notes: e.notes, created_at: e.created_at })),
    schedules: schedules.filter(alive).map((s) => ({
      id: s.id,
      name: s.name,
      active: s.is_active,
      start_date: s.start_date,
      workouts: routines
        .filter((r) => alive(r) && r.schedule_id === s.id)
        .sort(byPosition)
        .map((r) => ({
          id: r.id,
          name: r.name,
          weekdays: r.weekdays.map((d) => WEEKDAY_NAMES[d]),
          exercises: routineItems
            .filter((i) => alive(i) && i.routine_id === r.id)
            .sort(byPosition)
            .map((i) => ({ name: exerciseById.get(i.exercise_id)?.name ?? "Unknown exercise", sets: i.target_sets })),
        })),
    })),
    workouts: workouts
      .filter(alive)
      .sort(sortWorkouts)
      .reverse()
      .map((w) => ({
        id: w.id,
        name: w.name,
        date: w.date,
        started_at: w.started_at,
        ended_at: w.ended_at,
        notes: w.notes,
        exercises: (wesByWorkout.get(w.id) ?? []).sort(byPosition).map((we) => ({
          exercise_id: we.exercise_id,
          name: exerciseById.get(we.exercise_id)?.name ?? "Unknown exercise",
          weight_unit: unitOf(we),
          sets: (setsByWe.get(we.id) ?? []).sort(byPosition).map((s, i) => ({
            set: i + 1,
            weight: s.weight,
            reps: s.reps,
            rir: s.rir,
          })),
        })),
      })),
  };
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  // Quote when needed; neutralise spreadsheet formula injection.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** One row per set — opens cleanly in Excel, Numbers or Google Sheets. */
export async function buildCsvExport(db: LocalDb): Promise<string> {
  const data = await buildJsonExport(db);
  const lines = [["date", "workout", "started_at", "ended_at", "exercise", "set", "weight", "weight_unit", "reps", "rir"].join(",")];
  for (const w of data.workouts) {
    for (const ex of w.exercises) {
      for (const s of ex.sets) {
        lines.push(
          [w.date, w.name, w.started_at, w.ended_at, ex.name, s.set, s.weight, s.weight === null ? null : ex.weight_unit, s.reps, s.rir].map(csvCell).join(","),
        );
      }
    }
  }
  return lines.join("\r\n") + "\r\n";
}

/**
 * Saves a file. On phones the share sheet is used (iOS: "Save to Files",
 * AirDrop, Mail…), elsewhere a normal download.
 */
export async function saveFile(filename: string, content: string, type: string) {
  const file = new File([content], filename, { type });
  const touch = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
  if (touch && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return;
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return; // user closed the sheet
      // Otherwise fall through to a regular download.
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
