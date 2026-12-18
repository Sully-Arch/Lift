-- Lift 0.4: the weight unit (kg or lb) chosen for each exercise in a workout.
-- Existing rows are kilograms.
alter table public.workout_exercises
  add column weight_unit text not null default 'kg'
  check (weight_unit in ('kg', 'lb'));
