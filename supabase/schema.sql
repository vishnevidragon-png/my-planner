-- My Planner: user profiles and private tasks
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text not null default '',
  task_date date not null,
  task_time time not null default '12:00',
  duration_minutes integer not null default 30 check (duration_minutes between 5 and 1440),
  category text not null default 'Личное',
  priority text not null default 'Средний'
    check (priority in ('Низкий', 'Средний', 'Высокий')),
  done boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists tasks_user_date_idx
  on public.tasks (user_id, task_date, task_time);

alter table public.profiles enable row level security;
alter table public.tasks enable row level security;

drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

drop policy if exists "Users can view own tasks" on public.tasks;
create policy "Users can view own tasks"
  on public.tasks for select
  using (auth.uid() = user_id);

drop policy if exists "Users can create own tasks" on public.tasks;
create policy "Users can create own tasks"
  on public.tasks for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own tasks" on public.tasks;
create policy "Users can update own tasks"
  on public.tasks for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own tasks" on public.tasks;
create policy "Users can delete own tasks"
  on public.tasks for delete
  using (auth.uid() = user_id);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();


-- Private Kanban boards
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
