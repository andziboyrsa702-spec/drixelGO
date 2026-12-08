create table if not exists public.push_receipts (
  id uuid primary key default gen_random_uuid(),
  notification_id text references public.notifications(id) on delete set null,
  user_id uuid references public.profiles(id) on delete set null,
  expo_push_token text not null default '',
  ticket_id text,
  status text not null default 'pending' check (status in ('pending','delivered_to_push_provider','error')),
  provider_message text not null default '',
  provider_error text not null default '',
  checked_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.push_receipts enable row level security;
revoke all on public.push_receipts from anon, authenticated;
grant all on public.push_receipts to service_role;
create index if not exists push_receipts_pending_idx on public.push_receipts(status,created_at) where status='pending';
