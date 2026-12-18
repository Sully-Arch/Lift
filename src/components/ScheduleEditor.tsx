"use client";

import { useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Minus, Plus, Trash2, X } from "lucide-react";
import { useData } from "./Providers";
import { ExercisePicker } from "./ExercisePicker";
import { Button, Card, ConfirmSheet, IconButton, cx } from "./ui";
import { WEEK, WeekdayChips, takenDays, weekdaysLabel } from "./schedule";
import { LIMITS } from "@/lib/repo";
import type { RoutineDetail, ScheduleDetail } from "@/lib/queries";

/**
 * Edit a whole schedule in place: its name, the week at a glance, each
 * workout's days and exercises, adding/removing workouts, and deleting the
 * schedule. Every change saves immediately.
 */
export function ScheduleEditor({ detail, onDeleted }: { detail: ScheduleDetail; onDeleted?: () => void }) {
  const { repo } = useData();
  const [confirmDelete, setConfirmDelete] = useState(false);

  return (
    <div className="space-y-3">
      <ScheduleName detail={detail} />

      {detail.routines.map((r) => (
        <RoutineEditor key={r.routine.id} routine={r} siblings={detail.routines} />
      ))}

      <AddWorkout scheduleId={detail.schedule.id} />

      <button
        type="button"
        onClick={() => setConfirmDelete(true)}
        className="flex h-11 w-full items-center justify-center gap-2 text-[14px] font-medium text-danger"
      >
        <Trash2 size={16} />
        Delete schedule
      </button>

      <ConfirmSheet
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete ${detail.schedule.name}?`}
        body={
          detail.schedule.is_active
            ? "Its planned days leave your calendar. If you have other schedules, the most recent one becomes current. Workouts you already logged are kept."
            : "The schedule and its workouts are deleted. Workouts you already logged are kept."
        }
        confirmLabel="Delete"
        onConfirm={async () => {
          await repo.deleteSchedule(detail.schedule.id);
          onDeleted?.();
        }}
      />
    </div>
  );
}

function ScheduleName({ detail }: { detail: ScheduleDetail }) {
  const { repo } = useData();
  const [name, setName] = useState(detail.schedule.name);
  return (
    <Card>
      <label className="flex items-center gap-3 px-4 py-2.5">
        <span className="w-14 text-[13px] text-muted">Name</span>
        <input
          aria-label="Schedule name"
          value={name}
          maxLength={LIMITS.nameLength}
          onChange={(e) => {
            setName(e.target.value);
            if (e.target.value.trim()) void repo.renameSchedule(detail.schedule.id, e.target.value);
          }}
          onBlur={() => setName(detail.schedule.name)}
          className="h-9 min-w-0 flex-1 bg-transparent font-medium outline-none"
        />
      </label>
    </Card>
  );
}

/** The week at a glance: which workout falls on which day. */
export function WeekGlance({ detail }: { detail: ScheduleDetail }) {
  const byDay = new Map<number, string>();
  for (const r of detail.routines) for (const d of r.routine.weekdays) byDay.set(d, r.routine.name);
  return (
    <Card className="px-3 py-3">
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEK.map((w) => {
          const name = byDay.get(w.day);
          return (
            <div key={w.day} className="min-w-0">
              <p className="text-[11px] font-semibold text-faint">{w.short}</p>
              <div
                className={cx(
                  "mt-1 flex h-14 items-center justify-center rounded-xl px-0.5 text-[10px] leading-tight",
                  name ? "bg-accent text-accent-fg" : "bg-surface-2 text-faint",
                )}
                title={name ?? "Rest"}
              >
                <span className={cx("line-clamp-3 w-full break-words", name && "font-medium")}>{name ?? "Rest"}</span>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function RoutineEditor({ routine, siblings }: { routine: RoutineDetail; siblings: RoutineDetail[] }) {
  const { repo } = useData();
  const [name, setName] = useState(routine.routine.name);
  const [picking, setPicking] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 pt-2 pr-2 pl-4">
        <input
          aria-label="Workout name"
          value={name}
          maxLength={LIMITS.nameLength}
          onChange={(e) => {
            setName(e.target.value);
            if (e.target.value.trim()) void repo.renameRoutine(routine.routine.id, e.target.value);
          }}
          onBlur={() => setName(routine.routine.name)}
          className="h-10 min-w-0 flex-1 bg-transparent text-[16px] font-semibold outline-none"
        />
        <span className="shrink-0 text-[12px] text-faint">{weekdaysLabel(routine.routine.weekdays)}</span>
        <IconButton label={`Remove ${routine.routine.name}`} onClick={() => setConfirmRemove(true)} className="text-faint">
          <X size={17} />
        </IconButton>
      </div>

      <div className="px-4 pt-1 pb-3">
        <WeekdayChips
          label={`Days for ${routine.routine.name}`}
          selected={routine.routine.weekdays}
          taken={takenDays(siblings, routine.routine.id)}
          onToggle={(day) => repo.toggleRoutineWeekday(routine.routine.id, day)}
        />
      </div>

      <RoutineExercises routine={routine} />

      <button
        type="button"
        onClick={() => setPicking(true)}
        className="flex h-11 w-full items-center justify-center gap-1.5 border-t border-line text-[14px] font-medium text-muted active:bg-surface-2"
      >
        <Plus size={16} />
        Add exercise
      </button>

      <ExercisePicker
        open={picking}
        onClose={() => setPicking(false)}
        title={`Add to ${routine.routine.name}`}
        addedLabel="Added"
        excludeIds={routine.items.map((i) => i.item.exercise_id)}
        onPick={async (exercise) => {
          await repo.addRoutineExercise(routine.routine.id, exercise.id);
        }}
      />
      <ConfirmSheet
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        title={`Remove ${routine.routine.name}?`}
        body="It's removed from this schedule and its days. Workouts you already logged are kept."
        confirmLabel="Remove"
        onConfirm={() => repo.deleteRoutine(routine.routine.id)}
      />
    </Card>
  );
}

/** Exercise rows of a schedule workout: reorder, sets stepper, remove. */
export function RoutineExercises({ routine }: { routine: RoutineDetail }) {
  const { repo } = useData();
  if (routine.items.length === 0) {
    return <p className="border-t border-line px-4 py-3 text-[14px] text-faint">No exercises yet.</p>;
  }
  return (
    <div className="divide-y divide-line border-t border-line">
      {routine.items.map(({ item, exercise }, i) => (
        <div key={item.id} className="flex items-center gap-1 py-1.5 pr-2 pl-4">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px]">{exercise?.name ?? "Unknown exercise"}</p>
            <div className="mt-0.5 flex items-center gap-1 text-faint">
              <button
                type="button"
                aria-label={`Move ${exercise?.name ?? "exercise"} up`}
                disabled={i === 0}
                onClick={() => repo.moveRoutineExercise(item.id, -1)}
                className="rounded p-0.5 disabled:opacity-30"
              >
                <ArrowUp size={14} />
              </button>
              <button
                type="button"
                aria-label={`Move ${exercise?.name ?? "exercise"} down`}
                disabled={i === routine.items.length - 1}
                onClick={() => repo.moveRoutineExercise(item.id, 1)}
                className="rounded p-0.5 disabled:opacity-30"
              >
                <ArrowDown size={14} />
              </button>
            </div>
          </div>
          <div className="flex items-center rounded-full bg-surface-2">
            <IconButton
              label="Fewer sets"
              className="size-8"
              disabled={item.target_sets <= 1}
              onClick={() => repo.setTargetSets(item.id, item.target_sets - 1)}
            >
              <Minus size={15} />
            </IconButton>
            <span className="tabular w-12 text-center text-[14px] font-medium" aria-live="polite">
              {item.target_sets} {item.target_sets === 1 ? "set" : "sets"}
            </span>
            <IconButton
              label="More sets"
              className="size-8"
              disabled={item.target_sets >= LIMITS.maxTargetSets}
              onClick={() => repo.setTargetSets(item.id, item.target_sets + 1)}
            >
              <Plus size={15} />
            </IconButton>
          </div>
          <IconButton
            label={`Remove ${exercise?.name ?? "exercise"}`}
            onClick={() => repo.removeRoutineExercise(item.id)}
            className="text-faint"
          >
            <X size={17} />
          </IconButton>
        </div>
      ))}
    </div>
  );
}

function AddWorkout({ scheduleId }: { scheduleId: string }) {
  const { repo } = useData();
  const [name, setName] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await repo.addRoutine(scheduleId, name);
    setName("");
  }
  return (
    <form onSubmit={submit} className="flex gap-2">
      <input
        aria-label="New workout name"
        placeholder="Add a workout, e.g. Upper day B"
        value={name}
        maxLength={LIMITS.nameLength}
        enterKeyHint="done"
        onChange={(e) => setName(e.target.value)}
        className="h-12 min-w-0 flex-1 rounded-xl bg-surface px-3.5 outline-none placeholder:text-faint"
      />
      <Button type="submit" variant="secondary" size="lg" disabled={!name.trim()} aria-label="Add workout">
        <Plus size={18} />
      </Button>
    </form>
  );
}
