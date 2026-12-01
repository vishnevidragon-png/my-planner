-- My Planner: private Kanban boards for each account
create table if not exists public.planner_boards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '',
  accent text not null default 'violet',
  columns jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists planner_boards_user_created_idx
  on public.planner_boards (user_id, created_at);

alter table public.planner_boards enable row level security;

drop policy if exists "Users can view own planner boards" on public.planner_boards;
create policy "Users can view own planner boards"
  on public.planner_boards for select
  using (auth.uid() = user_id);

drop policy if exists "Users can create own planner boards" on public.planner_boards;
create policy "Users can create own planner boards"
  on public.planner_boards for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own planner boards" on public.planner_boards;
create policy "Users can update own planner boards"
  on public.planner_boards for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own planner boards" on public.planner_boards;
create policy "Users can delete own planner boards"
  on public.planner_boards for delete
  using (auth.uid() = user_id);

create index if not exists planner_boards_columns_gin_idx
  on public.planner_boards using gin (columns);
