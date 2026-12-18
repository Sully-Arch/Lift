"use client";

import { useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Flag, MoreHorizontal, Plus, Trash2, X } from "lucide-react";
import { useData } from "./Providers";
import { ExercisePicker } from "./ExercisePicker";
import { Button, Card, ConfirmSheet, EmptyState, IconButton, Sheet, cx } from "./ui";
import { previousPerformance, workoutDetail, type WorkoutEntry } from "@/lib/queries";
import { parseReps, parseRir, parseWeight } from "@/lib/repo";
import { formatShortDate } from "@/lib/dates";
import { unitOf, type SetRow, type WeightUnit, type Workout } from "@/lib/types";

/**
 * The logging surface shared by the live workout and past sessions. Every
 * keystroke is written to the on-device database immediately and synced in
 * the background, so there is no save button.
 */
export function WorkoutEditor({ workoutId, locked = false }: { workoutId: string; locked?: boolean }) {
  const { db, repo } = useData();
  const detail = useLiveQuery(() => workoutDetail(db, workoutId), [db, workoutId]);
  const [picking, setPicking] = useState(false);
  const [lastAdded, setLastAdded] = useState<string | null>(null);

  if (detail === undefined) return null;
  if (detail === null) return <EmptyState title="Workout not found" body="It may have been deleted on another device." />;

  const { entries } = detail;
  // A finished workout keeps its exercises: you can correct sets, not add new exercises.
  const finished = detail.workout.ended_at !== null;
  return (
    <div className="space-y-3">
      {entries.length === 0 && (
        <EmptyState
          title="No exercises"
          body={finished ? "Nothing was logged in this workout." : "Add your first exercise to start logging sets."}
        />
      )}

      {entries.map((entry, i) => (
        <ExerciseBlock
          key={entry.we.id}
          entry={entry}
          workout={detail.workout}
          isFirst={i === 0}
          isLast={i === entries.length - 1}
          autoFocusFirst={lastAdded === entry.we.id}
          locked={locked}
        />
      ))}

      {!finished && (
        <Button variant="secondary" size="lg" className="w-full" onClick={() => setPicking(true)}>
          <Plus size={18} />
          Add exercise
        </Button>
      )}

      <ExercisePicker
        open={picking && !finished}
        onClose={() => setPicking(false)}
        excludeIds={entries.map((e) => e.we.exercise_id)}
        onPick={async (exercise) => {
          const we = await repo.addExerciseToWorkout(workoutId, exercise.id);
          setLastAdded(we.id);
          setPicking(false);
        }}
      />
    </div>
  );
}

/**
 * The live workout, one exercise at a time: log its sets, then Next. The last
 * exercise's button ends the workout. Your place is remembered per workout, so
 * a reload or app switch brings you back to the same exercise.
 */
export function WorkoutStepper({ workoutId, onEnd }: { workoutId: string; onEnd: () => void }) {
  const { db, repo } = useData();
  const detail = useLiveQuery(() => workoutDetail(db, workoutId), [db, workoutId]);
  const [place, setPlace] = useState(() => readPlace(workoutId));
  const [picking, setPicking] = useState(false);
  const [lastAdded, setLastAdded] = useState<string | null>(null);

  if (detail === undefined) return null;
  if (detail === null) return <EmptyState title="Workout not found" body="It may have been deleted on another device." />;

  const { entries } = detail;
  // Follow the exercise itself (so reordering keeps it on screen); if it was
  // removed, stay at the same position.
  const found = entries.findIndex((e) => e.we.id === place.id);
  const index = found >= 0 ? found : Math.max(0, Math.min(place.index, entries.length - 1));
  const entry = entries[index];
  const isLast = index >= entries.length - 1;

  const go = (i: number) => {
    const target = entries[i];
    if (!target) return;
    const next = { id: target.we.id, index: i };
    setPlace(next);
    writePlace(workoutId, next);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="space-y-3">
      {entries.length > 0 && (
        <div>
          <div className="mb-2 flex items-baseline justify-between px-1 text-[13px]">
            <span className="font-semibold">
              Exercise {index + 1} of {entries.length}
            </span>
            {!isLast && (
              <span className="truncate pl-3 text-muted">Next · {entries[index + 1].exercise?.name ?? "Exercise"}</span>
            )}
          </div>
          <div className="flex gap-1" role="tablist" aria-label="Exercises">
            {entries.map((e, i) => {
              const logged = e.sets.some((s) => s.reps !== null || s.weight !== null);
              return (
                <button
                  key={e.we.id}
                  type="button"
                  role="tab"
                  aria-selected={i === index}
                  aria-label={`${e.exercise?.name ?? "Exercise"}${logged ? ", logged" : ""}`}
                  onClick={() => go(i)}
                  className="flex h-5 flex-1 items-center"
                >
                  <span
                    className={cx(
                      "h-1 w-full rounded-full transition-colors",
                      i === index ? "bg-fg" : logged ? "bg-muted" : "bg-line",
                    )}
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {entry ? (
        <ExerciseBlock
          key={entry.we.id}
          entry={entry}
          workout={detail.workout}
          isFirst={index === 0}
          isLast={isLast}
          autoFocusFirst={lastAdded === entry.we.id}
        />
      ) : (
        <EmptyState title="No exercises yet" body="Add your first exercise to start logging sets." />
      )}

      <button
        type="button"
        onClick={() => setPicking(true)}
        className="flex h-10 w-full items-center justify-center gap-1.5 text-[14px] font-medium text-muted"
      >
        <Plus size={16} />
        Add exercise
      </button>

      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4rem)] -mx-4 flex gap-2 bg-bg/92 px-4 py-3 backdrop-blur-md">
        <Button
          variant="secondary"
          size="lg"
          aria-label="Previous exercise"
          disabled={index === 0 || !entry}
          onClick={() => go(index - 1)}
          className="w-14 shrink-0 px-0"
        >
          <ChevronLeft size={20} />
        </Button>
        {isLast || !entry ? (
          <Button size="lg" className="flex-1" onClick={onEnd}>
            <Flag size={17} />
            End workout
          </Button>
        ) : (
          <Button size="lg" className="flex-1" onClick={() => go(index + 1)}>
            Next exercise
            <ChevronRight size={19} />
          </Button>
        )}
      </div>

      <ExercisePicker
        open={picking}
        onClose={() => setPicking(false)}
        excludeIds={entries.map((e) => e.we.exercise_id)}
        onPick={async (exercise) => {
          const we = await repo.addExerciseToWorkout(workoutId, exercise.id);
          setLastAdded(we.id);
          setPicking(false);
          const next = { id: we.id, index: entries.length };
          setPlace(next);
          writePlace(workoutId, next);
        }}
      />
    </div>
  );
}

const PLACE_KEY = "lift-place";

function readPlace(workoutId: string): { id: string | null; index: number } {
  try {
    const saved = JSON.parse(localStorage.getItem(PLACE_KEY) ?? "null");
    if (saved?.workoutId === workoutId) return { id: saved.id ?? null, index: Number(saved.index) || 0 };
  } catch {
    /* ignore */
  }
  return { id: null, index: 0 };
}

function writePlace(workoutId: string, place: { id: string; index: number }) {
  try {
    localStorage.setItem(PLACE_KEY, JSON.stringify({ workoutId, ...place }));
  } catch {
    /* private mode: the place just isn't remembered */
  }
}

function ExerciseBlock({
  entry,
  workout,
  isFirst,
  isLast,
  autoFocusFirst,
  locked = false,
}: {
  entry: WorkoutEntry;
  workout: Workout;
  isFirst: boolean;
  isLast: boolean;
  autoFocusFirst: boolean;
  /** Read-only view of a past workout until its edit switch is turned on. */
  locked?: boolean;
}) {
  const { db, repo } = useData();
  const [menu, setMenu] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [focusSetId, setFocusSetId] = useState<string | null>(null);
  const previous = useLiveQuery(
    () => previousPerformance(db, entry.we.exercise_id, workout),
    [db, entry.we.exercise_id, workout.id, workout.date, workout.started_at],
  );

  const name = entry.exercise?.name ?? "Unknown exercise";
  const deleted = !!entry.exercise?.deleted_at;
  const unit = unitOf(entry.we);

  return (
    <Card className="overflow-hidden">
      <div className="flex items-start gap-2 px-4 pt-3.5 pb-2">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[16px] font-semibold">{name}</h3>
          <p className="truncate text-[12px] text-faint">
            {deleted && "Removed from library · "}
            {previous
              ? `Last · ${formatShortDate(previous.workout.date)} · ${previous.sets.map((s) => formatSet(s, previous.unit)).join("  ")}`
              : previous === null
                ? "First time"
                : " "}
          </p>
        </div>
        {!locked && (
          <IconButton label={`Options for ${name}`} onClick={() => setMenu(true)} className="-mr-2">
            <MoreHorizontal size={20} />
          </IconButton>
        )}
      </div>

      <table className="tabular w-full text-[15px]">
        <thead>
          <tr className="text-[11px] font-semibold tracking-wide text-faint uppercase">
            <th className="w-12 py-1.5 pl-4 text-left font-semibold">Set</th>
            <th className="py-1.5 font-semibold">
              <div className="flex items-center justify-center gap-1.5">
                Weight
                <UnitPicker
                  value={unit}
                  disabled={locked}
                  label={`Weight unit for ${name}`}
                  onChange={(u) => repo.setWeightUnit(entry.we.id, u)}
                />
              </div>
            </th>
            <th className="w-[21%] py-1.5 text-center font-semibold">Reps</th>
            <th className="w-[19%] py-1.5 text-center font-semibold">RIR</th>
            <th className="w-11" aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {entry.sets.map((set, i) => (
            <SetLine
              key={set.id}
              set={set}
              number={i + 1}
              hint={previous?.sets[i]}
              autoFocus={!locked && (focusSetId === set.id || (autoFocusFirst && i === 0))}
              locked={locked}
              onDelete={() => repo.deleteSet(set.id)}
            />
          ))}
        </tbody>
      </table>

      {!locked && (
        <button
          type="button"
          onClick={async () => {
            const s = await repo.addSet(entry.we.id);
            setFocusSetId(s.id);
          }}
          className="flex h-11 w-full items-center justify-center gap-1.5 border-t border-line text-[14px] font-medium text-muted active:bg-surface-2"
        >
          <Plus size={16} />
          Add set
        </button>
      )}

      <Sheet open={menu} onClose={() => setMenu(false)} title={name}>
        <div className="p-2">
          <MenuItem
            icon={<ArrowUp size={18} />}
            label="Move up"
            disabled={isFirst}
            onClick={async () => {
              await repo.moveWorkoutExercise(entry.we.id, -1);
              setMenu(false);
            }}
          />
          <MenuItem
            icon={<ArrowDown size={18} />}
            label="Move down"
            disabled={isLast}
            onClick={async () => {
              await repo.moveWorkoutExercise(entry.we.id, 1);
              setMenu(false);
            }}
          />
          <MenuItem
            icon={<Trash2 size={18} />}
            label="Remove from workout"
            danger
            onClick={() => {
              setMenu(false);
              setConfirmRemove(true);
            }}
          />
        </div>
      </Sheet>

      <ConfirmSheet
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        title="Remove exercise?"
        body={`${name} and its ${entry.sets.length} ${entry.sets.length === 1 ? "set" : "sets"} will be removed from this workout.`}
        confirmLabel="Remove"
        onConfirm={() => repo.removeWorkoutExercise(entry.we.id)}
      />
    </Card>
  );
}

export function formatSet(s: Pick<SetRow, "weight" | "reps" | "rir">, unit: WeightUnit = "kg") {
  const reps = s.reps ?? "–";
  const main = s.weight === null || s.weight === undefined ? `${reps}` : `${s.weight}${unit}×${reps}`;
  return s.rir === null ? main : `${main}@${s.rir}`;
}

function MenuItem({
  icon,
  label,
  onClick,
  disabled,
  danger,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cx(
        "flex h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-[16px] active:bg-surface-2 disabled:opacity-30",
        danger && "text-danger",
      )}
    >
      {icon}
      {label}
    </button>
  );
}

const fmt = (n: number | null) => (n === null ? "" : String(n));

function SetLine({
  set,
  number,
  hint,
  autoFocus,
  locked = false,
  onDelete,
}: {
  set: SetRow;
  number: number;
  hint?: SetRow;
  autoFocus: boolean;
  locked?: boolean;
  onDelete: () => void;
}) {
  const { repo } = useData();
  const weightRef = useRef<HTMLInputElement>(null);
  const repsRef = useRef<HTMLInputElement>(null);
  const rirRef = useRef<HTMLInputElement>(null);

  // Focus a freshly added set once, when it appears.
  useEffect(() => {
    if (autoFocus) weightRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <tr className="border-t border-line">
      <td className="py-1 pl-4 text-[14px] font-medium text-muted">{number}</td>
      <td className="px-1 py-1">
        <NumberCell
          inputRef={weightRef}
          label={`Set ${number} weight`}
          value={set.weight ?? null}
          placeholder={hint?.weight}
          inputMode="decimal"
          parse={parseWeight}
          enterKeyHint="next"
          maxLength={7}
          onEnter={() => repsRef.current?.focus()}
          readOnly={locked}
          onCommit={(weight) => repo.updateSet(set.id, { weight })}
        />
      </td>
      <td className="px-1 py-1">
        <NumberCell
          inputRef={repsRef}
          label={`Set ${number} reps`}
          value={set.reps}
          placeholder={hint?.reps}
          inputMode="numeric"
          parse={parseReps}
          enterKeyHint="next"
          onEnter={() => rirRef.current?.focus()}
          readOnly={locked}
          onCommit={(reps) => repo.updateSet(set.id, { reps })}
        />
      </td>
      <td className="px-1 py-1">
        <NumberCell
          inputRef={rirRef}
          label={`Set ${number} RIR`}
          value={set.rir}
          placeholder={hint?.rir}
          inputMode="decimal"
          parse={parseRir}
          enterKeyHint="done"
          onEnter={() => rirRef.current?.blur()}
          readOnly={locked}
          onCommit={(rir) => repo.updateSet(set.id, { rir })}
        />
      </td>
      <td className="pr-1.5 text-right">
        {!locked && (
          <IconButton label={`Delete set ${number}`} onClick={onDelete} className="text-faint">
            <X size={17} />
          </IconButton>
        )}
      </td>
    </tr>
  );
}

function NumberCell({
  inputRef,
  label,
  value,
  placeholder,
  inputMode,
  enterKeyHint,
  parse,
  onCommit,
  onEnter,
  maxLength = 5,
  readOnly = false,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  label: string;
  value: number | null;
  placeholder?: number | null;
  inputMode: "numeric" | "decimal";
  enterKeyHint: "next" | "done";
  parse: (s: string) => number | null | undefined;
  onCommit: (v: number | null) => void;
  onEnter: () => void;
  maxLength?: number;
  readOnly?: boolean;
}) {
  const [text, setText] = useState(fmt(value));
  const [invalid, setInvalid] = useState(false);
  const focused = useRef(false);

  // Reflect changes from elsewhere (another device, a copied set) unless the user is typing here.
  useEffect(() => {
    if (!focused.current) setText(fmt(value));
  }, [value]);

  return (
    <input
      ref={inputRef}
      aria-label={label}
      aria-invalid={invalid || undefined}
      type="text"
      inputMode={inputMode}
      enterKeyHint={enterKeyHint}
      autoComplete="off"
      maxLength={maxLength}
      readOnly={readOnly}
      tabIndex={readOnly ? -1 : undefined}
      value={text}
      placeholder={placeholder === null || placeholder === undefined ? "–" : String(placeholder)}
      onFocus={(e) => {
        focused.current = true;
        e.currentTarget.select();
      }}
      onBlur={() => {
        focused.current = false;
        setInvalid(false);
        const parsed = parse(text);
        setText(parsed === undefined ? fmt(value) : fmt(parsed));
      }}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        const parsed = parse(next);
        if (parsed === undefined) {
          setInvalid(true);
          return;
        }
        setInvalid(false);
        if (parsed !== value) onCommit(parsed);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          onEnter();
        }
      }}
      className={cx(
        "h-10 w-full rounded-lg bg-surface-2 text-center font-medium text-fg outline-none placeholder:font-normal placeholder:text-faint focus:bg-bg focus:ring-1 focus:ring-line",
        readOnly && "pointer-events-none bg-transparent placeholder:text-transparent",
        invalid && "ring-1 ring-danger focus:ring-danger",
      )}
    />
  );
}

/** Two small squares beside "Weight": kg or lb for this exercise. */
function UnitPicker({
  value,
  onChange,
  disabled,
  label,
}: {
  value: WeightUnit;
  onChange: (unit: WeightUnit) => void;
  disabled: boolean;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-0.5">
      {(["kg", "lb"] as const).map((u) => {
        const on = u === value;
        return (
          <button
            key={u}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled && !on}
            onClick={() => !disabled && !on && onChange(u)}
            className={cx(
              "flex h-[22px] min-w-[24px] items-center justify-center rounded-[5px] px-1 text-[10px] font-semibold tracking-normal normal-case transition-colors",
              on ? "bg-accent text-accent-fg" : "bg-surface-2 text-muted active:bg-line",
              disabled && !on && "opacity-0",
            )}
          >
            {u}
          </button>
        );
      })}
    </div>
  );
}
