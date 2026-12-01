-- Unified reminders and in-app notification foundation for My Planner.
-- Delivery workers (email/push) will use the Supabase service role and bypass RLS.

create table if not exists public.user_notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  in_app_enabled boolean not null default true,
  email_enabled boolean not null default false,
  push_enabled boolean not null default false,
  google_calendar_enabled boolean not null default true,
  default_reminder_minutes integer not null default 60
    check (default_reminder_minutes in (0, 15, 30, 60, 180, 1440, 4320)),
  updated_at timestamptz not null default now()
);

create table if not exists public.notification_reminder_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_type text not null check (source_type in ('task', 'board_card')),
  source_id uuid not null,
  board_id uuid references public.planner_boards(id) on delete cascade,
  title text not null,
  due_at timestamptz not null,
  remind_at timestamptz not null,
  channels text[] not null default array['in_app']::text[],
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'sent', 'cancelled', 'failed')),
  dedupe_key text not null unique,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (cardinality(channels) > 0),
  check (channels <@ array['in_app', 'email', 'push', 'google_calendar']::text[])
);

create index if not exists notification_reminder_jobs_due_idx
  on public.notification_reminder_jobs (status, remind_at)
  where status = 'pending';

create index if not exists notification_reminder_jobs_user_idx
  on public.notification_reminder_jobs (user_id, remind_at desc);

create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reminder_job_id uuid references public.notification_reminder_jobs(id) on delete set null,
  title text not null,
  body text not null,
  notification_type text not null default 'reminder'
    check (notification_type in ('reminder', 'overdue', 'system')),
  source_type text check (source_type in ('task', 'board_card')),
  source_id uuid,
  due_at timestamptz,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists user_notifications_inbox_idx
  on public.user_notifications (user_id, created_at desc);

alter table public.user_notification_preferences enable row level security;
alter table public.notification_reminder_jobs enable row level security;
alter table public.user_notifications enable row level security;

drop policy if exists "Users manage own notification preferences" on public.user_notification_preferences;
create policy "Users manage own notification preferences"
  on public.user_notification_preferences for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users view own reminder jobs" on public.notification_reminder_jobs;
create policy "Users view own reminder jobs"
  on public.notification_reminder_jobs for select
  using (auth.uid() = user_id);

drop policy if exists "Users create own reminder jobs" on public.notification_reminder_jobs;
create policy "Users create own reminder jobs"
  on public.notification_reminder_jobs for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users update own reminder jobs" on public.notification_reminder_jobs;
create policy "Users update own reminder jobs"
  on public.notification_reminder_jobs for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users delete own reminder jobs" on public.notification_reminder_jobs;
create policy "Users delete own reminder jobs"
  on public.notification_reminder_jobs for delete
  using (auth.uid() = user_id);

drop policy if exists "Users view own notifications" on public.user_notifications;
create policy "Users view own notifications"
  on public.user_notifications for select
  using (auth.uid() = user_id);

drop policy if exists "Users mark own notifications as read" on public.user_notifications;
create policy "Users mark own notifications as read"
  on public.user_notifications for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users delete own notifications" on public.user_notifications;
create policy "Users delete own notifications"
  on public.user_notifications for delete
  using (auth.uid() = user_id);

-- New users receive safe defaults: in-app on, external delivery off until configured.
create or replace function public.create_user_notification_preferences()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_notification_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_notification_preferences on auth.users;
create trigger on_auth_user_notification_preferences
  after insert on auth.users
  for each row execute procedure public.create_user_notification_preferences();

insert into public.user_notification_preferences (user_id)
select id from auth.users
on conflict (user_id) do nothing;
