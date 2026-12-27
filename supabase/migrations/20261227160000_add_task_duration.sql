-- Add task duration while preserving existing tasks with a 30-minute default.
alter table public.tasks
  add column if not exists duration_minutes integer not null default 30;

alter table public.tasks
  drop constraint if exists tasks_duration_minutes_check;

alter table public.tasks
  add constraint tasks_duration_minutes_check
  check (duration_minutes between 5 and 1440);
