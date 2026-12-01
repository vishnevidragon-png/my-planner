-- Shared Kanban boards: membership, invitations by email, and scoped access
create table if not exists public.planner_board_members (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.planner_boards(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  email text not null,
  status text not null default 'pending' check (status in ('pending','active')),
  created_at timestamptz not null default now(),
  unique (board_id, email)
);

create index if not exists planner_board_members_user_idx
  on public.planner_board_members (user_id, board_id);

alter table public.planner_board_members enable row level security;

create or replace function public.is_planner_board_owner(p_board_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.planner_boards b
    where b.id = p_board_id and b.user_id = auth.uid()
  );
$$;

create or replace function public.is_planner_board_member(p_board_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.planner_board_members m
    where m.board_id = p_board_id
      and m.user_id = auth.uid()
      and m.status = 'active'
  );
$$;

drop policy if exists "Users can view own planner boards" on public.planner_boards;
drop policy if exists "Board owners and members can view planner boards" on public.planner_boards;
create policy "Board owners and members can view planner boards"
  on public.planner_boards for select
  using (auth.uid() = user_id or public.is_planner_board_member(id));

drop policy if exists "Users can update own planner boards" on public.planner_boards;
drop policy if exists "Board owners and members can update planner boards" on public.planner_boards;
create policy "Board owners and members can update planner boards"
  on public.planner_boards for update
  using (auth.uid() = user_id or public.is_planner_board_member(id))
  with check (auth.uid() = user_id or public.is_planner_board_member(id));

drop policy if exists "Users can view own planner board memberships" on public.planner_board_members;
drop policy if exists "Board owners and members can view memberships" on public.planner_board_members;
create policy "Board owners and members can view memberships"
  on public.planner_board_members for select
  using (auth.uid() = user_id or public.is_planner_board_owner(board_id) or public.is_planner_board_member(board_id));

drop policy if exists "Users can create own planner board memberships" on public.planner_board_members;
drop policy if exists "Users can update own planner board memberships" on public.planner_board_members;
drop policy if exists "Users can delete own planner board memberships" on public.planner_board_members;

create or replace function public.invite_planner_board_member(p_board_id uuid, p_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
  v_user_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Необходим вход в аккаунт';
  end if;
  if not public.is_planner_board_owner(p_board_id) then
    raise exception 'Приглашать участников может только владелец доски';
  end if;
  if v_email is null or v_email = '' or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Укажи корректный email';
  end if;
  if lower(coalesce((select email from auth.users where id = auth.uid()),'')) = v_email then
    raise exception 'Это твой аккаунт — ты уже владелец доски';
  end if;

  select id into v_user_id from auth.users where lower(email) = v_email limit 1;

  insert into public.planner_board_members (board_id, user_id, email, status)
  values (p_board_id, v_user_id, v_email, case when v_user_id is null then 'pending' else 'active' end)
  on conflict (board_id, email) do update
    set user_id = excluded.user_id, status = excluded.status;

  if v_user_id is null then
    return 'pending';
  end if;
  return 'active';
end;
$$;

create or replace function public.accept_planner_board_invites()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_count integer;
begin
  if auth.uid() is null then
    return 0;
  end if;
  select lower(email) into v_email from auth.users where id = auth.uid();
  update public.planner_board_members
    set user_id = auth.uid(), status = 'active'
    where lower(email) = v_email and status = 'pending';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.remove_planner_board_member(p_member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_board_id uuid;
begin
  select board_id into v_board_id
  from public.planner_board_members where id = p_member_id;
  if v_board_id is null or not public.is_planner_board_owner(v_board_id) then
    raise exception 'Удалять участников может только владелец доски';
  end if;
  delete from public.planner_board_members where id = p_member_id;
end;
$$;

revoke all on function public.invite_planner_board_member(uuid,text) from public;
grant execute on function public.invite_planner_board_member(uuid,text) to authenticated;
revoke all on function public.accept_planner_board_invites() from public;
grant execute on function public.accept_planner_board_invites() to authenticated;
revoke all on function public.remove_planner_board_member(uuid) from public;
grant execute on function public.remove_planner_board_member(uuid) to authenticated;

create or replace function public.prevent_planner_board_owner_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id <> old.user_id then
    raise exception 'Владельца доски нельзя изменить';
  end if;
  return new;
end;
$$;

drop trigger if exists planner_board_owner_immutable on public.planner_boards;
create trigger planner_board_owner_immutable
  before update of user_id on public.planner_boards
  for each row execute function public.prevent_planner_board_owner_change();
