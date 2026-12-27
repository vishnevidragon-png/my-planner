create table if not exists public.task_subtasks (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 300),
  done boolean not null default false,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists task_subtasks_task_position_idx
  on public.task_subtasks (task_id, position, created_at);

alter table public.task_subtasks enable row level security;

drop policy if exists "Users can view own task subtasks" on public.task_subtasks;
create policy "Users can view own task subtasks"
  on public.task_subtasks for select to authenticated
  using ((select auth.uid()) = user_id and exists (
    select 1 from public.tasks t where t.id = task_id and t.user_id = (select auth.uid())
  ));

drop policy if exists "Users can create own task subtasks" on public.task_subtasks;
create policy "Users can create own task subtasks"
  on public.task_subtasks for insert to authenticated
  with check ((select auth.uid()) = user_id and exists (
    select 1 from public.tasks t where t.id = task_id and t.user_id = (select auth.uid())
  ));

drop policy if exists "Users can update own task subtasks" on public.task_subtasks;
create policy "Users can update own task subtasks"
  on public.task_subtasks for update to authenticated
  using ((select auth.uid()) = user_id and exists (
    select 1 from public.tasks t where t.id = task_id and t.user_id = (select auth.uid())
  ))
  with check ((select auth.uid()) = user_id and exists (
    select 1 from public.tasks t where t.id = task_id and t.user_id = (select auth.uid())
  ));

drop policy if exists "Users can delete own task subtasks" on public.task_subtasks;
create policy "Users can delete own task subtasks"
  on public.task_subtasks for delete to authenticated
  using ((select auth.uid()) = user_id and exists (
    select 1 from public.tasks t where t.id = task_id and t.user_id = (select auth.uid())
  ));

revoke all on public.task_subtasks from anon;
grant select, insert, update, delete on public.task_subtasks to authenticated;
grant all on public.task_subtasks to service_role;
