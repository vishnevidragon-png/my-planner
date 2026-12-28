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
  archived_at timestamptz,
  task_date date not null,
  task_time time not null default '12:00',
  duration_minutes integer not null default 30 check (duration_minutes between 5 and 1440),
  category text not null default 'Личное',
  priority text not null default 'Средний'
    check (priority in ('Низкий', 'Средний', 'Высокий')),
  done boolean not null default false,
  repeat_type text not null default 'none' check (repeat_type in ('none','daily','weekly','monthly')),
  repeat_interval integer not null default 1 check (repeat_interval between 1 and 365),
  repeat_until date,
  constraint tasks_repeat_until_valid check (repeat_until is null or repeat_until >= task_date),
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


-- Work shifts
create table if not exists public.work_shifts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Рабочая смена' check (char_length(title) between 1 and 120),
  workplace text not null default '',
  shift_date date not null,
  start_time time not null,
  end_date date not null,
  end_time time not null,
  break_minutes integer not null default 0 check (break_minutes between 0 and 720),
  pay_type text not null default 'none' check (pay_type in ('none','hourly','per_shift')),
  hourly_rate numeric(12,2),
  shift_rate numeric(12,2),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint work_shifts_valid_range check ((end_date > shift_date) or (end_date = shift_date and end_time > start_time))
);
create index if not exists work_shifts_user_date_idx on public.work_shifts (user_id, shift_date, start_time);
alter table public.work_shifts
  add column if not exists series_id uuid,
  add column if not exists series_pattern text not null default 'once'
    check (series_pattern in ('once','2/2','5/2','3/3','custom'));
create index if not exists work_shifts_series_idx
  on public.work_shifts (user_id, series_id, shift_date)
  where series_id is not null;
alter table public.work_shifts enable row level security;
drop policy if exists "Users can view own work shifts" on public.work_shifts;
create policy "Users can view own work shifts" on public.work_shifts for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can create own work shifts" on public.work_shifts;
create policy "Users can create own work shifts" on public.work_shifts for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users can update own work shifts" on public.work_shifts;
create policy "Users can update own work shifts" on public.work_shifts for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Users can delete own work shifts" on public.work_shifts;
create policy "Users can delete own work shifts" on public.work_shifts for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.work_shifts from anon;
grant select, insert, update, delete on public.work_shifts to authenticated;
grant all on public.work_shifts to service_role;
-- Finance transactions and savings goals
create table if not exists public.finance_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_type text not null check (entry_type in ('income','expense')),
  title text not null check (char_length(title) between 1 and 160),
  amount numeric(12,2) not null check (amount > 0),
  category text not null default 'Другое',
  transaction_date date not null default current_date,
  status text not null default 'actual' check (status in ('planned','actual')),
  is_paid boolean not null default true,
  notes text not null default '',
  source_shift_id uuid references public.work_shifts(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists finance_transactions_user_date_idx
  on public.finance_transactions (user_id, transaction_date desc, created_at desc);
create unique index if not exists finance_transactions_source_shift_uidx
  on public.finance_transactions (source_shift_id) where source_shift_id is not null;
alter table public.finance_transactions enable row level security;
drop policy if exists "Users can view own finance transactions" on public.finance_transactions;
create policy "Users can view own finance transactions" on public.finance_transactions for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can create own finance transactions" on public.finance_transactions;
create policy "Users can create own finance transactions" on public.finance_transactions for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users can update own finance transactions" on public.finance_transactions;
create policy "Users can update own finance transactions" on public.finance_transactions for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Users can delete own finance transactions" on public.finance_transactions;
create policy "Users can delete own finance transactions" on public.finance_transactions for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.finance_transactions from anon;
grant select, insert, update, delete on public.finance_transactions to authenticated;
grant all on public.finance_transactions to service_role;

create table if not exists public.finance_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  target_amount numeric(12,2) not null check (target_amount > 0),
  current_amount numeric(12,2) not null default 0 check (current_amount >= 0),
  target_date date,
  category text not null default 'Накопления',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists finance_goals_user_created_idx on public.finance_goals (user_id, created_at desc);
alter table public.finance_goals enable row level security;
drop policy if exists "Users can view own finance goals" on public.finance_goals;
create policy "Users can view own finance goals" on public.finance_goals for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can create own finance goals" on public.finance_goals;
create policy "Users can create own finance goals" on public.finance_goals for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users can update own finance goals" on public.finance_goals;
create policy "Users can update own finance goals" on public.finance_goals for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Users can delete own finance goals" on public.finance_goals;
create policy "Users can delete own finance goals" on public.finance_goals for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.finance_goals from anon;
grant select, insert, update, delete on public.finance_goals to authenticated;
grant all on public.finance_goals to service_role;

create or replace function public.sync_work_shift_finance_transaction()
returns trigger language plpgsql set search_path = '' as $
declare expected_amount numeric(12,2);
begin
  if tg_op = 'DELETE' then
    delete from public.finance_transactions where source_shift_id = old.id and status = 'planned';
    return old;
  end if;
  expected_amount := null;
  if new.pay_type = 'hourly' and new.hourly_rate is not null then
    expected_amount := round(greatest(
      extract(epoch from ((new.end_date + new.end_time) - (new.shift_date + new.start_time))) / 3600.0
      - new.break_minutes::numeric / 60.0, 0
    ) * new.hourly_rate, 2);
  elsif new.pay_type = 'per_shift' and new.shift_rate is not null then
    expected_amount := new.shift_rate;
  end if;
  if expected_amount is not null and expected_amount > 0 then
    insert into public.finance_transactions
      (user_id, entry_type, title, amount, category, transaction_date, status, is_paid, notes, source_shift_id)
    values
      (new.user_id, 'income', 'Планируемая оплата: ' || new.title, expected_amount, 'Работа', new.shift_date, 'planned', false, coalesce(new.workplace,''), new.id)
    on conflict (source_shift_id) where source_shift_id is not null
    do update set title=excluded.title, amount=excluded.amount, transaction_date=excluded.transaction_date,
      category=excluded.category, notes=excluded.notes, updated_at=now()
    where public.finance_transactions.status='planned';
  else
    delete from public.finance_transactions where source_shift_id=new.id and status='planned';
  end if;
  return new;
end;
$;
drop trigger if exists work_shifts_sync_finance on public.work_shifts;
create trigger work_shifts_sync_finance after insert or update on public.work_shifts for each row execute function public.sync_work_shift_finance_transaction();
drop trigger if exists work_shifts_remove_planned_finance on public.work_shifts;
create trigger work_shifts_remove_planned_finance before delete on public.work_shifts for each row execute function public.sync_work_shift_finance_transaction();
revoke all on function public.sync_work_shift_finance_transaction() from public, anon, authenticated;

insert into public.finance_transactions
  (user_id, entry_type, title, amount, category, transaction_date, status, is_paid, notes, source_shift_id)
select s.user_id, 'income', 'Планируемая оплата: ' || s.title,
  case when s.pay_type='hourly' and s.hourly_rate is not null then
    round(greatest(extract(epoch from ((s.end_date+s.end_time)-(s.shift_date+s.start_time)))/3600.0-s.break_minutes::numeric/60.0,0)*s.hourly_rate,2)
  when s.pay_type='per_shift' and s.shift_rate is not null then s.shift_rate else 0 end,
  'Работа',s.shift_date,'planned',false,coalesce(s.workplace,''),s.id
from public.work_shifts s
where s.pay_type in ('hourly','per_shift')
  and ((s.pay_type='hourly' and s.hourly_rate is not null) or (s.pay_type='per_shift' and s.shift_rate is not null))
  and ((s.pay_type='hourly' and greatest(extract(epoch from ((s.end_date+s.end_time)-(s.shift_date+s.start_time)))/3600.0-s.break_minutes::numeric/60.0,0)*s.hourly_rate>0)
    or (s.pay_type='per_shift' and s.shift_rate>0))
on conflict (source_shift_id) where source_shift_id is not null do nothing;

-- Task subtasks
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

create index if not exists tasks_user_repeat_idx on public.tasks (user_id, repeat_type, task_date) where repeat_type <> 'none';
