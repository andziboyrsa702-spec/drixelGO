-- Cross-reference legacy Firebase identities to Supabase Auth UUIDs.
-- This is intentionally server-only: never grant client access to this table.

create table if not exists public.firebase_uid_map (
  firebase_uid text primary key,
  supabase_user_id uuid not null unique references auth.users(id) on delete cascade,
  migrated_at timestamptz not null default now()
);

alter table public.firebase_uid_map enable row level security;
revoke all on public.firebase_uid_map from anon, authenticated;
