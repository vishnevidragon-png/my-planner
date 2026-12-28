alter table public.tasks
  add column if not exists repeat_type text not null default 'none'
    check (repeat_type in ('none','daily','weekly','monthly')),
  add column if not exists repeat_interval integer not null default 1
    check (repeat_interval between 1 and 365),
  add column if not exists repeat_until date;

alter table public.tasks
  drop constraint if exists tasks_repeat_until_valid;
alter table public.tasks
  add constraint tasks_repeat_until_valid
  check (repeat_until is null or repeat_until >= task_date);

create index if not exists tasks_user_repeat_idx
  on public.tasks (user_id, repeat_type, task_date)
  where repeat_type <> 'none';

grant select, insert, update, delete on public.tasks to authenticated;
