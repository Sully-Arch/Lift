"use client";

import { Suspense, useState, type ReactNode } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { CalendarRange, ChevronDown, ChevronRight, History, Plus } from "lucide-react";
import { useData } from "@/components/Providers";
import { Button, Card, EmptyState, PageHeader, cx } from "@/components/ui";
import { ScheduleEditor } from "@/components/ScheduleEditor";
import { weekdaysLabel } from "@/components/schedule";
import { WorkoutSummaryRow } from "@/components/WorkoutSummaryRow";
import {
  listSchedules,
  pastWorkouts,
  scheduleDetail,
  type ScheduleDetail,
  type WorkoutSummary,
} from "@/lib/queries";
import { parseDateKey } from "@/lib/dates";
import type { Workout } from "@/lib/types";
import { useRouter, useSearchParams } from "next/navigation";

export default function SchedulePage() {
  return (
    <Suspense>
      <ScheduleScreen />
    </Suspense>
  );
}

type View = "current" | "other" | "past";

/**
 * Schedule tab: Current schedule (edited in place, always on the calendar),
 * Other schedules (only once you have more than one) and Past workouts.
 */
function ScheduleScreen() {
  const { db } = useData();
  const params = useSearchParams();
  const router = useRouter();
  const schedules = useLiveQuery(
    async () => {
      const all = await listSchedules(db);
      return (await Promise.all(all.map((s) => scheduleDetail(db, s.id)))).filter((d): d is ScheduleDetail => !!d);
    },
    [db],
  );
  if (schedules === undefined) return null;

  const current = schedules.find((d) => d.schedule.is_active) ?? null;
  const others = schedules.filter((d) => d !== current);
  const requested = params.get("view");
  const views: [View, string][] = [
    ["current", "Current"],
    ...(others.length ? ([["other", "Other"]] as [View, string][]) : []),
    ["past", "Past workouts"],
  ];
  const view: View = views.some(([v]) => v === requested) ? (requested as View) : "current";
  const go = (v: View) => router.replace(v === "current" ? "/schedule" : `/schedule?view=${v}`, { scroll: false });

  const tabs = (
    <div className="mx-auto max-w-xl px-4 pb-1">
      <div
        className={cx("grid rounded-xl bg-surface p-1 text-sm font-medium", views.length === 3 ? "grid-cols-3" : "grid-cols-2")}
        role="tablist"
        aria-label="Schedule views"
      >
        {views.map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={view === value}
            onClick={() => go(value)}
            className={cx("h-9 rounded-lg transition-colors", view === value ? "bg-surface-2 text-fg" : "text-muted")}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );

  if (view === "past") return <PastWorkouts tabs={tabs} />;

  return (
    <>
      <PageHeader title="Schedule" subtitle={view === "other" ? "Switch or edit your other plans" : current ? "Your current plan" : undefined} />
      {tabs}
      <main className="mx-auto max-w-xl space-y-6 px-4 pt-4">
        {view === "current" ? (
          current ? (
            <CurrentSchedule key={current.schedule.id} detail={current} />
          ) : (
            <EmptyState
              icon={<CalendarRange size={28} />}
              title="Plan your training"
              body="Create a schedule, add your workouts and their exercises, then pick your training days. It goes straight onto your calendar."
              action={
                <Button onClick={() => router.push("/schedule/setup")}>
                  <Plus size={18} /> Create schedule
                </Button>
              }
            />
          )
        ) : (
          <OtherSchedules others={others} onSwitched={() => go("current")} />
        )}

        {view === "current" && schedules.length > 0 && (
          <Link
            href="/schedule/setup"
            className="flex items-center gap-3 rounded-2xl bg-surface px-4 py-3.5 active:bg-surface-2"
          >
            <Plus size={19} className="text-muted" />
            <span className="flex-1 text-[15px]">New schedule</span>
            <ChevronRight size={18} className="text-faint" />
          </Link>
        )}
      </main>
    </>
  );
}

/** Collapsed view of a schedule: name and its workouts; tap to open the editor. */
function ScheduleCard({
  detail,
  expanded,
  onToggle,
  children,
}: {
  detail: ScheduleDetail;
  expanded: boolean;
  onToggle: () => void;
  children?: ReactNode;
}) {
  return (
    <Card className="px-4 py-3.5">
      <button type="button" aria-expanded={expanded} onClick={onToggle} className="flex w-full items-center gap-3 text-left">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-[16px] font-semibold">{detail.schedule.name}</p>
            {detail.schedule.is_active && (
              <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted">
                On calendar
              </span>
            )}
          </div>
          <p className="truncate text-[13px] text-faint">
            {detail.routines.length
              ? detail.routines.map((r) => `${r.routine.name} (${weekdaysLabel(r.routine.weekdays)})`).join(", ")
              : "No workouts yet"}
          </p>
        </div>
        <span className="flex shrink-0 items-center gap-1 text-[13px] text-muted">
          {expanded ? "Close" : "Edit"}
          <ChevronDown size={18} className={cx("text-faint transition-transform", expanded && "rotate-180")} />
        </span>
      </button>
      {children}
    </Card>
  );
}

/** The current schedule: a single card; tap it to drop down the week and the editing tools. */
function CurrentSchedule({ detail }: { detail: ScheduleDetail }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-3">
      <ScheduleCard detail={detail} expanded={open} onToggle={() => setOpen(!open)} />
      {open && <ScheduleEditor detail={detail} />}
    </div>
  );
}

function OtherSchedules({ others, onSwitched }: { others: ScheduleDetail[]; onSwitched: () => void }) {
  const { repo } = useData();
  const [open, setOpen] = useState<string | null>(null);

  return (
    <div className="space-y-3">
      {others.map((d) => {
        const expanded = open === d.schedule.id;
        return (
          <section key={d.schedule.id} className="space-y-3">
            <ScheduleCard detail={d} expanded={expanded} onToggle={() => setOpen(expanded ? null : d.schedule.id)}>
              <Button
                size="sm"
                className="mt-3 w-full"
                onClick={async () => {
                  await repo.activateSchedule(d.schedule.id);
                  onSwitched();
                }}
              >
                Make current
              </Button>
            </ScheduleCard>
            {expanded && <ScheduleEditor detail={d} onDeleted={() => setOpen(null)} />}
          </section>
        );
      })}
    </div>
  );
}

function PastWorkouts({ tabs }: { tabs: ReactNode }) {
  const { db } = useData();
  const past = useLiveQuery(() => pastWorkouts(db), [db]);
  const groups = new Map<string, WorkoutSummary[]>();
  for (const s of past ?? []) {
    const month = parseDateKey(s.workout.date).toLocaleDateString(undefined, { month: "long", year: "numeric" });
    groups.set(month, [...(groups.get(month) ?? []), s]);
  }
  const totalMinutes = (past ?? []).reduce((n, s) => n + durationMinutes(s.workout), 0);

  return (
    <>
      <PageHeader
        title="Schedule"
        subtitle={
          past?.length
            ? [
                `${past.length} ${past.length === 1 ? "workout" : "workouts"}`,
                totalMinutes >= 60
                  ? `${(totalMinutes / 60).toFixed(1).replace(/\.0$/, "")} h trained`
                  : totalMinutes >= 1
                    ? `${Math.round(totalMinutes)} min trained`
                    : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : undefined
        }
      />
      {tabs}
      <main className="mx-auto max-w-xl space-y-6 px-4 pt-4">
        {past === undefined ? null : past.length === 0 ? (
          <EmptyState
            icon={<History size={28} />}
            title="No past workouts yet"
            body="Workouts you finish show up here with their time and every set you logged."
          />
        ) : (
          [...groups].map(([month, items]) => (
            <section key={month}>
              <h2 className="mb-2 px-1 text-[13px] font-semibold tracking-wide text-faint uppercase">{month}</h2>
              <Card className="divide-y divide-line">
                {items.map((s) => (
                  <WorkoutSummaryRow key={s.workout.id} summary={s} showDate />
                ))}
              </Card>
            </section>
          ))
        )}
      </main>
    </>
  );
}

function durationMinutes(w: Workout) {
  if (!w.ended_at) return 0;
  const m = (Date.parse(w.ended_at) - Date.parse(w.started_at)) / 60_000;
  return m >= 1 ? m : 0;
}

