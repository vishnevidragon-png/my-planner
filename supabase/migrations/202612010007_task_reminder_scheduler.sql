-- Server-side reminder scheduling for personal tasks.
-- In-app delivery runs from pg_cron even when the Planner website is closed.
alter table public.user_notification_preferences
  add column if not exists time_zone text not null default 'UTC';

alter table public.notification_reminder_jobs
  add column if not exists delivered_channels text[] not null default '{}'::text[];

create index if not exists notification_reminder_jobs_due_delivery_idx
  on public.notification_reminder_jobs (remind_at)
  where status = 'pending' and 'in_app' = any(channels);

create or replace function public.schedule_task_reminder(p_task_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.tasks%rowtype;
  v_pref public.user_notification_preferences%rowtype;
  v_channels text[] := '{}'::text[];
  v_due_at timestamptz;
  v_remind_at timestamptz;
  v_minutes integer;
  v_dedupe text;
begin
  select * into v_task from public.tasks where id = p_task_id;
  if not found then
    update public.notification_reminder_jobs
      set status = 'cancelled', updated_at = now()
      where source_type = 'task' and source_id = p_task_id and status = 'pending';
    return;
  end if;

  update public.notification_reminder_jobs
    set status = 'cancelled', updated_at = now()
    where source_type = 'task' and source_id = p_task_id and status = 'pending';

  if v_task.done then return; end if;

  select * into v_pref
    from public.user_notification_preferences
    where user_id = v_task.user_id;

  if not found then
    insert into public.user_notification_preferences (user_id)
      values (v_task.user_id)
      on conflict (user_id) do nothing;
    select * into v_pref from public.user_notification_preferences where user_id = v_task.user_id;
  end if;

  if v_pref.in_app_enabled then v_channels := array_append(v_channels, 'in_app'); end if;
  if v_pref.email_enabled then v_channels := array_append(v_channels, 'email'); end if;
  if v_pref.push_enabled then v_channels := array_append(v_channels, 'push'); end if;
  if cardinality(v_channels) = 0 then return; end if;

  v_minutes := v_pref.default_reminder_minutes;
  v_due_at := (v_task.task_date + v_task.task_time) at time zone coalesce(nullif(v_pref.time_zone, ''), 'UTC');
  v_remind_at := greatest(now(), v_due_at - make_interval(mins => v_minutes));
  v_dedupe := 'task:' || v_task.id::text || ':' || extract(epoch from v_due_at)::bigint::text || ':' || v_minutes::text;

  insert into public.notification_reminder_jobs (
    user_id, source_type, source_id, title, due_at, remind_at, channels, delivered_channels, status, dedupe_key, updated_at
  ) values (
    v_task.user_id, 'task', v_task.id, v_task.title, v_due_at, v_remind_at, v_channels, '{}'::text[], 'pending', v_dedupe, now()
  )
  on conflict (dedupe_key) do update
    set title = excluded.title,
        due_at = excluded.due_at,
        remind_at = excluded.remind_at,
        channels = excluded.channels,
        delivered_channels = '{}'::text[],
        status = 'pending',
        last_error = null,
        updated_at = now()
    where public.notification_reminder_jobs.status <> 'sent';
end;
$$;

create or replace function public.handle_task_reminder_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform public.schedule_task_reminder(old.id);
    return old;
  end if;
  perform public.schedule_task_reminder(new.id);
  return new;
end;
$$;

drop trigger if exists tasks_schedule_reminder on public.tasks;
create trigger tasks_schedule_reminder
  after insert or update of title, task_date, task_time, done, user_id or delete
  on public.tasks
  for each row execute function public.handle_task_reminder_change();

create or replace function public.handle_notification_preferences_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task record;
begin
  for v_task in select id from public.tasks where user_id = new.user_id loop
    perform public.schedule_task_reminder(v_task.id);
  end loop;
  return new;
end;
$$;

drop trigger if exists notification_preferences_reschedule_tasks on public.user_notification_preferences;
create trigger notification_preferences_reschedule_tasks
  after insert or update of in_app_enabled, email_enabled, push_enabled, default_reminder_minutes, time_zone
  on public.user_notification_preferences
  for each row execute function public.handle_notification_preferences_change();

create or replace function public.deliver_due_in_app_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job record;
  v_count integer := 0;
begin
  for v_job in
    select j.*
    from public.notification_reminder_jobs j
    where j.status = 'pending'
      and j.remind_at <= now()
      and 'in_app' = any(j.channels)
      and not ('in_app' = any(j.delivered_channels))
    order by j.remind_at
    for update skip locked
  loop
    insert into public.user_notifications (
      user_id, reminder_job_id, title, body, notification_type, source_type, source_id, due_at
    ) values (
      v_job.user_id,
      v_job.id,
      'Скоро срок задачи',
      '«' || v_job.title || '» — наступает время выполнения.',
      'reminder',
      v_job.source_type,
      v_job.source_id,
      v_job.due_at
    )
    on conflict (reminder_job_id) where reminder_job_id is not null do nothing;

    update public.notification_reminder_jobs
      set delivered_channels = array_append(delivered_channels, 'in_app'),
          status = case
            when channels <@ array_append(delivered_channels, 'in_app') then 'sent'
            else 'pending'
          end,
          sent_at = case
            when channels <@ array_append(delivered_channels, 'in_app') then now()
            else sent_at
          end,
          updated_at = now()
      where id = v_job.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.schedule_task_reminder(uuid) from public;
revoke all on function public.handle_task_reminder_change() from public;
revoke all on function public.handle_notification_preferences_change() from public;
revoke all on function public.deliver_due_in_app_reminders() from public;
grant execute on function public.deliver_due_in_app_reminders() to service_role;

create unique index if not exists user_notifications_reminder_job_unique
  on public.user_notifications (reminder_job_id)
  where reminder_job_id is not null;

-- Supabase projects provide pg_cron; the job runs once per minute.
create extension if not exists pg_cron with schema pg_catalog;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid)
      from cron.job
      where jobname = 'my-planner-deliver-in-app-reminders';
    perform cron.schedule(
      'my-planner-deliver-in-app-reminders',
      '* * * * *',
      'select public.deliver_due_in_app_reminders();'
    );
  end if;
end;
$$;
