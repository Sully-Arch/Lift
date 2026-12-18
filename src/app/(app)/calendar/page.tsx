"use client";

import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { ChevronLeft, ChevronRight, CircleCheck, Coffee, Play } from "lucide-react";
import { useData } from "@/components/Providers";
import { Button, Card, IconButton, PageHeader, cx } from "@/components/ui";
import { WorkoutSummaryRow } from "@/components/WorkoutSummaryRow";
import { activeScheduleDetail, activeWorkout, plannedOn, summarize, workoutsBetween } from "@/lib/queries";
import { formatLongDate, isDateKey, monthGrid, parseDateKey, todayKey } from "@/lib/dates";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

/**
 * How a day looks on the calendar.
 * Today: black (rest day), half green/half black (worked out), half red/half
 * black (planned, not done yet). Past days: green (worked out), red (planned
 * but missed). Future planned days: an outline.
 */
type Tone = "plain" | "upcoming" | "green" | "red" | "today-rest" | "today-done" | "today-due";

function dayTone({ isToday, isPast, done, planned }: { isToday: boolean; isPast: boolean; done: boolean; planned: boolean }): Tone {
  if (isToday) return done ? "today-done" : planned ? "today-due" : "today-rest";
  if (isPast) return done ? "green" : planned ? "red" : "plain";
  return planned ? "upcoming" : "plain";
}

const TONE_CLASS: Record<Tone, string> = {
  plain: "text-fg",
  upcoming: "text-fg",
  green: "cal-green",
  red: "cal-red",
  "today-rest": "cal-black",
  "today-done": "cal-today-done",
  "today-due": "cal-today-due",
};

const TONE_LABEL: Record<Tone, string> = {
  plain: "",
  upcoming: "",
  green: ", worked out",
  red: ", missed",
  "today-rest": ", today, rest day",
  "today-done": ", today, done",
  "today-due": ", today, not done yet",
};

export default function CalendarPage() {
  return (
    <Suspense>
      <Calendar />
    </Suspense>
  );
}

function Calendar() {
  const { db, repo } = useData();
  const router = useRouter();
  const params = useSearchParams();
  const today = todayKey();
  const dateParam = params.get("date");
  const selected = isDateKey(dateParam) ? dateParam : today;

  const [cursor, setCursor] = useState(() => {
    const d = parseDateKey(selected);
    return { year: d.getFullYear(), month: d.getMonth() };
  });
  const days = useMemo(() => monthGrid(cursor.year, cursor.month), [cursor]);
  const from = days[0].key;
  const to = days[days.length - 1].key;

  const workouts = useLiveQuery(() => workoutsBetween(db, from, to), [db, from, to]);
  const plan = useLiveQuery(() => activeScheduleDetail(db), [db]);
  const byDay = useMemo(() => {
    const map = new Map<string, { done: number; open: number }>();
    for (const w of workouts ?? []) {
      const v = map.get(w.date) ?? { done: 0, open: 0 };
      if (w.ended_at) v.done++;
      else v.open++;
      map.set(w.date, v);
    }
    return map;
  }, [workouts]);

  const monthPrefix = `${cursor.year}-${String(cursor.month + 1).padStart(2, "0")}`;
  const sessionsThisMonth = (workouts ?? []).filter((w) => w.date.startsWith(monthPrefix)).length;
  const trainingDaysThisMonth = new Set(
    (workouts ?? []).filter((w) => w.date.startsWith(monthPrefix)).map((w) => w.date),
  ).size;

  const daySessions = useLiveQuery(async () => {
    const rows = await workoutsBetween(db, selected, selected);
    return Promise.all(rows.map((w) => summarize(db, w)));
  }, [db, selected]);

  const monthLabel = new Date(cursor.year, cursor.month, 1).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });

  function shiftMonth(delta: number) {
    setCursor(({ year, month }) => {
      const d = new Date(year, month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  }

  function select(key: string) {
    router.replace(`/calendar?date=${key}`, { scroll: false });
    const d = parseDateKey(key);
    if (d.getMonth() !== cursor.month || d.getFullYear() !== cursor.year) {
      setCursor({ year: d.getFullYear(), month: d.getMonth() });
    }
  }

  async function logForDay(routineId: string) {
    const isToday = selected === today;
    // Only one live workout at a time: today's entry resumes the running one.
    if (isToday && (await activeWorkout(db))) {
      router.push("/");
      return;
    }
    const w = await repo.startWorkout({ date: selected, completed: !isToday, routineId });
    router.push(isToday ? "/" : `/session?id=${w.id}`);
  }

  // Planned workouts on the selected day that haven't been logged yet.
  const loggedRoutines = new Set((daySessions ?? []).map((s) => s.workout.routine_id));
  const plannedToday = plannedOn(plan, selected).filter((r) => !loggedRoutines.has(r.routine.id));
  const finishedCount = (daySessions ?? []).filter((s) => s.workout.ended_at).length;

  return (
    <>
      <PageHeader title="Calendar" />
      <main className="mx-auto max-w-xl space-y-5 px-4 pt-2">
        <Card className="px-3 pt-3 pb-4">
          <div className="mb-2 flex items-center justify-between pl-2">
            <h2 className="text-[17px] font-semibold">{monthLabel}</h2>
            <div className="flex items-center">
              {(cursor.year !== new Date().getFullYear() || cursor.month !== new Date().getMonth()) && (
                <Button variant="ghost" size="sm" onClick={() => select(today)}>
                  Today
                </Button>
              )}
              <IconButton label="Previous month" onClick={() => shiftMonth(-1)}>
                <ChevronLeft size={20} />
              </IconButton>
              <IconButton label="Next month" onClick={() => shiftMonth(1)}>
                <ChevronRight size={20} />
              </IconButton>
            </div>
          </div>

          <div className="grid grid-cols-7 text-center text-[11px] font-semibold text-faint" aria-hidden>
            {WEEKDAYS.map((d, i) => (
              <div key={i} className="py-1.5">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-y-1" role="grid" aria-label={monthLabel}>
            {days.map(({ key, date, inMonth }) => {
              const info = byDay.get(key);
              const done = (info?.done ?? 0) > 0;
              const open = (info?.open ?? 0) > 0;
              const count = (info?.done ?? 0) + (info?.open ?? 0);
              const isSelected = key === selected;
              const isToday = key === today;
              const plannedNames = plannedOn(plan, key).map((r) => r.routine.name);
              const planned = plannedNames.length > 0;
              const tone = dayTone({ isToday, isPast: key < today, done, planned });
              return (
                <button
                  key={key}
                  type="button"
                  role="gridcell"
                  aria-selected={isSelected}
                  aria-label={`${formatLongDate(key)}${count ? `, ${count} ${count === 1 ? "workout" : "workouts"}` : ""}${planned ? `, planned: ${plannedNames.join(", ")}` : ""}${TONE_LABEL[tone]}`}
                  onClick={() => select(key)}
                  className="flex h-11 flex-col items-center justify-center"
                >
                  <span
                    className={cx(
                      "tabular flex size-9 items-center justify-center rounded-full text-[15px] transition-colors",
                      !inMonth && "opacity-35",
                      TONE_CLASS[tone],
                      tone === "plain" && isSelected && "bg-surface-2 font-semibold",
                      tone !== "plain" && tone !== "upcoming" && isSelected && "ring-2 ring-fg ring-offset-2 ring-offset-surface",
                      tone === "upcoming" && (isSelected ? "bg-surface-2 font-semibold ring-[1.5px] ring-fg/55 ring-inset" : "ring-[1.5px] ring-fg/55 ring-inset"),
                    )}
                  >
                    {date.getDate()}
                  </span>
                  <span className="mt-0.5 flex h-1 gap-0.5">
                    {open && <span className="size-1 rounded-full bg-muted" />}
                    {count > 1 && <span className="size-1 rounded-full bg-faint" />}
                  </span>
                </button>
              );
            })}
          </div>

          <p className="mt-3 px-2 text-[13px] text-muted">
            {trainingDaysThisMonth} training {trainingDaysThisMonth === 1 ? "day" : "days"} · {sessionsThisMonth}{" "}
            {sessionsThisMonth === 1 ? "session" : "sessions"}
          </p>
        </Card>

        <section>
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="text-[15px] font-semibold">{selected === today ? "Today" : formatLongDate(selected)}</h2>
          </div>
          {finishedCount > 0 ? (
            <DayStatus
              tone="done"
              title="Workout done"
              body={
                finishedCount === 1
                  ? selected === today
                    ? "Nice work today. Recover well."
                    : "You trained this day."
                  : `${finishedCount} workouts logged.`
              }
            />
          ) : (daySessions?.length ?? 0) === 0 && plannedOn(plan, selected).length === 0 && plan ? (
            <DayStatus
              tone="rest"
              title="Rest day"
              body={selected < today ? "Nothing was planned." : selected === today ? "Nothing planned today. Recover well." : "Nothing planned."}
            />
          ) : null}
          {plannedToday.length > 0 && (
            <Card className="mb-2 divide-y divide-line">
              {plannedToday.map((r) => (
                <div key={r.routine.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-medium text-muted">
                      Planned{selected < today ? " · not logged" : ""}
                    </p>
                    <p className="truncate text-[16px] font-medium">{r.routine.name}</p>
                    <p className="truncate text-[13px] text-faint">
                      {r.items.length
                        ? r.items.map((i) => i.exercise?.name ?? "Unknown").join(", ")
                        : "No exercises yet"}
                    </p>
                  </div>
                  {selected <= today && (
                    <Button
                      size="sm"
                      variant={selected === today ? "primary" : "secondary"}
                      onClick={() => logForDay(r.routine.id)}
                    >
                      {selected === today ? (
                        <>
                          <Play size={14} /> Start
                        </>
                      ) : (
                        "Log"
                      )}
                    </Button>
                  )}
                </div>
              ))}
            </Card>
          )}
          {daySessions && daySessions.length > 0 ? (
            <Card className="divide-y divide-line">
              {daySessions.map((s) => (
                <WorkoutSummaryRow key={s.workout.id} summary={s} />
              ))}
            </Card>
          ) : plannedToday.length > 0 || plan ? null : (
            <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
              {daySessions ? "No workouts on this day." : " "}
            </p>
          )}
        </section>
      </main>
    </>
  );
}


/** A one-line status for the selected day, with its icon: done (green check) or rest (coffee). */
function DayStatus({ tone, title, body }: { tone: "done" | "rest"; title: string; body: string }) {
  return (
    <Card className="mb-2 flex items-center gap-3 px-4 py-3.5">
      <div
        className={cx(
          "flex size-10 shrink-0 items-center justify-center rounded-full",
          tone === "done" ? "bg-success/15 text-success" : "bg-surface-2 text-muted",
        )}
      >
        {tone === "done" ? <CircleCheck size={20} /> : <Coffee size={19} />}
      </div>
      <div className="min-w-0">
        <p className="text-[16px] font-semibold">{title}</p>
        <p className="text-[13px] text-muted">{body}</p>
      </div>
    </Card>
  );
}
