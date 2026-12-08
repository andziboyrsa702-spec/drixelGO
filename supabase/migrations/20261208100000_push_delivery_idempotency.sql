-- Deduplicate notification webhook retries per device token.
create table if not exists public.push_delivery_attempts (
  notification_id text not null references public.notifications(id) on delete cascade,
  expo_push_token text not null,
  status text not null default 'sending' check (status in ('sending','pending','error')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(notification_id,expo_push_token)
);
alter table public.push_delivery_attempts enable row level security;
revoke all on public.push_delivery_attempts from anon, authenticated;
grant all on public.push_delivery_attempts to service_role;
