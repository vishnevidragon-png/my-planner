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
returns trigger language plpgsql set search_path = '' as $$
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
$$;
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
