-- Secure, single-use, email-bound invitations for shared planner boards.
create extension if not exists pgcrypto with schema extensions;

alter table public.planner_board_members
  add column if not exists invite_token_hash text,
  add column if not exists invite_expires_at timestamptz;

-- The old function activated invitations using email alone. Remove that path.
drop function if exists public.accept_planner_board_invites();

create or replace function public.invite_planner_board_member(p_board_id uuid, p_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
  v_token text;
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
  if exists (
    select 1 from public.planner_board_members m
    where m.board_id = p_board_id and lower(m.email) = v_email and m.status = 'active'
  ) then
    raise exception 'Этот адрес уже участник доски';
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');

  insert into public.planner_board_members
    (board_id, user_id, email, status, invite_token_hash, invite_expires_at)
  values
    (p_board_id, null, v_email, 'pending',
     encode(extensions.digest(v_token, 'sha256'), 'hex'),
     now() + interval '7 days')
  on conflict (board_id, email) do update
    set user_id = null,
        status = 'pending',
        invite_token_hash = excluded.invite_token_hash,
        invite_expires_at = excluded.invite_expires_at,
        created_at = now();

  return v_token;
end;
$$;

create or replace function public.accept_planner_board_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_board_id uuid;
  v_member_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Сначала войди в My Planner';
  end if;
  if p_token is null or length(p_token) < 40 then
    raise exception 'Ссылка приглашения недействительна';
  end if;

  select lower(email) into v_email
  from auth.users where id = auth.uid();

  select id, board_id into v_member_id, v_board_id
  from public.planner_board_members
  where invite_token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and status = 'pending'
    and invite_expires_at > now()
  for update;

  if v_member_id is null then
    raise exception 'Приглашение недействительно, уже использовано или истекло';
  end if;

  if v_email is null or not exists (
    select 1 from public.planner_board_members
    where id = v_member_id and lower(email) = v_email
  ) then
    raise exception 'Это приглашение предназначено для другого email. Войди с адресом, на который оно создано';
  end if;

  update public.planner_board_members
  set user_id = auth.uid(),
      status = 'active',
      invite_token_hash = null,
      invite_expires_at = null
  where id = v_member_id;

  return v_board_id;
end;
$$;

revoke all on function public.invite_planner_board_member(uuid,text) from public;
grant execute on function public.invite_planner_board_member(uuid,text) to authenticated;
revoke all on function public.accept_planner_board_invite(text) from public;
grant execute on function public.accept_planner_board_invite(text) to authenticated;
