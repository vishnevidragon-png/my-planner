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

alter table public.work_shifts
  add column if not exists series_id uuid,
  add column if not exists series_pattern text not null default 'once'
    check (series_pattern in ('once','2/2','5/2','3/3','custom'));
create index if not exists work_shifts_series_idx
  on public.work_shifts (user_id, series_id, shift_date)
  where series_id is not null;
