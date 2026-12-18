import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { formatShortDate, formatTime } from "@/lib/dates";
import type { WorkoutSummary } from "@/lib/queries";

export function WorkoutSummaryRow({ summary, showDate = false }: { summary: WorkoutSummary; showDate?: boolean }) {
  const { workout, exerciseNames, setCount } = summary;
  const inProgress = !workout.ended_at;
  // Sessions logged after the fact have no real start time worth showing.
  const timed = inProgress || Date.parse(workout.ended_at!) - Date.parse(workout.started_at) >= 60_000;
  const minutes =
    !inProgress && timed ? Math.round((Date.parse(workout.ended_at!) - Date.parse(workout.started_at)) / 60_000) : null;
  const meta = [
    showDate ? formatShortDate(workout.date) : timed ? formatTime(workout.started_at) : null,
    minutes !== null ? `${minutes} min` : null,
    `${exerciseNames.length} ${exerciseNames.length === 1 ? "exercise" : "exercises"}`,
    `${setCount} ${setCount === 1 ? "set" : "sets"}`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Link
      href={inProgress ? "/" : `/session?id=${workout.id}`}
      className="flex items-center gap-3 px-4 py-3.5 active:bg-surface-2"
    >
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 truncate text-[15px] font-medium">
          {workout.name}
          {inProgress && (
            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted">In progress</span>
          )}
        </p>
        <p className="truncate text-[13px] text-muted">{meta}</p>
        {exerciseNames.length > 0 && (
          <p className="mt-0.5 truncate text-[13px] text-faint">{exerciseNames.join(", ")}</p>
        )}
      </div>
      <ChevronRight size={18} className="shrink-0 text-faint" />
    </Link>
  );
}
