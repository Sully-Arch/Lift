"use client";

import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Plus, Search } from "lucide-react";
import { useData } from "./Providers";
import { Sheet } from "./ui";
import { listExercises } from "@/lib/queries";
import type { Exercise } from "@/lib/types";

/** Search the library, tap to add — or create a new exercise inline. */
export function ExercisePicker({
  open,
  onClose,
  onPick,
  excludeIds = [],
  addedLabel = "In workout",
  title = "Add exercise",
}: {
  open: boolean;
  onClose: () => void;
  onPick: (exercise: Exercise) => void | Promise<void>;
  excludeIds?: string[];
  addedLabel?: string;
  title?: string;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title} tall>
      {open && <PickerBody onPick={onPick} excludeIds={excludeIds} addedLabel={addedLabel} />}
    </Sheet>
  );
}

function PickerBody({
  onPick,
  excludeIds,
  addedLabel,
}: {
  onPick: (exercise: Exercise) => void | Promise<void>;
  excludeIds: string[];
  addedLabel: string;
}) {
  const { db, repo } = useData();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);

  const exercises = useLiveQuery(() => listExercises(db), [db]);
  const recentIds = useLiveQuery(async () => {
    const wes = await db.workout_exercises.toArray();
    wes.sort((a, b) => b.created_at.localeCompare(a.created_at));
    const ids: string[] = [];
    for (const we of wes) {
      if (!we.deleted_at && !ids.includes(we.exercise_id)) ids.push(we.exercise_id);
      if (ids.length >= 5) break;
    }
    return ids;
  }, [db]);

  const q = query.trim().toLowerCase();
  const { matches, recent, exact } = useMemo(() => {
    const all = exercises ?? [];
    const matches = q ? all.filter((e) => e.name.toLowerCase().includes(q)) : all;
    const byId = new Map(all.map((e) => [e.id, e]));
    const recent = q ? [] : (recentIds ?? []).map((id) => byId.get(id)).filter((e): e is Exercise => !!e);
    const exact = all.some((e) => e.name.toLowerCase() === q);
    return { matches, recent, exact };
  }, [exercises, recentIds, q]);

  async function pick(exercise: Exercise) {
    if (busy) return;
    setBusy(true);
    try {
      await onPick(exercise);
      setQuery(""); // ready for the next one when the sheet stays open
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    if (busy || !query.trim()) return;
    setBusy(true);
    try {
      const ex = await repo.createExercise(query);
      await onPick(ex);
      setQuery("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line p-3">
        <div className="flex h-11 items-center gap-2 rounded-xl bg-surface-2 px-3">
          <Search size={18} className="shrink-0 text-faint" />
          <input
            autoFocus
            type="search"
            enterKeyHint="go"
            placeholder="Search or create"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              const first = matches.find((m) => m.name.toLowerCase() === q) ?? (matches.length === 1 ? matches[0] : null);
              if (first) void pick(first);
              else if (q && !exact) void create();
            }}
            className="h-full w-full bg-transparent outline-none placeholder:text-faint"
            aria-label="Search exercises"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {q && !exact && (
          <button
            type="button"
            onClick={create}
            disabled={busy}
            className="flex w-full items-center gap-3 border-b border-line px-4 py-3.5 text-left active:bg-surface-2"
          >
            <span className="flex size-8 items-center justify-center rounded-full bg-accent text-accent-fg">
              <Plus size={18} />
            </span>
            <span className="min-w-0 flex-1 truncate">
              Create <span className="font-semibold">&ldquo;{query.trim()}&rdquo;</span>
            </span>
          </button>
        )}

        {recent.length > 0 && (
          <Group title="Recent">
            {recent.map((e) => (
              <Row key={`r-${e.id}`} exercise={e} added={excludeIds.includes(e.id) ? addedLabel : null} onClick={() => pick(e)} />
            ))}
          </Group>
        )}

        {exercises && (
          <Group title={q ? "Results" : "All exercises"}>
            {matches.map((e) => (
              <Row key={e.id} exercise={e} added={excludeIds.includes(e.id) ? addedLabel : null} onClick={() => pick(e)} />
            ))}
            {matches.length === 0 && (
              <p className="px-4 py-6 text-sm text-muted">
                {exercises.length === 0 ? "Your library is empty. Type a name to create your first exercise." : "No matches."}
              </p>
            )}
          </Group>
        )}
      </div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="px-4 pt-4 pb-1.5 text-[12px] font-semibold tracking-wide text-faint uppercase">{title}</p>
      <ul>{children}</ul>
    </div>
  );
}

function Row({ exercise, added, onClick }: { exercise: Exercise; added: string | null; onClick: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-surface-2"
      >
        <span className="min-w-0 flex-1 truncate text-[16px]">{exercise.name}</span>
        {added && <span className="text-[12px] text-faint">{added}</span>}
      </button>
    </li>
  );
}
