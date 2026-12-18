"use client";

import { Suspense, useState, type FormEvent, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowDown, ArrowUp, ChevronLeft, Minus, Plus, Trash2, X } from "lucide-react";
import { useData } from "@/components/Providers";
import { ExercisePicker } from "@/components/ExercisePicker";
import { Button, Card, ConfirmSheet, IconButton, PageHeader, TextField, cx } from "@/components/ui";
import {
  SCHEDULE_SUGGESTIONS,
  WeekdayChips,
  takenDays,
  suggestRoutines,
  weekdaysLabel,
} from "@/components/schedule";
import { scheduleDetail, type RoutineDetail, type ScheduleDetail } from "@/lib/queries";
import { LIMITS } from "@/lib/repo";

/**
 * Guided setup, also used to adjust an existing schedule:
 *   name → workouts → exercises (one step per workout) → training days → review
 * Every change is saved immediately; the schedule shows on the calendar once
 * it's the current schedule (your first one, or the one you switch to).
 */
export default function ScheduleSetupPage() {
  return (
    <Suspense>
      <Setup />
    </Suspense>
  );
}

type Step = "name" | "workouts" | `ex:${string}` | "days" | "review";

function stepsFor(detail: ScheduleDetail | null): Step[] {
  return [
    "name",
    "workouts",
    ...(detail?.routines ?? []).map((r) => `ex:${r.routine.id}` as Step),
    "days",
    "review",
  ];
}

function Setup() {
  const { db } = useData();
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get("id");
  const requested = (params.get("step") ?? "name") as Step;

  const detail = useLiveQuery(async () => (id ? await scheduleDetail(db, id) : null), [db, id]);
  if (detail === undefined) return null;
  if (id && !detail) {
    return (
      <>
        <PageHeader title="Schedule" left={<Back onClick={() => router.replace("/schedule")} />} />
        <p className="px-4 py-10 text-center text-sm text-muted">This schedule no longer exists.</p>
      </>
    );
  }

  const steps = stepsFor(detail);
  // A workout step for a workout that was just deleted falls back to the list.
  const step: Step = !id ? "name" : steps.includes(requested) ? requested : "workouts";
  const index = steps.indexOf(step);

  const go = (target: Step | "exit", scheduleId = id) => {
    if (target === "exit") router.replace("/schedule");
    else router.replace(`/schedule/setup?id=${scheduleId}&step=${encodeURIComponent(target)}`);
  };
  const next = () => go(steps[index + 1] ?? "exit");
  const back = () => go(index > 0 ? steps[index - 1] : "exit");

  const shell = (title: string, children: ReactNode, right?: ReactNode) => (
    <>
      <PageHeader
        title={title}
        subtitle={`Step ${index + 1} of ${steps.length}`}
        left={<Back onClick={back} />}
        right={right}
      />
      <div className="mx-auto max-w-xl px-4">
        <div className="h-0.5 overflow-hidden rounded-full bg-line" aria-hidden>
          <div className="h-full bg-fg transition-all" style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
        </div>
      </div>
      <main className="mx-auto max-w-xl px-4 pt-5">{children}</main>
    </>
  );

  if (step === "name") {
    return shell("Name your schedule", <NameStep key={detail?.schedule.id ?? "new"} detail={detail} onDone={(sid) => go("workouts", sid)} />);
  }
  if (!detail) return null;
  if (step === "workouts") return shell("Workouts", <WorkoutsStep detail={detail} onNext={next} />);
  if (step.startsWith("ex:")) {
    const r = detail.routines.find((x) => `ex:${x.routine.id}` === step)!;
    return shell(r.routine.name, <ExercisesStep routine={r} onNext={next} />);
  }
  if (step === "days") return shell("Training days", <DaysStep detail={detail} onNext={next} />);
  return shell("Review", <ReviewStep detail={detail} onEdit={go} />, <DeleteSchedule detail={detail} />);
}

function Back({ onClick }: { onClick: () => void }) {
  return (
    <IconButton label="Back" className="-ml-2 text-fg" onClick={onClick}>
      <ChevronLeft size={24} />
    </IconButton>
  );
}

function Intro({ children }: { children: ReactNode }) {
  return <p className="mb-5 text-[15px] text-muted">{children}</p>;
}

/** Primary action pinned above the tab bar. */
function Footer({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4rem)] -mx-4 mt-6 bg-bg/92 px-4 py-3 backdrop-blur-md">
      {children}
    </div>
  );
}

// ---------------------------------------------------------------- 1. name

function NameStep({ detail, onDone }: { detail: ScheduleDetail | null; onDone: (id: string) => void }) {
  const { repo } = useData();
  const [name, setName] = useState(detail?.schedule.name ?? "");
  const [busy, setBusy] = useState(false);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      if (detail) {
        if (name.trim() !== detail.schedule.name) await repo.renameSchedule(detail.schedule.id, name);
        onDone(detail.schedule.id);
      } else {
        const s = await repo.createSchedule(name);
        onDone(s.id);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <Intro>A schedule is your training split. It holds your workouts and the days you train.</Intro>
      <TextField
        label="Schedule name"
        autoFocus={!detail}
        required
        maxLength={LIMITS.nameLength}
        placeholder="e.g. Upper Lower"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="mt-3 flex flex-wrap gap-2">
        {SCHEDULE_SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setName(s)}
            className="rounded-full bg-surface px-3 py-1.5 text-[13px] text-muted active:bg-surface-2"
          >
            {s}
          </button>
        ))}
      </div>
      <Footer>
        <Button type="submit" size="lg" className="w-full" disabled={!name.trim() || busy}>
          Continue
        </Button>
      </Footer>
    </form>
  );
}

// ------------------------------------------------------------ 2. workouts

function WorkoutsStep({ detail, onNext }: { detail: ScheduleDetail; onNext: () => void }) {
  const { repo } = useData();
  const [name, setName] = useState("");
  const [removing, setRemoving] = useState<RoutineDetail | null>(null);
  const existing = detail.routines.map((r) => r.routine.name.toLowerCase());
  const suggestions = suggestRoutines(detail.schedule.name).filter((s) => !existing.includes(s.toLowerCase()));

  async function add(value: string) {
    const clean = value.trim();
    if (!clean) return;
    await repo.addRoutine(detail.schedule.id, clean);
    setName("");
  }

  return (
    <>
      <Intro>
        Add the workouts in <span className="font-medium text-fg">{detail.schedule.name}</span>, like
        &ldquo;Upper day A&rdquo;. You&apos;ll add exercises to each one next.
      </Intro>

      {detail.routines.length > 0 && (
        <Card className="mb-3 divide-y divide-line">
          {detail.routines.map((r) => (
            <RoutineNameRow key={r.routine.id} detail={r} onRemove={() => setRemoving(r)} />
          ))}
        </Card>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void add(name);
        }}
        className="flex gap-2"
      >
        <input
          aria-label="New workout name"
          placeholder={detail.routines.length ? "Add another workout" : "e.g. Upper day A"}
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

      {suggestions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => void add(s)}
              className="flex items-center gap-1 rounded-full bg-surface px-3 py-1.5 text-[13px] text-muted active:bg-surface-2"
            >
              <Plus size={13} />
              {s}
            </button>
          ))}
        </div>
      )}

      <Footer>
        <Button size="lg" className="w-full" disabled={detail.routines.length === 0} onClick={onNext}>
          Continue
        </Button>
      </Footer>

      <ConfirmSheet
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={`Remove ${removing?.routine.name ?? "workout"}?`}
        body="It will be removed from this schedule and its planned days. Workouts you already logged are kept."
        confirmLabel="Remove"
        onConfirm={() => (removing ? repo.deleteRoutine(removing.routine.id) : undefined)}
      />
    </>
  );
}

function RoutineNameRow({ detail, onRemove }: { detail: RoutineDetail; onRemove: () => void }) {
  const { repo } = useData();
  const [name, setName] = useState(detail.routine.name);
  return (
    <div className="flex items-center gap-2 py-1 pr-2 pl-4">
      <input
        aria-label="Workout name"
        value={name}
        maxLength={LIMITS.nameLength}
        onChange={(e) => {
          setName(e.target.value);
          if (e.target.value.trim()) void repo.renameRoutine(detail.routine.id, e.target.value);
        }}
        onBlur={() => setName(detail.routine.name)}
        className="h-11 min-w-0 flex-1 bg-transparent text-[16px] font-medium outline-none"
      />
      <span className="text-[12px] text-faint">
        {detail.items.length} {detail.items.length === 1 ? "exercise" : "exercises"}
      </span>
      <IconButton label={`Remove ${detail.routine.name}`} onClick={onRemove} className="text-faint">
        <X size={17} />
      </IconButton>
    </div>
  );
}

// ----------------------------------------------------------- 3. exercises

function ExercisesStep({ routine, onNext }: { routine: RoutineDetail; onNext: () => void }) {
  const { repo } = useData();
  const [picking, setPicking] = useState(false);

  return (
    <>
      <Intro>
        Add the exercises for <span className="font-medium text-fg">{routine.routine.name}</span> in the order
        you do them, and how many sets of each.
      </Intro>

      {routine.items.length > 0 && (
        <Card className="mb-3 divide-y divide-line">
          {routine.items.map(({ item, exercise }, i) => (
            <div key={item.id} className="flex items-center gap-1 py-1.5 pr-2 pl-4">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[16px]">{exercise?.name ?? "Unknown exercise"}</p>
                <div className="mt-0.5 flex items-center gap-1 text-faint">
                  <button
                    type="button"
                    aria-label="Move up"
                    disabled={i === 0}
                    onClick={() => repo.moveRoutineExercise(item.id, -1)}
                    className="rounded p-0.5 disabled:opacity-30"
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label="Move down"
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
        </Card>
      )}

      <Button variant="secondary" size="lg" className="w-full" onClick={() => setPicking(true)}>
        <Plus size={18} />
        Add exercise
      </Button>

      <Footer>
        <Button size="lg" className="w-full" disabled={routine.items.length === 0} onClick={onNext}>
          Continue
        </Button>
      </Footer>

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
    </>
  );
}

// ---------------------------------------------------------------- 4. days

function DaysStep({ detail, onNext }: { detail: ScheduleDetail; onNext: () => void }) {
  const { repo } = useData();
  const trainingDays = new Set(detail.routines.flatMap((r) => r.routine.weekdays));

  return (
    <>
      <Intro>
        Pick the days of the week you&apos;ll do each workout. Each day can only have one workout; days already
        taken are crossed out.
      </Intro>
      <div className="space-y-3">
        {detail.routines.map((r) => (
          <Card key={r.routine.id} className="px-4 pt-3.5 pb-4">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h3 className="truncate text-[16px] font-semibold">{r.routine.name}</h3>
              <span className="shrink-0 text-[12px] text-faint">{weekdaysLabel(r.routine.weekdays)}</span>
            </div>
            <WeekdayChips
              label={`Days for ${r.routine.name}`}
              selected={r.routine.weekdays}
              taken={takenDays(detail.routines, r.routine.id)}
              onToggle={(day) => repo.toggleRoutineWeekday(r.routine.id, day)}
            />
          </Card>
        ))}
      </div>
      <p className="mt-4 px-1 text-[13px] text-muted">
        {trainingDays.size === 0
          ? "No training days picked yet."
          : `Training ${trainingDays.size} ${trainingDays.size === 1 ? "day" : "days"} a week.`}
      </p>
      <Footer>
        <Button size="lg" className="w-full" disabled={trainingDays.size === 0} onClick={onNext}>
          Continue
        </Button>
      </Footer>
    </>
  );
}

// -------------------------------------------------------------- 5. review

function ReviewStep({ detail, onEdit }: { detail: ScheduleDetail; onEdit: (step: Step | "exit") => void }) {
  const active = detail.schedule.is_active;

  return (
    <>
      <Intro>
        {active
          ? "All set. This is your current schedule, so its training days are on your calendar."
          : "All set. It's saved under Other schedules; switch to it from the Schedule tab whenever you like."}
      </Intro>
      <Card className="mb-3 flex items-center justify-between px-4 py-3.5">
        <div className="min-w-0">
          <p className="text-[13px] text-muted">Schedule</p>
          <p className="truncate text-[17px] font-semibold">{detail.schedule.name}</p>
        </div>
        <Button variant="ghost" size="sm" className="text-muted" onClick={() => onEdit("name")}>
          Rename
        </Button>
      </Card>

      <div className="space-y-3">
        {detail.routines.map((r) => (
          <Card key={r.routine.id} className="overflow-hidden">
            <button
              type="button"
              onClick={() => onEdit(`ex:${r.routine.id}`)}
              className="block w-full px-4 py-3.5 text-left active:bg-surface-2"
            >
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="truncate text-[16px] font-semibold">{r.routine.name}</h3>
                <span className={cx("shrink-0 text-[12px]", r.routine.weekdays.length ? "text-muted" : "text-danger")}>
                  {weekdaysLabel(r.routine.weekdays)}
                </span>
              </div>
              {r.items.length ? (
                <ul className="mt-1.5 space-y-0.5 text-[14px] text-muted">
                  {r.items.map(({ item, exercise }) => (
                    <li key={item.id} className="flex justify-between gap-2">
                      <span className="truncate">{exercise?.name ?? "Unknown exercise"}</span>
                      <span className="tabular shrink-0 text-faint">
                        {item.target_sets} {item.target_sets === 1 ? "set" : "sets"}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-[14px] text-faint">No exercises yet. Tap to add.</p>
              )}
            </button>
          </Card>
        ))}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => onEdit("workouts")}>
          Edit workouts
        </Button>
        <Button variant="secondary" onClick={() => onEdit("days")}>
          Change days
        </Button>
      </div>

      <Footer>
        <Button size="lg" className="w-full" onClick={() => onEdit("exit")}>
          Done
        </Button>
      </Footer>
    </>
  );
}

function DeleteSchedule({ detail }: { detail: ScheduleDetail }) {
  const { repo } = useData();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton label="Delete schedule" onClick={() => setOpen(true)}>
        <Trash2 size={19} />
      </IconButton>
      <ConfirmSheet
        open={open}
        onClose={() => setOpen(false)}
        title={`Delete ${detail.schedule.name}?`}
        body="The schedule and its planned days are removed from your calendar. Workouts you already logged are kept."
        confirmLabel="Delete"
        onConfirm={async () => {
          await repo.deleteSchedule(detail.schedule.id);
          router.replace("/schedule");
        }}
      />
    </>
  );
}
