"use client";

import { usePref } from "@/lib/prefs";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { ChevronRight, CircleCheck, Coffee, Flag, MoreHorizontal, Play, Settings, Timer, Trash2 } from "lucide-react";
import { useData } from "@/components/Providers";
import { WorkoutStepper } from "@/components/WorkoutEditor";
import { SyncBadge } from "@/components/SyncBadge";
import { Button, Card, ConfirmSheet, IconButton, PageHeader, Sheet } from "@/components/ui";
import {
  activeScheduleDetail,
  activeWorkout,
  lastRoutineSession,
  nextPlanned,
  plannedOn,
  workoutDetail,
  workoutsBetween,
  type RoutineDetail,
} from "@/lib/queries";
import { weekdaysLabel } from "@/components/schedule";
import { formatDuration, formatLongDate, formatShortDate, parseDateKey, todayKey } from "@/lib/dates";
import type { SetRow, Workout } from "@/lib/types";

export default function WorkoutPage() {
  const { db } = useData();
  const active = useLiveQuery(() => activeWorkout(db), [db]);

  if (active === undefined) return null;
  return active ? <ActiveWorkout workout={active} /> : <StartScreen />;
}

function StartScreen() {
  const { db, repo } = useData();
  const today = todayKey();
  const plan = useLiveQuery(() => activeScheduleDetail(db), [db]);
  // Planned workouts already completed today, and when each was last done.
  const history = useLiveQuery(async () => {
    const todays = (await workoutsBetween(db, today, today)).filter((w) => w.ended_at);
    const last = new Map<string, Workout | null>();
    for (const r of plan?.routines ?? []) last.set(r.routine.id, await lastRoutineSession(db, r.routine.id));
    return { todays, last };
  }, [db, today, plan]);
  const [starting, setStarting] = useState(false);
  const hideOthersWhenDone = usePref("hideOthersWhenDone");

  if (plan === undefined || history === undefined) return null;

  const planned = plannedOn(plan, today);
  const doneToday = (id: string) => history.todays.find((w) => w.routine_id === id) ?? null;
  const toDo = planned.filter((r) => !doneToday(r.routine.id));
  const finished = planned.filter((r) => doneToday(r.routine.id));
  const others = plan ? plan.routines.filter((r) => !planned.includes(r)) : [];
  // Today's plan is finished: optionally (Settings → Workout) stop offering more workouts.
  const allDone = finished.length > 0 && toDo.length === 0;
  const upcoming = toDo.length === 0 ? nextPlanned(plan, today) : null;

  async function start(routineId: string) {
    setStarting(true);
    try {
      await repo.startWorkout({ routineId });
      window.scrollTo({ top: 0 });
    } finally {
      setStarting(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Workout"
        subtitle={formatLongDate(today)}
        right={
          <>
            <SyncBadge />
            <Link href="/settings" aria-label="Settings" className="inline-flex size-9 items-center justify-center rounded-full text-muted active:bg-surface-2">
              <Settings size={20} />
            </Link>
          </>
        }
      />
      <main className="mx-auto max-w-xl space-y-6 px-4 pt-2">
        {toDo.map((r) => (
          <Welcome
            key={r.routine.id}
            routine={r}
            scheduleName={plan!.schedule.name}
            last={history.last.get(r.routine.id) ?? null}
            busy={starting}
            onStart={() => start(r.routine.id)}
          />
        ))}

        {finished.map((r) => {
          const w = doneToday(r.routine.id)!;
          return (
            <Card key={r.routine.id} className="px-5 py-5">
              <div className="flex items-center gap-2 text-[13px] font-medium text-success">
                <CircleCheck size={16} /> Done for today
              </div>
              <p className="mt-1 text-[26px] leading-tight font-bold tracking-tight uppercase">{r.routine.name}</p>
              <p className="mt-1 text-[15px] text-muted">
                Finished in {minutesBetween(w.started_at, w.ended_at!)} min. Great work. Recover well.
              </p>
              <Link
                href={`/session?id=${w.id}`}
                className="mt-4 inline-flex h-10 items-center gap-1 rounded-xl bg-surface-2 px-4 text-[14px] font-medium"
              >
                View workout <ChevronRight size={15} />
              </Link>
            </Card>
          );
        })}

        {toDo.length === 0 && finished.length === 0 && (
          <Card className="flex flex-col items-center px-6 py-10 text-center">
            <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-surface-2 text-muted">
              <Coffee size={22} />
            </div>
            <p className="text-[17px] font-semibold">You have no workout for today.</p>
            <p className="mt-1 mb-6 text-sm text-muted">
              {upcoming
                ? `Rest and recover. Next up: ${upcoming.routines.map((r) => r.routine.name).join(" & ")} on ${weekdayName(upcoming.date)}.`
                : plan
                  ? "Rest and recover. You can still start any workout below."
                  : "Create a schedule to plan your workouts."}
            </p>
            {!plan && (
              <Link
                href="/schedule/setup"
                className="inline-flex h-12 w-full max-w-xs items-center justify-center rounded-xl bg-accent px-5 text-[16px] font-semibold text-accent-fg active:opacity-85"
              >
                Create schedule
              </Link>
            )}
          </Card>
        )}

        {!(hideOthersWhenDone && allDone) && (others.length > 0 || finished.length > 0) && (
          <section>
            <h2 className="mb-2 px-1 text-[13px] font-semibold tracking-wide text-faint uppercase">
              {planned.length ? "Other workouts" : "Start a workout"}
            </h2>
            <Card className="divide-y divide-line">
              {[...finished, ...others].map((r) => (
                <button
                  key={r.routine.id}
                  type="button"
                  disabled={starting}
                  onClick={() => start(r.routine.id)}
                  className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-surface-2 disabled:opacity-60"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[16px]">{r.routine.name}</p>
                    <p className="truncate text-[13px] text-faint">
                      {weekdaysLabel(r.routine.weekdays)} · {r.items.length}{" "}
                      {r.items.length === 1 ? "exercise" : "exercises"}
                    </p>
                  </div>
                  <Play size={16} className="shrink-0 text-muted" />
                </button>
              ))}
            </Card>
          </section>
        )}

      </main>
    </>
  );
}

const CLOSERS = [
  "Let's get to work.",
  "One set at a time.",
  "Make today count.",
  "Focus on every rep.",
  "Strong and steady wins.",
  "Show up, log it, get better.",
  "Leave nothing in the tank you'll miss.",
];

/** Welcome card for a workout planned today: greeting, the day's name, and a short brief. */
function Welcome({
  routine,
  scheduleName,
  last,
  busy,
  onStart,
}: {
  routine: RoutineDetail;
  scheduleName: string;
  last: Workout | null;
  busy: boolean;
  onStart: () => void;
}) {
  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 5 ? "Late session" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const exercises = routine.items.length;
  const sets = routine.items.reduce((n, i) => n + i.item.target_sets, 0);
  const dayOfYear = Math.floor((now.getTime() - new Date(now.getFullYear(), 0, 0).getTime()) / 86_400_000);
  const closer = CLOSERS[dayOfYear % CLOSERS.length];

  const brief =
    exercises > 0
      ? `It's ${weekdayName(todayKey())} and today is ${routine.routine.name}: ${exercises} ${exercises === 1 ? "exercise" : "exercises"}, ${sets} ${sets === 1 ? "set" : "sets"}.`
      : `It's ${weekdayName(todayKey())} and today is ${routine.routine.name}. Add exercises as you go.`;
  const lastLine = last
    ? `Last time: ${formatShortDate(last.date)}, ${minutesBetween(last.started_at, last.ended_at!)} min.`
    : "First time doing this one. Set the bar.";

  return (
    <Card className="px-5 pt-5 pb-5">
      <p className="text-[13px] font-medium text-muted">
        {greeting} · {scheduleName}
      </p>
      <p className="mt-1 text-[30px] leading-[1.1] font-bold tracking-tight uppercase">{routine.routine.name}</p>
      <p className="mt-2 text-[15px] leading-snug text-muted">
        {brief} {lastLine} {closer}
      </p>
      {exercises > 0 && (
        <ol className="mt-4 mb-5 space-y-1 border-t border-line pt-3 text-[14px]">
          {routine.items.map(({ item, exercise }, i) => (
            <li key={item.id} className="flex justify-between gap-3">
              <span className="truncate">
                <span className="tabular mr-2 text-faint">{i + 1}</span>
                {exercise?.name ?? "Unknown exercise"}
              </span>
              <span className="tabular shrink-0 text-faint">
                {item.target_sets} {item.target_sets === 1 ? "set" : "sets"}
              </span>
            </li>
          ))}
        </ol>
      )}
      <Button size="lg" className={exercises > 0 ? "w-full" : "mt-5 w-full"} disabled={busy} onClick={onStart}>
        <Play size={17} />
        Start workout
      </Button>
    </Card>
  );
}

function endSummary(sets: number, exercises: number) {
  const parts = [
    sets ? `${sets} empty ${sets === 1 ? "set" : "sets"}` : null,
    exercises ? `${exercises} skipped ${exercises === 1 ? "exercise" : "exercises"}` : null,
  ].filter(Boolean);
  return parts.length ? `${parts.join(" and ")} will be removed.` : "";
}

function weekdayName(key: string) {
  return parseDateKey(key).toLocaleDateString(undefined, { weekday: "long" });
}

function minutesBetween(from: string, to: string) {
  return Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 60_000));
}

function ActiveWorkout({ workout }: { workout: Workout }) {
  const { db, repo } = useData();
  const [menu, setMenu] = useState(false);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [name, setName] = useState(workout.name);

  // What "End workout" tidies away: blank sets, and exercises with nothing logged.
  const cleanup = useLiveQuery(async () => {
    const d = await workoutDetail(db, workout.id);
    const blank = (s: SetRow) => s.weight === null && s.reps === null && s.rir === null;
    const entries = d?.entries ?? [];
    return {
      skipped: entries.filter((e) => e.sets.every(blank)).map((e) => e.we.id),
      emptySets: entries.filter((e) => !e.sets.every(blank)).flatMap((e) => e.sets.filter(blank)),
    };
  }, [db, workout.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reflect renames from other devices
    if (document.activeElement?.id !== "workout-name") setName(workout.name);
  }, [workout.name]);

  async function finish() {
    for (const s of cleanup?.emptySets ?? []) await repo.deleteSet(s.id);
    for (const id of cleanup?.skipped ?? []) await repo.removeWorkoutExercise(id);
    await repo.finishWorkout(workout.id);
  }

  return (
    <>
      <PageHeader
        title={
          <input
            id="workout-name"
            aria-label="Workout name"
            value={name}
            maxLength={120}
            onChange={(e) => {
              setName(e.target.value);
              void repo.updateWorkout(workout.id, { name: e.target.value });
            }}
            onBlur={() => setName(workout.name)}
            className="w-full bg-transparent text-[22px] font-semibold tracking-tight outline-none"
          />
        }
        right={
          <>
            <SyncBadge />
            <span
              className="tabular inline-flex h-8 items-center gap-1.5 rounded-full bg-surface px-3 text-[15px] font-semibold"
              aria-label="Workout time"
            >
              <Timer size={15} className="text-muted" />
              <Elapsed since={workout.started_at} />
            </span>
            <IconButton label="Workout options" onClick={() => setMenu(true)}>
              <MoreHorizontal size={20} />
            </IconButton>
          </>
        }
      />
      <main className="mx-auto max-w-xl px-4 pt-2">
        <WorkoutStepper workoutId={workout.id} onEnd={() => setConfirmFinish(true)} />
      </main>

      <Sheet open={menu} onClose={() => setMenu(false)} title="Workout">
        <div className="p-2">
          <Link
            href="/settings"
            className="flex h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-[16px] active:bg-surface-2"
          >
            <Settings size={18} className="text-muted" />
            Settings
          </Link>
          <button
            type="button"
            onClick={() => {
              setMenu(false);
              setConfirmFinish(true);
            }}
            className="flex h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-[16px] active:bg-surface-2"
          >
            <Flag size={18} className="text-muted" />
            End workout now
          </button>
          <button
            type="button"
            onClick={() => {
              setMenu(false);
              setConfirmDiscard(true);
            }}
            className="flex h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-[16px] text-danger active:bg-surface-2"
          >
            <Trash2 size={18} />
            Discard workout
          </button>
        </div>
      </Sheet>

      <ConfirmSheet
        open={confirmFinish}
        onClose={() => setConfirmFinish(false)}
        title="End workout?"
        body={
          [endSummary(cleanup?.emptySets.length ?? 0, cleanup?.skipped.length ?? 0), "It's saved to Past workouts with its time, and you can still edit it later."]
            .filter(Boolean)
            .join(" ")
        }
        confirmLabel="End workout"
        tone="primary"
        onConfirm={finish}
      />
      <ConfirmSheet
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        title="Discard workout?"
        body="This workout and all its sets will be deleted on all your devices."
        confirmLabel="Discard"
        onConfirm={() => repo.deleteWorkout(workout.id)}
      />
    </>
  );
}

function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="tabular">{formatDuration(now - Date.parse(since))}</span>;
}
