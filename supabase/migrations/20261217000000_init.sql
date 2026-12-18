-- Lift: initial schema
--
-- Structure
--   schedules ─< routines ─< routine_exercises >─ exercises      (the plan)
--   workouts  ─< workout_exercises ─< sets                        (what you did)
--   A schedule ("Upper Lower") holds routines ("Upper day A") that are assigned
--   to weekdays; each routine lists exercises ("Bench Press") with target sets.
--   A workout is one logged session, optionally started from a routine.
--
-- Design notes
-- * Every row id is a client-generated UUID so the app can create rows offline
--   and push them later without id collisions.
-- * Deletes are soft (deleted_at) so a deletion made on one device reaches the
--   others through the normal sync pull.
-- * updated_at is stamped by the client at edit time and decides conflicts
--   (last write wins). A stale write coming from a device that was offline is
--   ignored by the trigger below instead of overwriting newer data.
-- * server_updated_at is stamped by the database on every accepted write and is
--   what clients use as their incremental pull cursor (immune to client clock
--   skew).
-- * Child tables reference their parent through (id, user_id) so a row can
--   never point at another user's data, even with a guessed UUID.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.exercises (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name              text not null check (char_length(btrim(name)) between 1 and 120),
  notes             text check (notes is null or char_length(notes) <= 2000),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create table public.schedules (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name              text not null check (char_length(btrim(name)) between 1 and 120),
  -- Planned days appear on the calendar from this date on.
  start_date        date not null default current_date,
  is_active         boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create table public.routines (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  schedule_id       uuid not null,
  name              text not null check (char_length(btrim(name)) between 1 and 120),
  position          double precision not null default 0,
  -- Days of the week this routine is trained: 0 = Sunday … 6 = Saturday.
  weekdays          smallint[] not null default '{}'
                    check (weekdays <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (schedule_id, user_id) references public.schedules (id, user_id) on delete cascade
);

create table public.routine_exercises (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  routine_id        uuid not null,
  exercise_id       uuid not null,
  position          double precision not null default 0,
  target_sets       smallint not null default 3 check (target_sets between 1 and 20),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (routine_id, user_id) references public.routines (id, user_id) on delete cascade,
  foreign key (exercise_id, user_id) references public.exercises (id, user_id) on delete cascade
);

create table public.workouts (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- The routine this session was started from, if any.
  routine_id        uuid,
  name              text not null default 'Workout' check (char_length(name) <= 120),
  date              date not null,
  started_at        timestamptz not null default now(),
  ended_at          timestamptz,
  notes             text check (notes is null or char_length(notes) <= 2000),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (routine_id, user_id) references public.routines (id, user_id) on delete set null (routine_id)
);

create table public.workout_exercises (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  workout_id        uuid not null,
  exercise_id       uuid not null,
  position          double precision not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (workout_id, user_id) references public.workouts (id, user_id) on delete cascade,
  foreign key (exercise_id, user_id) references public.exercises (id, user_id) on delete cascade
);

create table public.sets (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  workout_exercise_id uuid not null,
  position            double precision not null default 0,
  weight              numeric(7, 2) check (weight is null or weight between 0 and 10000),
  reps                integer check (reps is null or reps between 0 and 1000),
  rir                 numeric(3, 1) check (rir is null or rir between 0 and 10),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz,
  server_updated_at   timestamptz not null default now(),
  foreign key (workout_exercise_id, user_id) references public.workout_exercises (id, user_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index exercises_sync_idx         on public.exercises         (user_id, server_updated_at);
create index schedules_sync_idx         on public.schedules         (user_id, server_updated_at);
create index routines_sync_idx          on public.routines          (user_id, server_updated_at);
create index routine_exercises_sync_idx on public.routine_exercises (user_id, server_updated_at);
create index workouts_sync_idx          on public.workouts          (user_id, server_updated_at);
create index workout_exercises_sync_idx on public.workout_exercises (user_id, server_updated_at);
create index sets_sync_idx              on public.sets              (user_id, server_updated_at);

create index routines_schedule_idx           on public.routines          (schedule_id);
create index routine_exercises_routine_idx   on public.routine_exercises (routine_id);
create index routine_exercises_exercise_idx  on public.routine_exercises (exercise_id);
create index workouts_date_idx               on public.workouts          (user_id, date);
create index workouts_routine_idx            on public.workouts          (routine_id);
create index workout_exercises_workout_idx   on public.workout_exercises (workout_id);
create index workout_exercises_exercise_idx  on public.workout_exercises (exercise_id);
create index sets_workout_exercise_idx       on public.sets              (workout_exercise_id);

-- ---------------------------------------------------------------------------
-- Sync trigger: server cursor + last-write-wins
-- ---------------------------------------------------------------------------

create or replace function public.lift_sync_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    -- A write that is older than what we already have (e.g. pushed by a device
    -- that was offline) is silently skipped: last write wins.
    if new.updated_at < old.updated_at then
      return null;
    end if;
    -- Ownership and creation time are immutable.
    new.user_id    := old.user_id;
    new.created_at := old.created_at;
  end if;
  new.server_updated_at := clock_timestamp();
  return new;
end;
$$;

revoke all on function public.lift_sync_stamp() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Triggers, Row Level Security and privileges for every user-owned table:
-- each signed-in user can only ever see and change their own rows; the
-- anonymous role gets no access at all.
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'exercises', 'schedules', 'routines', 'routine_exercises',
    'workouts', 'workout_exercises', 'sets'
  ] loop
    execute format(
      'create trigger %I before insert or update on public.%I
         for each row execute function public.lift_sync_stamp()',
      t || '_sync_stamp', t);

    execute format('alter table public.%I enable row level security', t);

    execute format(
      'create policy %I on public.%I for select to authenticated
         using ((select auth.uid()) = user_id)', t || ': select own', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated
         with check ((select auth.uid()) = user_id)', t || ': insert own', t);
    execute format(
      'create policy %I on public.%I for update to authenticated
         using ((select auth.uid()) = user_id)
         with check ((select auth.uid()) = user_id)', t || ': update own', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated
         using ((select auth.uid()) = user_id)', t || ': delete own', t);

    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end;
$$;
