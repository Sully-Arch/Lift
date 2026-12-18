"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { Check, ChevronLeft, Pencil, Trash2 } from "lucide-react";
import { useData } from "@/components/Providers";
import { WorkoutEditor } from "@/components/WorkoutEditor";
import { Card, ConfirmSheet, EmptyState, IconButton, PageHeader, cx } from "@/components/ui";
import { formatLongDate, formatTime, isDateKey, todayKey } from "@/lib/dates";
import type { Workout } from "@/lib/types";

/**
 * Review a past session; tap the pencil to edit it (off by default, so a
 * finished workout can't be changed by accident). Uses ?id= so the page stays
 * static and works offline.
 */
export default function SessionPage() {
  return (
    <Suspense>
      <Session />
    </Suspense>
  );
}

function Session() {
  const { db } = useData();
  const id = useSearchParams().get("id") ?? "";
  const workout = useLiveQuery(async () => (id ? ((await db.workouts.get(id)) ?? null) : null), [db, id]);

  if (workout === undefined) return null;
  if (!workout || workout.deleted_at) {
    return (
      <>
        <PageHeader title="Workout" left={<BackButton date={null} />} />
        <EmptyState title="Workout not found" body="It may have been deleted." />
      </>
    );
  }
  return <SessionView workout={workout} />;
}

function BackButton({ date }: { date: string | null }) {
  const router = useRouter();
  return (
    <IconButton
      label="Back"
      className="-ml-2 text-fg"
      onClick={() => {
        if (window.history.length > 1) router.back();
        else router.push(date ? `/calendar?date=${date}` : "/calendar");
      }}
    >
      <ChevronLeft size={24} />
    </IconButton>
  );
}

function SessionView({ workout }: { workout: Workout }) {
  const { repo } = useData();
  const router = useRouter();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [name, setName] = useState(workout.name);
  const [editing, setEditing] = useState(false);
  // A finished workout is read-only until you turn editing on.
  const locked = workout.ended_at !== null && !editing;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reflect renames from other devices
    if (document.activeElement?.id !== "session-name") setName(workout.name);
  }, [workout.name]);

  return (
    <>
      <PageHeader
        left={<BackButton date={workout.date} />}
        title={workout.name}
        subtitle={formatLongDate(workout.date)}
        right={
          <div className="flex items-center">
            {!locked && (
              <IconButton label="Delete workout" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={19} />
              </IconButton>
            )}
            {workout.ended_at !== null && (
              <IconButton
                label={editing ? "Done editing" : "Edit workout"}
                aria-pressed={editing}
                onClick={() => setEditing(!editing)}
                className={cx(editing && "bg-accent text-accent-fg")}
              >
                {editing ? <Check size={19} /> : <Pencil size={18} />}
              </IconButton>
            )}
          </div>
        }
      />
      <main className="mx-auto max-w-xl space-y-3 px-4 pt-2">
        <Card className="divide-y divide-line">
          <label className="flex items-center gap-3 px-4 py-2.5">
            <span className="w-14 text-[13px] text-muted">Name</span>
            <input
              id="session-name"
              value={name}
              readOnly={locked}
              maxLength={120}
              onChange={(e) => {
                setName(e.target.value);
                void repo.updateWorkout(workout.id, { name: e.target.value });
              }}
              onBlur={() => setName(workout.name)}
              className="h-9 min-w-0 flex-1 bg-transparent font-medium outline-none"
            />
          </label>
          <label className="flex items-center gap-3 px-4 py-2.5">
            <span className="w-14 text-[13px] text-muted">Date</span>
            <input
              type="date"
              value={workout.date}
              max={todayKey()}
              readOnly={locked}
              disabled={locked}
              onChange={(e) => {
                // Today at the latest: future dates are ignored (the picker also greys them out).
                if (isDateKey(e.target.value) && e.target.value <= todayKey()) {
                  void repo.updateWorkout(workout.id, { date: e.target.value });
                }
              }}
              className="h-9 min-w-0 flex-1 bg-transparent font-medium outline-none disabled:text-fg disabled:opacity-100"
            />
          </label>
          <div className="flex items-center gap-3 px-4 py-3 text-[13px] text-muted">
            <span className="w-14">Status</span>
            <span className="flex-1 text-fg">
              {statusText(workout)}
            </span>
          </div>
        </Card>

        {editing && (
          <p className="px-1 text-[13px] text-muted">Editing. Changes save as you type; tap ✓ when you&apos;re done.</p>
        )}
        <WorkoutEditor workoutId={workout.id} locked={locked} />
      </main>

      <ConfirmSheet
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete workout?"
        body="This workout and all its sets will be deleted on all your devices."
        confirmLabel="Delete"
        onConfirm={async () => {
          await repo.deleteWorkout(workout.id);
          router.replace(`/calendar?date=${workout.date}`);
        }}
      />
    </>
  );
}

function statusText(w: Workout) {
  if (!w.ended_at) return "In progress";
  const minutes = Math.round((Date.parse(w.ended_at) - Date.parse(w.started_at)) / 60000);
  // Sessions logged after the fact have no meaningful duration.
  return minutes >= 1 ? `Completed · ${formatTime(w.started_at)} · ${minutes} min` : "Completed";
}
