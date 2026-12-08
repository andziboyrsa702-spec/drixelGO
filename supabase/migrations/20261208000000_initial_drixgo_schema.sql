-- DrixGO Supabase foundation schema
-- Apply to the DrixGO Supabase project only after taking a database backup.
-- This creates the new schema; it does NOT import or delete Firebase data.

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'DrixGO User',
  email text not null default '',
  phone text not null default '',
  role text not null default 'passenger' check (role in ('passenger','driver','operator','admin')),
  account_status text not null default 'active' check (account_status in ('active','suspended')),
  rating numeric(3,2) not null default 5.00 check (rating between 0 and 5),
  total_trips integer not null default 0 check (total_trips >= 0),
  avatar_url text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A newly-created account is always a passenger. Elevated roles are assigned
-- only by trusted administrative tooling, never from user-editable metadata.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, email, phone, role)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'display_name',''), 'DrixGO User'),
    coalesce(new.email, ''),
    coalesce(new.phone, ''),
    'passenger'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_drixgo on auth.users;
create trigger on_auth_user_created_drixgo
after insert on auth.users
for each row execute procedure public.handle_new_auth_user();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin' and account_status = 'active'
  );
$$;

create table if not exists public.ranks (
  id text primary key,
  name text not null,
  city text not null default '',
  address text not null default '',
  lat double precision not null,
  lng double precision not null,
  bays_count integer not null default 0 check (bays_count >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.routes (
  id text primary key,
  code text not null default '',
  name text not null,
  origin_rank_id text references public.ranks(id) on delete set null,
  origin_name text not null default '',
  origin_lat double precision not null,
  origin_lng double precision not null,
  destination_name text not null,
  destination_lat double precision not null,
  destination_lng double precision not null,
  stops jsonb not null default '[]'::jsonb,
  base_fare_zar numeric(10,2) not null default 0 check (base_fare_zar >= 0),
  estimated_duration_min integer not null default 0 check (estimated_duration_min >= 0),
  distance_km numeric(10,2) not null default 0 check (distance_km >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.vehicles (
  id text primary key,
  driver_uid uuid not null references public.profiles(id),
  driver_name text not null default '',
  driver_avatar text not null default '',
  driver_rating numeric(3,2) not null default 5 check (driver_rating between 0 and 5),
  operator_uid uuid references public.profiles(id),
  operator_name text not null default '',
  registration_plate text not null,
  vehicle_model text not null default '',
  vehicle_year integer not null default 0,
  capacity integer not null check (capacity between 1 and 60),
  occupied_seats integer not null default 0 check (occupied_seats >= 0),
  reserved_seats integer not null default 0 check (reserved_seats >= 0),
  available_seats integer not null,
  occupancy_status text not null default 'empty' check (occupancy_status in ('empty','few_seats','almost_full','full')),
  is_online boolean not null default false,
  accepting_requests boolean not null default false,
  verification_status text not null default 'pending' check (verification_status in ('pending','approved','rejected','suspended')),
  route_id text references public.routes(id) on delete set null,
  route_name text not null default '',
  destination_name text not null default '',
  fare_zar numeric(10,2) not null default 0 check (fare_zar >= 0),
  lat double precision,
  lng double precision,
  heading double precision not null default 0,
  current_rank_id text references public.ranks(id) on delete set null,
  vehicle_photo_url text not null default '',
  vehicle_photos jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vehicles_seat_capacity_check check (occupied_seats + reserved_seats <= capacity),
  constraint vehicles_available_seats_check check (available_seats = capacity - occupied_seats - reserved_seats)
);

create index if not exists vehicles_driver_uid_idx on public.vehicles(driver_uid);
create index if not exists vehicles_operator_uid_idx on public.vehicles(operator_uid);
create index if not exists vehicles_route_id_idx on public.vehicles(route_id);
create index if not exists vehicles_online_idx on public.vehicles(is_online, accepting_requests);

create table if not exists public.bookings (
  id text primary key,
  passenger_uid uuid not null references public.profiles(id),
  passenger_name text not null default '',
  driver_uid uuid references public.profiles(id),
  taxi_id text references public.vehicles(id),
  operator_uid uuid references public.profiles(id),
  registration_plate text not null default '',
  route_id text references public.routes(id) on delete set null,
  route_name text not null default '',
  pickup_address text not null,
  pickup_lat double precision not null,
  pickup_lng double precision not null,
  destination_address text not null,
  destination_lat double precision not null,
  destination_lng double precision not null,
  seats_requested integer not null check (seats_requested between 1 and 60),
  fare_zar numeric(10,2) not null check (fare_zar >= 0),
  platform_fee_zar numeric(10,2) not null default 0 check (platform_fee_zar >= 0),
  driver_earnings_zar numeric(10,2) not null default 0 check (driver_earnings_zar >= 0),
  payment_method text not null check (payment_method in ('cash','card','digital_wallet')),
  payment_status text not null default 'pending' check (payment_status in ('pending','paid','refunded')),
  status text not null default 'requested' check (status in ('requested','accepted','arrived','boarded','in_progress','completed','rejected','cancelled','expired')),
  boarding_pin_hash text,
  boarding_method text not null default 'pending' check (boarding_method in ('pending','driver_confirmed','pin_verified')),
  expires_at timestamptz,
  cancellation_fee_zar numeric(10,2) not null default 0,
  cancel_reason text not null default '',
  passenger_rating numeric(3,2),
  driver_rating numeric(3,2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bookings_passenger_uid_idx on public.bookings(passenger_uid, created_at desc);
create index if not exists bookings_driver_uid_idx on public.bookings(driver_uid, created_at desc);
create index if not exists bookings_taxi_id_idx on public.bookings(taxi_id, status);

create table if not exists public.driver_documents (
  id text primary key,
  driver_uid uuid not null references public.profiles(id),
  taxi_id text references public.vehicles(id) on delete set null,
  licence_code text not null default '',
  pdp_number text not null default '',
  operating_permit_ref text not null default '',
  association_name text not null default '',
  licence_expiry date,
  review_status text not null default 'pending' check (review_status in ('pending','verified','rejected')),
  review_notes text not null default '',
  private_document_paths jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id text primary key,
  recipient_uid uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  body text not null,
  type text not null check (type in ('booking','boarding','system','safety','payout')),
  is_read boolean not null default false,
  booking_id text references public.bookings(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists notifications_recipient_created_idx on public.notifications(recipient_uid, created_at desc);

create table if not exists public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  expo_push_token text not null unique,
  platform text not null default 'unknown',
  device_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists push_tokens_user_id_idx on public.push_tokens(user_id);

create table if not exists public.incidents (
  id text primary key,
  reporter_uid uuid not null references public.profiles(id),
  reporter_name text not null default '',
  reporter_role text not null check (reporter_role in ('passenger','driver')),
  booking_id text references public.bookings(id) on delete set null,
  taxi_id text references public.vehicles(id) on delete set null,
  category text not null check (category in ('sos_emergency','safety','overcharging','lost_item','vehicle_issue','support')),
  severity text not null check (severity in ('low','medium','high','critical')),
  description text not null default '',
  lat double precision,
  lng double precision,
  status text not null default 'open' check (status in ('open','investigating','resolved')),
  admin_notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id text primary key,
  actor_uid uuid references public.profiles(id),
  actor_email text not null default '',
  action text not null,
  target_type text not null,
  target_id text not null,
  summary text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.platform_config (
  id text primary key default 'default',
  commission_percent numeric(5,2) not null default 10 check (commission_percent between 0 and 100),
  cancellation_fee_after_arrival_zar numeric(10,2) not null default 5 check (cancellation_fee_after_arrival_zar >= 0),
  request_expiry_seconds integer not null default 90 check (request_expiry_seconds between 15 and 900),
  cash_enabled boolean not null default true,
  card_enabled boolean not null default true,
  digital_wallet_enabled boolean not null default true,
  emergency_hotline text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.payments (
  id text primary key,
  provider text not null,
  booking_id text not null references public.bookings(id),
  passenger_uid uuid not null references public.profiles(id),
  amount_zar numeric(10,2) not null check (amount_zar > 0),
  status text not null default 'initiated' check (status in ('initiated','pending','paid','failed','refunded')),
  provider_reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Enable RLS everywhere. Elevated writes (verification, booking transitions,
-- payments, admin changes) are intentionally reserved for trusted server code.
do $$
declare t text;
begin
  foreach t in array array['profiles','ranks','routes','vehicles','bookings','driver_documents','notifications','push_tokens','incidents','audit_logs','platform_config','payments']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Remove the bootstrap trigger's default public grants and grant least privilege.
revoke all on public.profiles, public.ranks, public.routes, public.vehicles,
  public.bookings, public.driver_documents, public.notifications, public.push_tokens,
  public.incidents, public.audit_logs, public.platform_config, public.payments from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (display_name, phone, avatar_url, updated_at) on public.profiles to authenticated;
grant select on public.ranks, public.routes, public.platform_config to authenticated;
grant select on public.vehicles to authenticated;
grant insert (id, driver_uid, driver_name, driver_avatar, registration_plate, vehicle_model, vehicle_year, capacity, occupied_seats, reserved_seats, available_seats, route_id, route_name, destination_name, fare_zar, vehicle_photo_url, vehicle_photos) on public.vehicles to authenticated;
grant update (driver_name, driver_avatar, registration_plate, vehicle_model, vehicle_year, capacity, route_id, route_name, destination_name, fare_zar, vehicle_photo_url, vehicle_photos, updated_at) on public.vehicles to authenticated;
grant select on public.bookings to authenticated;
grant insert (id, passenger_uid, passenger_name, taxi_id, route_id, route_name, pickup_address, pickup_lat, pickup_lng, destination_address, destination_lat, destination_lng, seats_requested, fare_zar, payment_method) on public.bookings to authenticated;
grant select, insert on public.driver_documents to authenticated;
grant select on public.notifications to authenticated;
grant update (is_read) on public.notifications to authenticated;
grant select, insert, update, delete on public.push_tokens to authenticated;
grant select, insert on public.incidents to authenticated;
grant select on public.audit_logs to authenticated;
grant select on public.payments to authenticated;

-- Profile: users can read their own record; admins can read all. Updates are
-- additionally column-limited above, so users cannot promote themselves.
drop policy if exists profiles_read_self_or_admin on public.profiles;
create policy profiles_read_self_or_admin on public.profiles for select to authenticated
using (id = (select auth.uid()) or public.is_admin());
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update to authenticated
using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy if exists ranks_read_authenticated on public.ranks;
create policy ranks_read_authenticated on public.ranks for select to authenticated using (active or public.is_admin());
drop policy if exists routes_read_authenticated on public.routes;
create policy routes_read_authenticated on public.routes for select to authenticated using (active or public.is_admin());

drop policy if exists vehicles_read_authenticated on public.vehicles;
create policy vehicles_read_authenticated on public.vehicles for select to authenticated
using (verification_status = 'approved' or driver_uid = (select auth.uid()) or operator_uid = (select auth.uid()) or public.is_admin());
drop policy if exists vehicles_insert_driver_pending on public.vehicles;
create policy vehicles_insert_driver_pending on public.vehicles for insert to authenticated
with check (driver_uid = (select auth.uid()) and verification_status = 'pending' and is_online = false and accepting_requests = false);
drop policy if exists vehicles_update_owner on public.vehicles;
create policy vehicles_update_owner on public.vehicles for update to authenticated
using (driver_uid = (select auth.uid()) or operator_uid = (select auth.uid()))
with check (driver_uid = (select auth.uid()) or operator_uid = (select auth.uid()));

drop policy if exists bookings_read_participants_or_admin on public.bookings;
create policy bookings_read_participants_or_admin on public.bookings for select to authenticated
using (passenger_uid = (select auth.uid()) or driver_uid = (select auth.uid()) or operator_uid = (select auth.uid()) or public.is_admin());
drop policy if exists bookings_insert_passenger_request on public.bookings;
create policy bookings_insert_passenger_request on public.bookings for insert to authenticated
with check (passenger_uid = (select auth.uid()) and driver_uid is null and status = 'requested' and payment_status = 'pending');

drop policy if exists driver_documents_read_owner_or_admin on public.driver_documents;
create policy driver_documents_read_owner_or_admin on public.driver_documents for select to authenticated
using (driver_uid = (select auth.uid()) or public.is_admin());
drop policy if exists driver_documents_insert_owner_pending on public.driver_documents;
create policy driver_documents_insert_owner_pending on public.driver_documents for insert to authenticated
with check (driver_uid = (select auth.uid()) and review_status = 'pending');

drop policy if exists notifications_read_recipient_or_admin on public.notifications;
create policy notifications_read_recipient_or_admin on public.notifications for select to authenticated
using (recipient_uid = (select auth.uid()) or public.is_admin());
drop policy if exists notifications_mark_own_read on public.notifications;
create policy notifications_mark_own_read on public.notifications for update to authenticated
using (recipient_uid = (select auth.uid())) with check (recipient_uid = (select auth.uid()));

drop policy if exists push_tokens_manage_own on public.push_tokens;
create policy push_tokens_manage_own on public.push_tokens for all to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists incidents_read_reporter_or_admin on public.incidents;
create policy incidents_read_reporter_or_admin on public.incidents for select to authenticated
using (reporter_uid = (select auth.uid()) or public.is_admin());
drop policy if exists incidents_insert_reporter on public.incidents;
create policy incidents_insert_reporter on public.incidents for insert to authenticated
with check (reporter_uid = (select auth.uid()));

drop policy if exists audit_logs_admin_read on public.audit_logs;
create policy audit_logs_admin_read on public.audit_logs for select to authenticated using (public.is_admin());

drop policy if exists platform_config_read_authenticated on public.platform_config;
create policy platform_config_read_authenticated on public.platform_config for select to authenticated using (true);

drop policy if exists payments_read_participant_or_admin on public.payments;
create policy payments_read_participant_or_admin on public.payments for select to authenticated
using (passenger_uid = (select auth.uid()) or public.is_admin());

-- Realtime publication is enabled for the operational tables used by live maps,
-- booking updates, and notification badges. Safe to run repeatedly.
do $$
declare t text;
begin
  foreach t in array array['vehicles','bookings','notifications']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Public-facing vehicle/profile photos belong in drixgo-photos.
-- Identity, licence and permit files must use a separate PRIVATE bucket and
-- must never be placed in drixgo-photos.
drop policy if exists drixgo_photos_public_read on storage.objects;
create policy drixgo_photos_public_read on storage.objects for select
using (bucket_id = 'drixgo-photos');

drop policy if exists drixgo_photos_owner_insert on storage.objects;
create policy drixgo_photos_owner_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'drixgo-photos'
  and (
    ((storage.foldername(name))[1] = 'avatars' and (storage.foldername(name))[2] = (select auth.uid())::text)
    or
    ((storage.foldername(name))[1] = 'vehicles' and exists (
      select 1 from public.vehicles v
      where v.id = (storage.foldername(name))[2]
        and (v.driver_uid = (select auth.uid()) or v.operator_uid = (select auth.uid()))
    ))
  )
);

drop policy if exists drixgo_photos_owner_update on storage.objects;
create policy drixgo_photos_owner_update on storage.objects for update to authenticated
using (
  bucket_id = 'drixgo-photos'
  and (
    ((storage.foldername(name))[1] = 'avatars' and (storage.foldername(name))[2] = (select auth.uid())::text)
    or
    ((storage.foldername(name))[1] = 'vehicles' and exists (
      select 1 from public.vehicles v
      where v.id = (storage.foldername(name))[2]
        and (v.driver_uid = (select auth.uid()) or v.operator_uid = (select auth.uid()))
    ))
  )
)
with check (
  bucket_id = 'drixgo-photos'
  and (
    ((storage.foldername(name))[1] = 'avatars' and (storage.foldername(name))[2] = (select auth.uid())::text)
    or
    ((storage.foldername(name))[1] = 'vehicles' and exists (
      select 1 from public.vehicles v
      where v.id = (storage.foldername(name))[2]
        and (v.driver_uid = (select auth.uid()) or v.operator_uid = (select auth.uid()))
    ))
  )
);

drop policy if exists drixgo_photos_owner_delete on storage.objects;
create policy drixgo_photos_owner_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'drixgo-photos'
  and (
    ((storage.foldername(name))[1] = 'avatars' and (storage.foldername(name))[2] = (select auth.uid())::text)
    or
    ((storage.foldername(name))[1] = 'vehicles' and exists (
      select 1 from public.vehicles v
      where v.id = (storage.foldername(name))[2]
        and (v.driver_uid = (select auth.uid()) or v.operator_uid = (select auth.uid()))
    ))
  )
);
