"use client";

import { cx } from "./ui";

/** Monday-first display order; values are JS weekdays (0 = Sunday). */
export const WEEK = [
  { day: 1, short: "M", label: "Mon" },
  { day: 2, short: "T", label: "Tue" },
  { day: 3, short: "W", label: "Wed" },
  { day: 4, short: "T", label: "Thu" },
  { day: 5, short: "F", label: "Fri" },
  { day: 6, short: "S", label: "Sat" },
  { day: 0, short: "S", label: "Sun" },
] as const;

export function weekdaysLabel(days: number[]): string {
  if (days.length === 0) return "No days yet";
  if (days.length === 7) return "Every day";
  return WEEK.filter((w) => days.includes(w.day))
    .map((w) => w.label)
    .join(" · ");
}

/**
 * Weekday picker for one workout. Days another workout in the same schedule
 * already uses are shown crossed out and can't be picked (no overlapping days).
 */
export function WeekdayChips({
  selected,
  onToggle,
  label,
  taken,
}: {
  selected: number[];
  onToggle: (day: number) => void;
  label: string;
  /** weekday → name of the workout that already has it */
  taken?: Map<number, string>;
}) {
  return (
    <div className="grid grid-cols-7 gap-1.5" role="group" aria-label={label}>
      {WEEK.map((w) => {
        const on = selected.includes(w.day);
        const usedBy = on ? undefined : taken?.get(w.day);
        return (
          <button
            key={w.day}
            type="button"
            aria-pressed={on}
            disabled={!!usedBy}
            title={usedBy ? `${w.label} is ${usedBy}` : undefined}
            aria-label={`${w.label}${on ? ", selected" : usedBy ? `, used by ${usedBy}` : ""}`}
            onClick={() => onToggle(w.day)}
            className={cx(
              "flex h-10 items-center justify-center rounded-full text-[14px] font-semibold transition-colors",
              on
                ? "bg-accent text-accent-fg"
                : usedBy
                  ? "bg-surface-2 text-faint line-through opacity-50"
                  : "bg-surface-2 text-muted active:bg-line",
            )}
          >
            {w.short}
          </button>
        );
      })}
    </div>
  );
}

/** Days used by the other workouts of a schedule, for WeekdayChips' `taken`. */
export function takenDays(
  routines: { routine: { id: string; name: string; weekdays: number[] } }[],
  exceptRoutineId: string,
): Map<number, string> {
  const map = new Map<number, string>();
  for (const { routine } of routines) {
    if (routine.id === exceptRoutineId) continue;
    for (const d of routine.weekdays) map.set(d, routine.name);
  }
  return map;
}

/** Suggested workout names for well-known splits, used to speed up setup. */
export function suggestRoutines(scheduleName: string): string[] {
  const n = scheduleName.toLowerCase();
  if (/upper|lower/.test(n)) return ["Upper day A", "Lower day A", "Upper day B", "Lower day B"];
  if (/push|pull|leg|ppl/.test(n)) return ["Push", "Pull", "Legs"];
  if (/full/.test(n)) return ["Full body A", "Full body B", "Full body C"];
  if (/bro|split/.test(n)) return ["Chest", "Back", "Legs", "Shoulders", "Arms"];
  return ["Day A", "Day B", "Day C"];
}

export const SCHEDULE_SUGGESTIONS = ["Upper Lower", "Push Pull Legs", "Full Body"];
