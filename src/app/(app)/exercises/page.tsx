"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ChevronRight, BicepsFlexed, Plus, Search } from "lucide-react";
import { useData } from "@/components/Providers";
import { Button, Card, ConfirmSheet, EmptyState, IconButton, PageHeader, Sheet, TextField } from "@/components/ui";
import { exerciseUsage, listExercises } from "@/lib/queries";
import { LIMITS } from "@/lib/repo";
import type { Exercise } from "@/lib/types";

export default function ExercisesPage() {
  const { db } = useData();
  const exercises = useLiveQuery(() => listExercises(db), [db]);
  const usage = useLiveQuery(() => exerciseUsage(db), [db]);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Exercise | "new" | null>(null);

  const q = query.trim().toLowerCase();
  const filtered = useMemo(
    () => (exercises ?? []).filter((e) => !q || e.name.toLowerCase().includes(q)),
    [exercises, q],
  );

  return (
    <>
      <PageHeader
        title="Exercises"
        subtitle={exercises ? `${exercises.length} in your library` : undefined}
        right={
          // The empty state has its own "New exercise" button, so the + only appears once there's a library.
          exercises && exercises.length > 0 ? (
            <IconButton label="New exercise" onClick={() => setEditing("new")} className="bg-accent text-accent-fg! active:bg-accent">
              <Plus size={20} />
            </IconButton>
          ) : undefined
        }
      />
      <main className="mx-auto max-w-xl space-y-3 px-4 pt-2">
        <div className="flex h-11 items-center gap-2 rounded-xl bg-surface px-3">
          <Search size={18} className="shrink-0 text-faint" />
          <input
            type="search"
            placeholder="Search exercises"
            aria-label="Search exercises"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-full w-full bg-transparent outline-none placeholder:text-faint"
          />
        </div>

        {exercises && exercises.length === 0 ? (
          <EmptyState
            icon={<BicepsFlexed size={28} />}
            title="No exercises yet"
            body="Build your library once and reuse it in every workout. You can also create exercises while logging."
            action={
              <Button onClick={() => setEditing("new")}>
                <Plus size={18} /> New exercise
              </Button>
            }
          />
        ) : (
          exercises && (
            <Card className="divide-y divide-line overflow-hidden">
              {filtered.map((e) => {
                const n = usage?.get(e.id) ?? 0;
                return (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => setEditing(e)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-surface-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[16px]">{e.name}</p>
                      <p className="truncate text-[13px] text-faint">
                        {n === 0 ? "Not used yet" : `${n} ${n === 1 ? "workout" : "workouts"}`}
                        {e.notes ? ` · ${e.notes}` : ""}
                      </p>
                    </div>
                    <ChevronRight size={18} className="shrink-0 text-faint" />
                  </button>
                );
              })}
              {filtered.length === 0 && (
                <div className="px-4 py-6 text-center text-sm text-muted">
                  No matches.{" "}
                  <button type="button" className="font-medium text-fg underline underline-offset-4" onClick={() => setEditing("new")}>
                    Create &ldquo;{query.trim()}&rdquo;
                  </button>
                </div>
              )}
            </Card>
          )
        )}
      </main>

      <ExerciseSheet
        key={editing === "new" ? "new" : (editing?.id ?? "none")}
        target={editing}
        initialName={editing === "new" ? query.trim() : ""}
        existing={exercises ?? []}
        usageCount={editing && editing !== "new" ? (usage?.get(editing.id) ?? 0) : 0}
        onClose={() => setEditing(null)}
      />
    </>
  );
}

function ExerciseSheet({
  target,
  initialName,
  existing,
  usageCount,
  onClose,
}: {
  target: Exercise | "new" | null;
  initialName: string;
  existing: Exercise[];
  usageCount: number;
  onClose: () => void;
}) {
  const { repo } = useData();
  const isNew = target === "new";
  const exercise = target && target !== "new" ? target : null;
  const [name, setName] = useState(exercise?.name ?? initialName);
  const [notes, setNotes] = useState(exercise?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    const clean = name.trim().replace(/\s+/g, " ");
    if (!clean) return setError("Give the exercise a name.");
    const duplicate = existing.find((x) => x.id !== exercise?.id && x.name.toLowerCase() === clean.toLowerCase());
    if (duplicate) return setError("You already have an exercise with this name.");
    if (isNew) await repo.createExercise(clean, notes);
    else if (exercise) await repo.updateExercise(exercise.id, { name: clean, notes });
    onClose();
  }

  return (
    <>
      <Sheet open={target !== null && !confirmDelete} onClose={onClose} title={isNew ? "New exercise" : "Edit exercise"}>
        <form onSubmit={save} className="space-y-4 p-4">
          <TextField
            label="Name"
            autoFocus={isNew}
            required
            maxLength={LIMITS.nameLength}
            placeholder="e.g. Incline Dumbbell Press"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
          />
          <TextField
            label="Notes (optional)"
            maxLength={200}
            placeholder="Seat height, grip, cues…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" className="w-full">
            {isNew ? "Create exercise" : "Save"}
          </Button>
          {exercise && (
            <Button variant="danger" className="w-full" onClick={() => setConfirmDelete(true)}>
              Delete exercise
            </Button>
          )}
        </form>
      </Sheet>
      {exercise && (
        <ConfirmSheet
          open={confirmDelete}
          onClose={() => {
            setConfirmDelete(false);
            onClose();
          }}
          title={`Delete ${exercise.name}?`}
          body={
            usageCount > 0
              ? `It will be removed from your library. Your ${usageCount} past ${usageCount === 1 ? "workout keeps" : "workouts keep"} their sets.`
              : "It will be removed from your library."
          }
          confirmLabel="Delete"
          onConfirm={() => repo.deleteExercise(exercise.id)}
        />
      )}
    </>
  );
}
