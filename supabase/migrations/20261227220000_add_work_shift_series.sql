alter table public.work_shifts
  add column if not exists series_id uuid,
  add column if not exists series_pattern text not null default 'once'
    check (series_pattern in ('once','2/2','5/2','3/3','custom'));
create index if not exists work_shifts_series_idx
  on public.work_shifts (user_id, series_id, shift_date)
  where series_id is not null;
grant select, insert, update, delete on public.work_shifts to authenticated;
grant all on public.work_shifts to service_role;
