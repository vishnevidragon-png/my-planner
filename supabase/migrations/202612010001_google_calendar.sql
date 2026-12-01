-- Google Calendar integration: private OAuth credentials and stable event mapping.
create table if not exists public.google_calendar_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  google_email text,
  refresh_token text not null,
  scope text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.google_calendar_oauth_states (
  state text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.google_calendar_events (
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  google_event_id text not null,
  calendar_id text not null default 'primary',
  updated_at timestamptz not null default now(),
  primary key (user_id, task_id),
  unique (calendar_id, google_event_id)
);

alter table public.google_calendar_connections enable row level security;
alter table public.google_calendar_oauth_states enable row level security;
alter table public.google_calendar_events enable row level security;

-- Deliberately no client policies: only the trusted Edge Function may access tokens and mappings.
