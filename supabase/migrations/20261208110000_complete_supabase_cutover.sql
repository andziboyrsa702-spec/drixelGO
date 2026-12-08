-- Complete Supabase-only cutover migration for DrixGO.
-- Fixes pgcrypto search_path, adds missing columns/indexes/triggers/buckets/realtime tables,
-- tightens RLS/direct write grants, and adds complete Driver, Passenger, Incident, Rating,
-- Push Token, and Admin RPCs.

create extension if not exists pgcrypto;

-- 1. Schema enhancements & indexes
alter table public.driver_documents
  add column if not exists driver_age integer
  check (driver_age is null or (driver_age between 18 and 100));

create index if not exists driver_documents_driver_created_idx
  on public.driver_documents (driver_uid, created_at desc);

alter table public.bookings
  add column if not exists pin_attempts integer not null default 0
  check (pin_attempts >= 0);

create table if not exists public.vehicle_seat_events (
  vehicle_id text not null references public.vehicles (id) on delete cascade,
  event_id text not null,
  delta integer not null check (delta in (-1, 1)),
  created_at timestamptz not null default now(),
  primary key (vehicle_id, event_id)
);

alter table public.vehicle_seat_events enable row level security;
revoke all on public.vehicle_seat_events from public, anon, authenticated;

create index if not exists payments_booking_id_idx
  on public.payments (booking_id);

create index if not exists payments_passenger_created_idx
  on public.payments (passenger_uid, created_at desc);

create unique index if not exists payments_one_paid_per_booking_idx
  on public.payments (booking_id)
  where status = 'paid';

-- Seed default platform configuration idempotently
insert into public.platform_config (
  id,
  commission_percent,
  cancellation_fee_after_arrival_zar,
  request_expiry_seconds,
  cash_enabled,
  card_enabled,
  digital_wallet_enabled,
  emergency_hotline
)
values ('default', 10, 5, 90, true, true, true, '10111')
on conflict (id) do nothing;

-- Ensure public photos storage bucket exists with strict MIME and size constraints
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'drixgo-photos',
  'drixgo-photos',
  true,
  8388608,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Expand private KYC storage policies to allow {uid}/{vehicle_id}/... or {uid}/general/...
drop policy if exists "drixgo_kyc_driver_upload_own" on storage.objects;
create policy "drixgo_kyc_driver_upload_own"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'drixgo-kyc-private'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (
    (storage.foldername(name))[2] = 'general'
    or exists (
      select 1
      from public.vehicles v
      where v.id = (storage.foldername(name))[2]
        and v.driver_uid = (select auth.uid())
    )
  )
);

drop policy if exists "drixgo_kyc_driver_update_own" on storage.objects;
create policy "drixgo_kyc_driver_update_own"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'drixgo-kyc-private'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'drixgo-kyc-private'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (
    (storage.foldername(name))[2] = 'general'
    or exists (
      select 1
      from public.vehicles v
      where v.id = (storage.foldername(name))[2]
        and v.driver_uid = (select auth.uid())
    )
  )
);

-- Attach set_updated_at trigger idempotently to all tables with updated_at
do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'profiles',
    'ranks',
    'routes',
    'vehicles',
    'bookings',
    'driver_documents',
    'push_tokens',
    'incidents',
    'platform_config',
    'payments',
    'push_delivery_attempts'
  ]
  loop
    execute format('drop trigger if exists set_%I_updated_at on public.%I;', v_table, v_table);
    execute format(
      'create trigger set_%I_updated_at before update on public.%I for each row execute function public.set_updated_at();',
      v_table,
      v_table
    );
  end loop;
end;
$$;

-- Add remaining operational tables to supabase_realtime publication idempotently
do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'routes',
    'ranks',
    'driver_documents',
    'incidents',
    'profiles',
    'audit_logs',
    'platform_config',
    'payments'
  ]
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I;', v_table);
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end loop;
end;
$$;

-- 2. Auth & helper functions
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, email, phone, role, account_status)
  values (
    new.id,
    left(coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      'DrixGO User'
    ), 100),
    coalesce(new.email, ''),
    left(coalesce(
      nullif(trim(new.phone), ''),
      nullif(trim(new.raw_user_meta_data ->> 'phone'), ''),
      ''
    ), 40),
    'passenger',
    'active'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function public.handle_auth_user_email_updated()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is distinct from old.email then
    update public.profiles
    set email = coalesce(new.email, ''),
        updated_at = now()
    where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_email_updated_drixgo on auth.users;
create trigger on_auth_user_email_updated_drixgo
after update of email on auth.users
for each row execute function public.handle_auth_user_email_updated();

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.account_status = 'active'
  );
$$;

create or replace function public.compute_occupancy_status(
  p_occupied integer,
  p_reserved integer,
  p_capacity integer
)
returns text
language sql
immutable
as $$
  select case
    when p_capacity <= 0 then 'full'
    when (greatest(0, p_occupied) + greatest(0, p_reserved)) = 0 then 'empty'
    when (greatest(0, p_occupied) + greatest(0, p_reserved))::numeric / p_capacity >= 0.85 then 'full'
    when (greatest(0, p_occupied) + greatest(0, p_reserved))::numeric / p_capacity >= 0.60 then 'almost_full'
    else 'few_seats'
  end;
$$;

-- 3. Tighten direct table write grants & RLS (route sensitive writes through RPCs)
drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self"
on public.profiles
for update
to authenticated
using (id = (select auth.uid()) and account_status = 'active')
with check (id = (select auth.uid()) and account_status = 'active');

revoke insert on public.bookings from authenticated;
drop policy if exists "bookings_insert_passenger_request" on public.bookings;

revoke insert, update on public.vehicles from authenticated;
drop policy if exists "vehicles_insert_driver_pending" on public.vehicles;
drop policy if exists "vehicles_update_owner" on public.vehicles;

revoke insert on public.driver_documents from authenticated;
drop policy if exists "driver_documents_insert_owner_pending" on public.driver_documents;

revoke insert on public.incidents from authenticated;
drop policy if exists "incidents_insert_reporter" on public.incidents;

-- Allow operators to view driver_documents for vehicles assigned to them
drop policy if exists "driver_documents_read_owner_or_admin" on public.driver_documents;
create policy "driver_documents_read_owner_or_admin"
on public.driver_documents
for select
to authenticated
using (
  driver_uid = (select auth.uid())
  or public.is_admin()
  or exists (
    select 1 from public.vehicles v
    where v.id = driver_documents.taxi_id
      and v.operator_uid = (select auth.uid())
  )
);

-- 4. Push token RPCs (safe shared-device handoff)
create or replace function public.register_push_token(
  p_expo_push_token text,
  p_platform text default 'unknown',
  p_device_id text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_token text := trim(coalesce(p_expo_push_token, ''));
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'Active authenticated account required' using errcode = '28000';
  end if;
  if length(v_token) < 10 or length(v_token) > 256 then
    raise exception 'Invalid push token';
  end if;

  insert into public.push_tokens (user_id, expo_push_token, platform, device_id, updated_at)
  values (
    v_uid,
    v_token,
    case when p_platform in ('ios', 'android', 'web') then p_platform else 'unknown' end,
    left(nullif(trim(coalesce(p_device_id, '')), ''), 128),
    now()
  )
  on conflict (expo_push_token) do update
  set user_id = excluded.user_id,
      platform = excluded.platform,
      device_id = coalesce(excluded.device_id, public.push_tokens.device_id),
      updated_at = now();
end;
$$;

revoke all on function public.register_push_token(text, text, text) from public, anon;
grant execute on function public.register_push_token(text, text, text) to authenticated;

create or replace function public.unregister_push_token(
  p_expo_push_token text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  delete from public.push_tokens
  where user_id = v_uid
    and expo_push_token = trim(coalesce(p_expo_push_token, ''));
end;
$$;

revoke all on function public.unregister_push_token(text) from public, anon;
grant execute on function public.unregister_push_token(text) to authenticated;

-- 5. Fix & harden Driver GPS RPC
create or replace function public.update_driver_vehicle_location(
  p_vehicle_id text,
  p_lat double precision,
  p_lng double precision,
  p_heading double precision default 0
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_heading double precision;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Active authenticated account required' using errcode = '28000';
  end if;

  if p_vehicle_id is null or length(trim(p_vehicle_id)) = 0
     or p_lat is null or p_lng is null
     or p_lat < -90 or p_lat > 90
     or p_lng < -180 or p_lng > 180 then
    raise exception 'Invalid vehicle location';
  end if;

  v_heading := case
    when p_heading is null or p_heading < 0 or p_heading > 360 then 0
    else p_heading
  end;

  update public.vehicles
  set lat = p_lat,
      lng = p_lng,
      heading = v_heading,
      updated_at = now()
  where id = p_vehicle_id
    and driver_uid = auth.uid()
    and verification_status = 'approved'
    and is_online = true;

  if not found then
    raise exception 'Vehicle not found, not owned by this driver, or not online'
      using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.update_driver_vehicle_location(text, double precision, double precision, double precision) from public, anon;
grant execute on function public.update_driver_vehicle_location(text, double precision, double precision, double precision) to authenticated;

-- 6. Fix & harden Atomic Seat Request RPC (search_path = public, extensions + driver notification + occupancy_status)
create or replace function public.create_taxi_seat_request(
  p_booking_id text,
  p_taxi_id text,
  p_passenger_name text,
  p_pickup_address text,
  p_pickup_lat double precision,
  p_pickup_lng double precision,
  p_destination_address text,
  p_destination_lat double precision,
  p_destination_lng double precision,
  p_seats_requested integer,
  p_payment_method text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user_id uuid := auth.uid();
  v_vehicle public.vehicles%rowtype;
  v_config public.platform_config%rowtype;
  v_seats integer;
  v_available integer;
  v_new_reserved integer;
  v_new_available integer;
  v_fare numeric(10,2);
  v_fee numeric(10,2);
  v_pin text;
  v_expires timestamptz;
  v_booking public.bookings%rowtype;
  v_random bytea;
  v_passenger_label text;
begin
  if v_user_id is null or not public.is_active_user() then
    raise exception 'Active authenticated account required' using errcode = '28000';
  end if;
  if p_booking_id is null or p_booking_id !~ '^[A-Za-z0-9_-]{1,128}$' then
    raise exception 'Invalid booking ID';
  end if;
  if p_seats_requested is null or p_seats_requested < 1 or p_seats_requested > 4 then
    raise exception 'You may request between 1 and 4 seats per booking';
  end if;
  v_seats := p_seats_requested;
  if p_payment_method not in ('cash','card','digital_wallet') then
    raise exception 'Unsupported payment method';
  end if;
  if p_pickup_lat is null or p_destination_lat is null or p_pickup_lng is null or p_destination_lng is null
     or p_pickup_lat not between -90 and 90 or p_destination_lat not between -90 and 90
     or p_pickup_lng not between -180 and 180 or p_destination_lng not between -180 and 180 then
    raise exception 'Invalid pickup or destination coordinates';
  end if;

  select * into v_config from public.platform_config where id = 'default';
  if not found then
    v_config.commission_percent := 10;
    v_config.request_expiry_seconds := 90;
    v_config.cash_enabled := true;
    v_config.card_enabled := true;
    v_config.digital_wallet_enabled := true;
  end if;
  if (p_payment_method = 'cash' and not v_config.cash_enabled)
     or (p_payment_method = 'card' and not v_config.card_enabled)
     or (p_payment_method = 'digital_wallet' and not v_config.digital_wallet_enabled) then
    raise exception 'This payment method is currently unavailable';
  end if;

  select * into v_vehicle
  from public.vehicles
  where id = p_taxi_id
  for update;
  if not found or v_vehicle.verification_status <> 'approved'
     or not v_vehicle.is_online or not v_vehicle.accepting_requests then
    raise exception 'Selected taxi is no longer available';
  end if;
  if v_vehicle.driver_uid = v_user_id then
    raise exception 'Drivers cannot book seats on their own vehicle' using errcode = '42501';
  end if;

  v_available := v_vehicle.capacity - v_vehicle.occupied_seats - v_vehicle.reserved_seats;
  if v_available < v_seats then
    raise exception 'Only % seat(s) are available', greatest(v_available, 0);
  end if;

  v_fare := round(v_vehicle.fare_zar * v_seats, 2);
  v_fee := round(v_fare * v_config.commission_percent / 100, 2);
  v_expires := now() + make_interval(secs => greatest(15, least(900, coalesce(v_config.request_expiry_seconds, 90))));
  v_random := gen_random_bytes(4);
  v_pin := lpad(((
    get_byte(v_random,0)::bigint * 16777216 +
    get_byte(v_random,1)::bigint * 65536 +
    get_byte(v_random,2)::bigint * 256 +
    get_byte(v_random,3)::bigint
  ) % 10000)::text, 4, '0');
  v_passenger_label := left(coalesce(nullif(trim(p_passenger_name),''), 'Passenger'), 80);

  insert into public.bookings (
    id, passenger_uid, passenger_name, driver_uid, taxi_id, operator_uid,
    registration_plate, route_id, route_name,
    pickup_address, pickup_lat, pickup_lng, destination_address, destination_lat, destination_lng,
    seats_requested, fare_zar, platform_fee_zar, driver_earnings_zar,
    payment_method, payment_status, status, boarding_pin_hash, boarding_method,
    expires_at, cancellation_fee_zar, cancel_reason
  ) values (
    p_booking_id, v_user_id, v_passenger_label,
    v_vehicle.driver_uid, v_vehicle.id, v_vehicle.operator_uid,
    v_vehicle.registration_plate, v_vehicle.route_id, v_vehicle.route_name,
    left(coalesce(nullif(trim(p_pickup_address),''), 'Current GPS Location'), 160),
    p_pickup_lat, p_pickup_lng,
    left(coalesce(nullif(trim(p_destination_address),''), v_vehicle.destination_name), 160),
    p_destination_lat, p_destination_lng,
    v_seats, v_fare, v_fee, v_fare - v_fee,
    p_payment_method, 'pending', 'requested',
    encode(digest(v_pin || p_booking_id, 'sha256'), 'hex'),
    'pending', v_expires, 0, ''
  ) returning * into v_booking;

  v_new_reserved := v_vehicle.reserved_seats + v_seats;
  v_new_available := v_vehicle.capacity - v_vehicle.occupied_seats - v_new_reserved;

  update public.vehicles
  set reserved_seats = v_new_reserved,
      available_seats = v_new_available,
      occupancy_status = public.compute_occupancy_status(occupied_seats, v_new_reserved, capacity),
      accepting_requests = is_online and v_new_available > 0,
      updated_at = now()
  where id = v_vehicle.id;

  insert into public.notifications (id, recipient_uid, title, body, type, booking_id)
  values (
    'req_' || gen_random_uuid()::text,
    v_vehicle.driver_uid,
    'New Seat Request',
    v_passenger_label || ' requested ' || v_seats::text || ' seat(s) to ' || left(coalesce(nullif(trim(p_destination_address), ''), v_vehicle.destination_name, 'Destination'), 100) || '.',
    'booking',
    v_booking.id
  );

  return jsonb_build_object(
    'booking', to_jsonb(v_booking),
    'boarding_pin', v_pin,
    'expires_at_ms', floor(extract(epoch from v_expires) * 1000)
  );
end;
$$;

revoke all on function public.create_taxi_seat_request(text,text,text,text,double precision,double precision,text,double precision,double precision,integer,text) from public, anon;
grant execute on function public.create_taxi_seat_request(text,text,text,text,double precision,double precision,text,double precision,double precision,integer,text) to authenticated;

-- 7. Fix & harden Booking Lifecycle RPC (search_path = public, extensions + PIN attempts + total_trips + refund flag)
create or replace function public.transition_taxi_booking(
  p_booking_id text,
  p_action text,
  p_reason text default '',
  p_boarding_pin text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.bookings%rowtype;
  v_vehicle public.vehicles%rowtype;
  v_config public.platform_config%rowtype;
  v_new_status text;
  v_fee numeric(10,2) := 0;
  v_notification_uid uuid;
  v_title text;
  v_body text;
  v_type text := 'booking';
  v_reserved integer;
  v_occupied integer;
  v_attempts integer;
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'Active authenticated account required' using errcode = '28000';
  end if;

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;
  select * into v_vehicle from public.vehicles where id = v_booking.taxi_id for update;
  if not found then raise exception 'Vehicle not found'; end if;
  select * into v_config from public.platform_config where id = 'default';

  if p_action in ('accept','reject','arrive','board','complete','cash_paid') then
    if v_uid <> v_booking.driver_uid then
      raise exception 'Only the assigned driver can perform this action' using errcode = '42501';
    end if;
  elsif p_action = 'cancel' then
    if v_uid <> v_booking.passenger_uid then
      raise exception 'Only the passenger can cancel this booking' using errcode = '42501';
    end if;
  elsif p_action = 'expire' then
    raise exception 'Expiry must be performed by trusted server code' using errcode = '42501';
  else
    raise exception 'Unsupported booking action';
  end if;

  v_reserved := greatest(0, v_vehicle.reserved_seats);
  v_occupied := greatest(0, v_vehicle.occupied_seats);

  if p_action = 'accept' then
    if v_booking.status <> 'requested' then raise exception 'Booking is not awaiting a response'; end if;
    if v_booking.expires_at is not null and v_booking.expires_at <= now() then
      v_new_status := 'expired';
      v_reserved := greatest(0, v_reserved - v_booking.seats_requested);
      v_notification_uid := v_booking.passenger_uid;
      v_title := 'Seat Request Expired';
      v_body := 'The driver did not accept your request in time.';
    else
      if v_vehicle.verification_status <> 'approved' or not v_vehicle.is_online then
        raise exception 'Vehicle is no longer approved and online';
      end if;
      v_new_status := 'accepted';
      v_notification_uid := v_booking.passenger_uid;
      v_title := 'Seat Request Accepted';
      v_body := v_vehicle.registration_plate || ' accepted your request.';
    end if;
  elsif p_action = 'reject' then
    if v_booking.status <> 'requested' then raise exception 'Booking is not awaiting a response'; end if;
    v_reserved := greatest(0, v_reserved - v_booking.seats_requested);
    if v_booking.expires_at is not null and v_booking.expires_at <= now() then
      v_new_status := 'expired';
      v_notification_uid := v_booking.passenger_uid;
      v_title := 'Seat Request Expired';
      v_body := 'The driver did not accept your request in time.';
    else
      v_new_status := 'rejected';
      v_notification_uid := v_booking.passenger_uid;
      v_title := 'Seat Request Declined';
      v_body := left(coalesce(nullif(trim(p_reason),''),'The driver declined your request.'),260);
    end if;
  elsif p_action = 'arrive' then
    if v_booking.status <> 'accepted' then raise exception 'Only an accepted booking can be marked arrived'; end if;
    v_new_status := 'arrived';
    v_notification_uid := v_booking.passenger_uid;
    v_title := 'Your Taxi Has Arrived';
    v_body := v_vehicle.registration_plate || ' is at your pickup point. Confirm your boarding PIN with the driver.';
    v_type := 'boarding';
  elsif p_action = 'board' then
    if v_booking.status not in ('accepted','arrived') then raise exception 'Booking cannot be boarded in its current state'; end if;
    if coalesce(v_booking.pin_attempts, 0) >= 5 then
      return jsonb_build_object(
        'status', v_booking.status,
        'error', 'Too many incorrect boarding PIN attempts. Ask the passenger to cancel and rebook.',
        'attempts_remaining', 0
      );
    end if;
    if length(trim(coalesce(p_boarding_pin,''))) <> 4 or trim(p_boarding_pin) !~ '^[0-9]{4}$'
       or encode(digest(trim(p_boarding_pin) || v_booking.id, 'sha256'),'hex') <> v_booking.boarding_pin_hash then
      v_attempts := coalesce(v_booking.pin_attempts, 0) + 1;
      update public.bookings set pin_attempts = v_attempts, updated_at = now() where id = p_booking_id;
      return jsonb_build_object(
        'status', v_booking.status,
        'error', 'Incorrect boarding PIN',
        'attempts_remaining', greatest(0, 5 - v_attempts)
      );
    end if;
    if v_reserved < v_booking.seats_requested then raise exception 'Seat reservation is missing'; end if;
    if v_occupied + v_booking.seats_requested > v_vehicle.capacity then raise exception 'Vehicle capacity exceeded'; end if;
    v_reserved := v_reserved - v_booking.seats_requested;
    v_occupied := v_occupied + v_booking.seats_requested;
    v_new_status := 'in_progress';
    v_notification_uid := v_booking.passenger_uid;
    v_title := 'Boarding Confirmed';
    v_body := 'Your trip has started.';
    v_type := 'boarding';
  elsif p_action = 'complete' then
    if v_booking.status not in ('boarded', 'in_progress') then raise exception 'Only an active trip can be completed'; end if;
    if v_occupied < v_booking.seats_requested then raise exception 'Occupied seat counter is inconsistent'; end if;
    v_occupied := v_occupied - v_booking.seats_requested;
    v_new_status := 'completed';
    v_notification_uid := v_booking.passenger_uid;
    v_title := 'Trip Completed';
    v_body := 'Your trip has been completed. Payment status: ' || v_booking.payment_status || '.';
    v_type := 'payout';

    update public.profiles
    set total_trips = total_trips + 1, updated_at = now()
    where id in (v_booking.passenger_uid, v_booking.driver_uid);
  elsif p_action = 'cancel' then
    if v_booking.status not in ('requested','accepted','arrived') then raise exception 'This booking can no longer be cancelled'; end if;
    if v_booking.status = 'arrived' then
      v_fee := coalesce(v_config.cancellation_fee_after_arrival_zar, 5);
    end if;
    v_reserved := greatest(0, v_reserved - v_booking.seats_requested);
    v_new_status := 'cancelled';
    v_notification_uid := v_booking.driver_uid;
    v_title := 'Seat Request Cancelled';
    v_body := left(coalesce(nullif(trim(p_reason),''),'The passenger cancelled the request.'),260);

    if v_booking.payment_status = 'paid' then
      insert into public.audit_logs (id, actor_uid, action, target_type, target_id, summary)
      values (
        'refund_' || gen_random_uuid()::text,
        v_uid,
        'paid_booking_cancelled_refund_review',
        'booking',
        p_booking_id,
        'Passenger cancelled a paid booking; refund review required (fee R' || v_fee::text || ')'
      );
    end if;
  elsif p_action = 'cash_paid' then
    if v_booking.status <> 'completed' or v_booking.payment_method <> 'cash' then
      raise exception 'Only completed cash bookings can be settled';
    end if;
    if v_booking.payment_status = 'paid' then
      return jsonb_build_object('status','completed','payment_status','paid');
    end if;
    if v_booking.payment_status <> 'pending' then
      raise exception 'Cash payment is not pending';
    end if;
    update public.bookings set payment_status='paid', updated_at=now() where id=p_booking_id;
    insert into public.audit_logs(id,actor_uid,action,target_type,target_id,summary)
      values ('cash_'||gen_random_uuid()::text,v_uid,'cash_payment_confirmed','booking',p_booking_id,'Driver confirmed cash collection');
    insert into public.notifications(id,recipient_uid,title,body,type,booking_id)
      values ('cashpay_'||gen_random_uuid()::text,v_booking.passenger_uid,'Cash Payment Confirmed','Your driver confirmed receipt of your cash fare.','payout',p_booking_id);
    return jsonb_build_object('status','completed','payment_status','paid');
  end if;

  update public.vehicles
  set reserved_seats = v_reserved,
      occupied_seats = v_occupied,
      available_seats = capacity - v_occupied - v_reserved,
      occupancy_status = public.compute_occupancy_status(v_occupied, v_reserved, capacity),
      accepting_requests = is_online and (capacity - v_occupied - v_reserved) > 0,
      updated_at = now()
  where id = v_vehicle.id;

  update public.bookings
  set status = v_new_status,
      cancellation_fee_zar = case when p_action='cancel' then v_fee else cancellation_fee_zar end,
      cancel_reason = case when p_action in ('reject','cancel') then left(coalesce(p_reason,''),160)
                           when v_new_status='expired' then 'Request timed out' else cancel_reason end,
      boarding_method = case when p_action='board' then 'pin_verified' else boarding_method end,
      updated_at = now()
  where id = p_booking_id;

  if v_notification_uid is not null then
    insert into public.notifications(id,recipient_uid,title,body,type,booking_id)
    values ('booking_'||gen_random_uuid()::text,v_notification_uid,v_title,v_body,v_type,p_booking_id);
  end if;
  return jsonb_build_object('status',v_new_status,'cancellation_fee_zar',v_fee);
end;
$$;

revoke all on function public.transition_taxi_booking(text,text,text,text) from public, anon;
grant execute on function public.transition_taxi_booking(text,text,text,text) to authenticated;

-- 8. Booking Rating RPC
create or replace function public.rate_booking_participant(
  p_booking_id text,
  p_field text,
  p_stars numeric
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.bookings%rowtype;
  v_stars numeric(3,2);
  v_avg numeric(3,2);
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'Active authenticated account required' using errcode = '28000';
  end if;
  if p_stars is null or p_stars < 1 or p_stars > 5 then
    raise exception 'Rating must be between 1 and 5';
  end if;
  v_stars := round(p_stars, 2);

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;
  if v_booking.status <> 'completed' then
    raise exception 'You can only rate completed trips';
  end if;

  if p_field = 'driver_rating' then
    if v_booking.passenger_uid <> v_uid then
      raise exception 'Only the passenger can rate the driver' using errcode = '42501';
    end if;
    update public.bookings set driver_rating = v_stars, updated_at = now() where id = p_booking_id;

    select coalesce(round(avg(driver_rating), 2), 5.00)
      into v_avg
    from public.bookings
    where driver_uid = v_booking.driver_uid and driver_rating is not null;

    update public.profiles set rating = v_avg, updated_at = now() where id = v_booking.driver_uid;
    update public.vehicles set driver_rating = v_avg, updated_at = now() where driver_uid = v_booking.driver_uid;
  elsif p_field = 'passenger_rating' then
    if v_booking.driver_uid <> v_uid then
      raise exception 'Only the driver can rate the passenger' using errcode = '42501';
    end if;
    update public.bookings set passenger_rating = v_stars, updated_at = now() where id = p_booking_id;

    select coalesce(round(avg(passenger_rating), 2), 5.00)
      into v_avg
    from public.bookings
    where passenger_uid = v_booking.passenger_uid and passenger_rating is not null;

    update public.profiles set rating = v_avg, updated_at = now() where id = v_booking.passenger_uid;
  else
    raise exception 'Unsupported rating field';
  end if;
end;
$$;

revoke all on function public.rate_booking_participant(text, text, numeric) from public, anon;
grant execute on function public.rate_booking_participant(text, text, numeric) to authenticated;

-- 9. Harden PayFast Settlement RPC (returns jsonb, idempotent, double-payment & late-payment safe, notifications + audit)
drop function if exists public.settle_payfast_payment(text, text);
create or replace function public.settle_payfast_payment(
  p_payment_id text,
  p_provider_reference text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_payment public.payments%rowtype;
  v_booking public.bookings%rowtype;
begin
  select * into v_payment from public.payments where id = p_payment_id for update;
  if not found then raise exception 'Payment not found'; end if;
  select * into v_booking from public.bookings where id = v_payment.booking_id for update;
  if not found then raise exception 'Booking not found'; end if;

  if v_payment.status = 'paid' and v_booking.payment_status = 'paid' then
    return jsonb_build_object('settled', true, 'already_paid', true);
  end if;

  if v_booking.payment_status = 'paid' and v_payment.status <> 'paid' then
    update public.payments
    set status = 'failed', provider_reference = p_provider_reference, updated_at = now()
    where id = p_payment_id;
    insert into public.audit_logs (id, actor_uid, action, target_type, target_id, summary)
    values (
      'dup_pay_' || gen_random_uuid()::text,
      v_booking.passenger_uid,
      'payfast_duplicate_payment_rejected',
      'payment',
      p_payment_id,
      'Duplicate PayFast payment detected for already-paid booking ' || v_booking.id
    );
    return jsonb_build_object('settled', false, 'reason', 'booking_already_paid');
  end if;

  if v_booking.passenger_uid <> v_payment.passenger_uid
     or v_booking.payment_method = 'cash'
     or abs(v_booking.fare_zar - v_payment.amount_zar) > 0.01 then
    raise exception 'Payment does not match booking terms';
  end if;

  if v_booking.status in ('cancelled','rejected','expired') then
    update public.payments
    set status = 'refunded', provider_reference = p_provider_reference, updated_at = now()
    where id = p_payment_id;
    insert into public.audit_logs (id, actor_uid, action, target_type, target_id, summary)
    values (
      'late_pay_' || gen_random_uuid()::text,
      v_booking.passenger_uid,
      'payfast_late_payment_refund_required',
      'payment',
      p_payment_id,
      'PayFast ITN completed after booking ' || v_booking.id || ' became ' || v_booking.status || '; refund required'
    );
    return jsonb_build_object('settled', false, 'reason', 'booking_not_payable');
  end if;

  update public.payments
  set status = 'paid', provider_reference = p_provider_reference, updated_at = now()
  where id = p_payment_id;

  update public.bookings
  set payment_status = 'paid', updated_at = now()
  where id = v_booking.id;

  insert into public.audit_logs (id, actor_uid, action, target_type, target_id, summary)
  values (
    'payfast_' || gen_random_uuid()::text,
    v_booking.passenger_uid,
    'payfast_payment_settled',
    'booking',
    v_booking.id,
    'Verified PayFast payment ' || p_payment_id || ' (ref ' || coalesce(p_provider_reference, '') || ') for R' || v_payment.amount_zar::text
  );

  insert into public.notifications (id, recipient_uid, title, body, type, booking_id)
  values (
    'paid_p_' || gen_random_uuid()::text,
    v_booking.passenger_uid,
    'Payment Confirmed',
    'Your PayFast payment of R' || v_payment.amount_zar::text || ' was verified.',
    'payout',
    v_booking.id
  );

  if v_booking.driver_uid is not null then
    insert into public.notifications (id, recipient_uid, title, body, type, booking_id)
    values (
      'paid_d_' || gen_random_uuid()::text,
      v_booking.driver_uid,
      'Passenger Payment Verified',
      v_booking.passenger_name || ' paid R' || v_payment.amount_zar::text || ' online via PayFast.',
      'payout',
      v_booking.id
    );
  end if;

  return jsonb_build_object('settled', true, 'already_paid', false);
end;
$$;

revoke all on function public.settle_payfast_payment(text, text) from public, anon, authenticated;
grant execute on function public.settle_payfast_payment(text, text) to service_role;

-- 10. Fix Booking Expiry Worker RPC (keeps occupancy_status synced)
create or replace function public.expire_stale_taxi_bookings()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings%rowtype;
  v_vehicle public.vehicles%rowtype;
  v_new_reserved integer;
  v_new_available integer;
  v_count integer := 0;
begin
  for v_booking in
    select * from public.bookings
    where status = 'requested' and expires_at is not null and expires_at <= now()
    order by expires_at
    limit 200
    for update skip locked
  loop
    select * into v_vehicle from public.vehicles where id = v_booking.taxi_id for update;
    if found then
      v_new_reserved := greatest(0, v_vehicle.reserved_seats - v_booking.seats_requested);
      v_new_available := v_vehicle.capacity - v_vehicle.occupied_seats - v_new_reserved;
      update public.vehicles
      set reserved_seats = v_new_reserved,
          available_seats = v_new_available,
          occupancy_status = public.compute_occupancy_status(v_vehicle.occupied_seats, v_new_reserved, v_vehicle.capacity),
          accepting_requests = v_vehicle.is_online and v_new_available > 0,
          updated_at = now()
      where id = v_vehicle.id;
    end if;

    update public.bookings
    set status = 'expired',
        cancel_reason = 'No driver accepted within the response window',
        updated_at = now()
    where id = v_booking.id and status = 'requested';

    insert into public.notifications (id, recipient_uid, title, body, type, booking_id)
    values (
      'expire_' || gen_random_uuid()::text,
      v_booking.passenger_uid,
      'Seat Request Expired',
      'The driver did not accept your request in time.',
      'booking',
      v_booking.id
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.expire_stale_taxi_bookings() from public, anon, authenticated;
grant execute on function public.expire_stale_taxi_bookings() to service_role;

-- 11. Driver Vehicle & KYC Registration / Update / Occupancy / Offline Queue RPCs
create or replace function public.register_driver_vehicle_and_docs(
  p_registration_plate text,
  p_vehicle_model text,
  p_vehicle_year integer,
  p_capacity integer,
  p_route_id text default null,
  p_route_name text default '',
  p_destination_name text default '',
  p_fare_zar numeric default 20,
  p_lat double precision default -26.2041,
  p_lng double precision default 28.0473,
  p_driver_age integer default 25,
  p_licence_code text default '',
  p_pdp_number text default '',
  p_operating_permit_ref text default '',
  p_association_name text default '',
  p_licence_expiry date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_plate text := upper(trim(coalesce(p_registration_plate, '')));
  v_taxi_id text;
  v_doc_id text;
  v_route_id text := nullif(trim(coalesce(p_route_id, '')), '');
  v_admin_uid uuid;
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'Active authenticated account required' using errcode = '28000';
  end if;
  select * into v_profile from public.profiles where id = v_uid;

  if v_plate !~ '^[A-Z0-9 -]{4,12}$' then
    raise exception 'Invalid registration plate format';
  end if;
  if p_vehicle_year is null or p_vehicle_year < 1980 or p_vehicle_year > extract(year from now())::integer + 1 then
    raise exception 'Invalid vehicle year';
  end if;
  if p_capacity is null or p_capacity < 4 or p_capacity > 60 then
    raise exception 'Vehicle capacity must be between 4 and 60 seats';
  end if;
  if p_fare_zar is null or p_fare_zar <= 0 or p_fare_zar > 2000 then
    raise exception 'Fare must be between R1 and R2000';
  end if;
  if p_driver_age is null or p_driver_age < 18 or p_driver_age > 100 then
    raise exception 'Driver age must be between 18 and 100';
  end if;
  if p_licence_expiry is null or p_licence_expiry <= current_date then
    raise exception 'Driver licence expiry must be a future date';
  end if;
  if length(trim(coalesce(p_licence_code, ''))) = 0
     or length(trim(coalesce(p_pdp_number, ''))) = 0
     or length(trim(coalesce(p_operating_permit_ref, ''))) = 0 then
    raise exception 'Licence code, PrDP number, and operating permit reference are required';
  end if;

  v_taxi_id := 'taxi_' || replace(gen_random_uuid()::text, '-', '');
  v_doc_id := 'kyc_' || replace(gen_random_uuid()::text, '-', '');

  insert into public.vehicles (
    id, driver_uid, driver_name, driver_avatar, driver_rating,
    registration_plate, vehicle_model, vehicle_year,
    capacity, occupied_seats, reserved_seats, available_seats, occupancy_status,
    is_online, accepting_requests, verification_status,
    route_id, route_name, destination_name, fare_zar,
    lat, lng, heading, vehicle_photo_url, vehicle_photos
  ) values (
    v_taxi_id,
    v_uid,
    v_profile.display_name,
    v_profile.avatar_url,
    v_profile.rating,
    v_plate,
    left(coalesce(nullif(trim(p_vehicle_model), ''), 'Toyota Quantum'), 80),
    p_vehicle_year,
    p_capacity,
    0,
    0,
    p_capacity,
    'empty',
    false,
    false,
    'pending',
    v_route_id,
    left(coalesce(nullif(trim(p_route_name), ''), 'Live GPS Route'), 120),
    left(coalesce(nullif(trim(p_destination_name), ''), 'Local Route'), 120),
    round(p_fare_zar, 2),
    coalesce(p_lat, -26.2041),
    coalesce(p_lng, 28.0473),
    0,
    '',
    '{}'::jsonb
  );

  insert into public.driver_documents (
    id, driver_uid, taxi_id, driver_age,
    licence_code, pdp_number, operating_permit_ref, association_name,
    licence_expiry, review_status, review_notes, private_document_paths
  ) values (
    v_doc_id,
    v_uid,
    v_taxi_id,
    p_driver_age,
    left(trim(p_licence_code), 20),
    left(trim(p_pdp_number), 40),
    left(trim(p_operating_permit_ref), 60),
    left(trim(coalesce(p_association_name, '')), 80),
    p_licence_expiry,
    'pending',
    '',
    '[]'::jsonb
  );

  for v_admin_uid in
    select id from public.profiles where role = 'admin' and account_status = 'active'
  loop
    insert into public.notifications (id, recipient_uid, title, body, type)
    values (
      'kycsub_' || gen_random_uuid()::text,
      v_admin_uid,
      'New Driver & Vehicle Submission',
      v_profile.display_name || ' submitted ' || v_plate || ' for KYC & vehicle verification.',
      'system'
    );
  end loop;

  return jsonb_build_object('taxi_id', v_taxi_id, 'document_id', v_doc_id);
end;
$$;

revoke all on function public.register_driver_vehicle_and_docs(text, text, integer, integer, text, text, text, numeric, double precision, double precision, integer, text, text, text, text, date) from public, anon;
grant execute on function public.register_driver_vehicle_and_docs(text, text, integer, integer, text, text, text, numeric, double precision, double precision, integer, text, text, text, text, date) to authenticated;

create or replace function public.update_driver_vehicle_details(
  p_vehicle_id text,
  p_route_id text default null,
  p_route_name text default null,
  p_destination_name text default null,
  p_fare_zar numeric default null,
  p_current_rank_id text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_heading double precision default null,
  p_vehicle_photo_url text default null,
  p_photo_kind text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_vehicle public.vehicles%rowtype;
  v_photos jsonb;
  v_heading double precision;
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'Active authenticated account required' using errcode = '28000';
  end if;

  select * into v_vehicle from public.vehicles where id = p_vehicle_id for update;
  if not found then raise exception 'Vehicle not found'; end if;
  if v_vehicle.driver_uid <> v_uid and v_vehicle.operator_uid is distinct from v_uid and not public.is_admin() then
    raise exception 'Not authorized to update this vehicle' using errcode = '42501';
  end if;

  if p_fare_zar is not null and (p_fare_zar <= 0 or p_fare_zar > 2000) then
    raise exception 'Fare must be between R1 and R2000';
  end if;
  if p_lat is not null and (p_lat < -90 or p_lat > 90) then
    raise exception 'Invalid latitude';
  end if;
  if p_lng is not null and (p_lng < -180 or p_lng > 180) then
    raise exception 'Invalid longitude';
  end if;

  v_heading := case
    when p_heading is null then v_vehicle.heading
    when p_heading < 0 or p_heading > 360 then 0
    else p_heading
  end;

  v_photos := coalesce(v_vehicle.vehicle_photos, '{}'::jsonb);
  if p_vehicle_photo_url is not null and p_photo_kind in ('front', 'back', 'interior', 'plate') then
    v_photos := jsonb_set(v_photos, array[p_photo_kind], to_jsonb(p_vehicle_photo_url), true);
  end if;

  update public.vehicles
  set route_id = coalesce(nullif(trim(p_route_id), ''), route_id),
      route_name = case when p_route_name is not null then left(trim(p_route_name), 120) else route_name end,
      destination_name = case when p_destination_name is not null then left(trim(p_destination_name), 120) else destination_name end,
      fare_zar = case when p_fare_zar is not null then round(p_fare_zar, 2) else fare_zar end,
      current_rank_id = case when p_current_rank_id is not null then nullif(trim(p_current_rank_id), '') else current_rank_id end,
      lat = coalesce(p_lat, lat),
      lng = coalesce(p_lng, lng),
      heading = v_heading,
      vehicle_photo_url = case
        when p_vehicle_photo_url is not null and (p_photo_kind = 'front' or coalesce(vehicle_photo_url, '') = '') then p_vehicle_photo_url
        else vehicle_photo_url
      end,
      vehicle_photos = v_photos,
      updated_at = now()
  where id = p_vehicle_id;
end;
$$;

revoke all on function public.update_driver_vehicle_details(text, text, text, text, numeric, text, double precision, double precision, double precision, text, text) from public, anon;
grant execute on function public.update_driver_vehicle_details(text, text, text, text, numeric, text, double precision, double precision, double precision, text, text) to authenticated;

create or replace function public.update_driver_vehicle_occupancy(
  p_vehicle_id text,
  p_capacity integer default null,
  p_occupied_seats integer default null,
  p_is_online boolean default null,
  p_accepting_requests boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_vehicle public.vehicles%rowtype;
  v_capacity integer;
  v_occupied integer;
  v_reserved integer;
  v_available integer;
  v_online boolean;
  v_accepting boolean;
  v_has_valid_kyc boolean;
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'Active authenticated account required' using errcode = '28000';
  end if;

  select * into v_vehicle from public.vehicles where id = p_vehicle_id for update;
  if not found then raise exception 'Vehicle not found'; end if;
  if v_vehicle.driver_uid <> v_uid and v_vehicle.operator_uid is distinct from v_uid and not public.is_admin() then
    raise exception 'Not authorized to manage this vehicle' using errcode = '42501';
  end if;

  v_capacity := greatest(1, least(60, coalesce(p_capacity, v_vehicle.capacity)));
  v_reserved := greatest(0, v_vehicle.reserved_seats);
  v_occupied := greatest(0, least(v_capacity - v_reserved, coalesce(p_occupied_seats, v_vehicle.occupied_seats)));
  v_available := v_capacity - v_occupied - v_reserved;

  v_online := coalesce(p_is_online, v_vehicle.is_online);
  if v_online and not public.is_admin() then
    if v_vehicle.verification_status <> 'approved' then
      raise exception 'Vehicle must be approved by DrixGO Control before going online' using errcode = '42501';
    end if;
    select exists (
      select 1
      from public.driver_documents d
      where d.driver_uid = v_vehicle.driver_uid
        and (d.taxi_id = v_vehicle.id or d.taxi_id is null)
        and d.review_status = 'verified'
        and (d.licence_expiry is null or d.licence_expiry >= current_date)
    ) into v_has_valid_kyc;

    if not v_has_valid_kyc then
      raise exception 'Verified and unexpired driver KYC documents are required to go online' using errcode = '42501';
    end if;
  end if;

  v_accepting := case
    when not v_online or v_available <= 0 then false
    else coalesce(p_accepting_requests, v_vehicle.accepting_requests)
  end;

  update public.vehicles
  set capacity = v_capacity,
      occupied_seats = v_occupied,
      available_seats = v_available,
      occupancy_status = public.compute_occupancy_status(v_occupied, v_reserved, v_capacity),
      is_online = v_online,
      accepting_requests = v_accepting,
      updated_at = now()
  where id = p_vehicle_id;

  return jsonb_build_object(
    'capacity', v_capacity,
    'occupied_seats', v_occupied,
    'reserved_seats', v_reserved,
    'available_seats', v_available,
    'is_online', v_online,
    'accepting_requests', v_accepting
  );
end;
$$;

revoke all on function public.update_driver_vehicle_occupancy(text, integer, integer, boolean, boolean) from public, anon;
grant execute on function public.update_driver_vehicle_occupancy(text, integer, integer, boolean, boolean) to authenticated;

create or replace function public.apply_driver_seat_event(
  p_vehicle_id text,
  p_event_id text,
  p_delta integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_vehicle public.vehicles%rowtype;
  v_occupied integer;
  v_available integer;
  v_inserted integer;
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'Active authenticated account required' using errcode = '28000';
  end if;
  if p_delta not in (-1, 1) then
    raise exception 'Seat delta must be -1 or 1';
  end if;
  if length(trim(coalesce(p_event_id, ''))) = 0 then
    raise exception 'Event ID is required';
  end if;

  select * into v_vehicle from public.vehicles where id = p_vehicle_id for update;
  if not found then raise exception 'Vehicle not found'; end if;
  if v_vehicle.driver_uid <> v_uid and v_vehicle.operator_uid is distinct from v_uid and not public.is_admin() then
    raise exception 'Not authorized to update seats for this vehicle' using errcode = '42501';
  end if;

  insert into public.vehicle_seat_events (vehicle_id, event_id, delta)
  values (p_vehicle_id, left(trim(p_event_id), 128), p_delta)
  on conflict (vehicle_id, event_id) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted = 0 then
    return jsonb_build_object('applied', false, 'occupied_seats', v_vehicle.occupied_seats, 'available_seats', v_vehicle.available_seats);
  end if;

  v_occupied := greatest(0, least(v_vehicle.capacity - v_vehicle.reserved_seats, v_vehicle.occupied_seats + p_delta));
  v_available := v_vehicle.capacity - v_occupied - v_vehicle.reserved_seats;

  update public.vehicles
  set occupied_seats = v_occupied,
      available_seats = v_available,
      occupancy_status = public.compute_occupancy_status(v_occupied, v_vehicle.reserved_seats, v_vehicle.capacity),
      accepting_requests = v_vehicle.is_online and v_available > 0 and v_vehicle.accepting_requests,
      updated_at = now()
  where id = p_vehicle_id;

  return jsonb_build_object('applied', true, 'occupied_seats', v_occupied, 'available_seats', v_available);
end;
$$;

revoke all on function public.apply_driver_seat_event(text, text, integer) from public, anon;
grant execute on function public.apply_driver_seat_event(text, text, integer) to authenticated;

create or replace function public.attach_driver_kyc_document(
  p_document_id text,
  p_storage_path text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_doc public.driver_documents%rowtype;
  v_path text := trim(coalesce(p_storage_path, ''));
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'Active authenticated account required' using errcode = '28000';
  end if;
  if v_path = '' or position(v_uid::text || '/' in v_path) <> 1 then
    raise exception 'Invalid KYC document storage path' using errcode = '42501';
  end if;

  select * into v_doc from public.driver_documents where id = p_document_id for update;
  if not found or v_doc.driver_uid <> v_uid then
    raise exception 'Driver document record not found' using errcode = '42501';
  end if;

  update public.driver_documents
  set private_document_paths = coalesce(private_document_paths, '[]'::jsonb) || jsonb_build_array(v_path),
      review_status = case when review_status = 'rejected' then 'pending' else review_status end,
      updated_at = now()
  where id = p_document_id;
end;
$$;

revoke all on function public.attach_driver_kyc_document(text, text) from public, anon;
grant execute on function public.attach_driver_kyc_document(text, text) to authenticated;

-- 12. Incident & SOS RPC
create or replace function public.create_incident_report(
  p_reporter_name text,
  p_reporter_role text,
  p_booking_id text default null,
  p_taxi_id text default null,
  p_category text default 'safety',
  p_severity text default 'medium',
  p_description text default '',
  p_lat double precision default null,
  p_lng double precision default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_id text;
  v_role text;
  v_admin_uid uuid;
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'Active authenticated account required' using errcode = '28000';
  end if;
  select * into v_profile from public.profiles where id = v_uid;

  if p_category not in ('sos_emergency','safety','overcharging','lost_item','vehicle_issue','support') then
    raise exception 'Invalid incident category';
  end if;
  if p_severity not in ('low','medium','high','critical') then
    raise exception 'Invalid incident severity';
  end if;

  v_role := case
    when p_reporter_role = 'driver' and (
      v_profile.role in ('driver', 'operator', 'admin')
      or exists (select 1 from public.vehicles where driver_uid = v_uid)
    ) then 'driver'
    else 'passenger'
  end;

  v_id := 'inc_' || replace(gen_random_uuid()::text, '-', '');

  insert into public.incidents (
    id, reporter_uid, reporter_name, reporter_role,
    booking_id, taxi_id, category, severity,
    description, lat, lng, status, admin_notes
  ) values (
    v_id,
    v_uid,
    left(coalesce(nullif(trim(p_reporter_name), ''), v_profile.display_name, 'DrixGO User'), 80),
    v_role,
    nullif(trim(coalesce(p_booking_id, '')), ''),
    nullif(trim(coalesce(p_taxi_id, '')), ''),
    p_category,
    case when p_category = 'sos_emergency' then 'critical' else p_severity end,
    left(coalesce(trim(p_description), ''), 1000),
    p_lat,
    p_lng,
    'open',
    ''
  );

  if p_category = 'sos_emergency' or p_severity = 'critical' then
    for v_admin_uid in
      select id from public.profiles where role = 'admin' and account_status = 'active'
    loop
      insert into public.notifications (id, recipient_uid, title, body, type, booking_id)
      values (
        'sos_' || gen_random_uuid()::text,
        v_admin_uid,
        'CRITICAL SOS ALERT',
        v_profile.display_name || ' (' || v_role || ') triggered an SOS alert: ' || left(coalesce(nullif(trim(p_description), ''), 'Emergency assistance requested'), 160),
        'safety',
        nullif(trim(coalesce(p_booking_id, '')), '')
      );
    end loop;
  end if;

  return v_id;
end;
$$;

revoke all on function public.create_incident_report(text, text, text, text, text, text, text, double precision, double precision) from public, anon;
grant execute on function public.create_incident_report(text, text, text, text, text, text, text, double precision, double precision) to authenticated;

-- 13. Trusted Admin RPCs (all enforce public.is_admin() and write immutable audit_logs)
create or replace function public.admin_update_taxi_verification(
  p_taxi_id text,
  p_verification_status text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles%rowtype;
  v_vehicle public.vehicles%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges required' using errcode = '42501';
  end if;
  if p_verification_status not in ('pending', 'approved', 'rejected', 'suspended') then
    raise exception 'Invalid verification status';
  end if;
  select * into v_admin from public.profiles where id = auth.uid();
  select * into v_vehicle from public.vehicles where id = p_taxi_id for update;
  if not found then raise exception 'Vehicle not found'; end if;

  update public.vehicles
  set verification_status = p_verification_status,
      is_online = case when p_verification_status = 'approved' then is_online else false end,
      accepting_requests = case when p_verification_status = 'approved' then accepting_requests else false end,
      updated_at = now()
  where id = p_taxi_id;

  -- Trusted server-side promotion from default passenger role to driver upon vehicle approval
  if p_verification_status = 'approved' then
    update public.profiles
    set role = 'driver', updated_at = now()
    where id = v_vehicle.driver_uid and role = 'passenger';
  end if;

  insert into public.notifications (id, recipient_uid, title, body, type)
  values (
    'vehver_' || gen_random_uuid()::text,
    v_vehicle.driver_uid,
    'Vehicle Status Updated',
    'Vehicle ' || v_vehicle.registration_plate || ' is now ' || p_verification_status || '.',
    'system'
  );

  insert into public.audit_logs (id, actor_uid, actor_email, action, target_type, target_id, summary)
  values (
    'audit_' || gen_random_uuid()::text,
    v_admin.id,
    v_admin.email,
    'vehicle_verification_updated',
    'vehicle',
    p_taxi_id,
    'Set vehicle ' || v_vehicle.registration_plate || ' verification_status to ' || p_verification_status
  );
end;
$$;

revoke all on function public.admin_update_taxi_verification(text, text) from public, anon;
grant execute on function public.admin_update_taxi_verification(text, text) to authenticated;

create or replace function public.admin_review_driver_document(
  p_doc_id text,
  p_review_status text,
  p_review_notes text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles%rowtype;
  v_doc public.driver_documents%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges required' using errcode = '42501';
  end if;
  if p_review_status not in ('pending', 'verified', 'rejected') then
    raise exception 'Invalid review status';
  end if;
  select * into v_admin from public.profiles where id = auth.uid();
  select * into v_doc from public.driver_documents where id = p_doc_id for update;
  if not found then raise exception 'Driver document not found'; end if;

  if p_review_status = 'verified' and (v_doc.licence_expiry is null or v_doc.licence_expiry < current_date) then
    raise exception 'Cannot verify a driver document with a missing or expired licence date';
  end if;

  update public.driver_documents
  set review_status = p_review_status,
      review_notes = left(coalesce(trim(p_review_notes), ''), 300),
      updated_at = now()
  where id = p_doc_id;

  if p_review_status = 'verified' then
    update public.profiles
    set role = 'driver', updated_at = now()
    where id = v_doc.driver_uid and role = 'passenger';
  end if;

  insert into public.notifications (id, recipient_uid, title, body, type)
  values (
    'kycrev_' || gen_random_uuid()::text,
    v_doc.driver_uid,
    'KYC Verification Updated',
    'Your driver KYC submission is now ' || p_review_status || coalesce(nullif(': ' || trim(p_review_notes), ': '), '.'),
    'system'
  );

  insert into public.audit_logs (id, actor_uid, actor_email, action, target_type, target_id, summary)
  values (
    'audit_' || gen_random_uuid()::text,
    v_admin.id,
    v_admin.email,
    'driver_kyc_reviewed',
    'driver_document',
    p_doc_id,
    'Set driver KYC ' || p_doc_id || ' to ' || p_review_status
  );
end;
$$;

revoke all on function public.admin_review_driver_document(text, text, text) from public, anon;
grant execute on function public.admin_review_driver_document(text, text, text) to authenticated;

create or replace function public.admin_assign_taxi_to_operator(
  p_taxi_id text,
  p_operator_uid uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles%rowtype;
  v_operator public.profiles%rowtype;
  v_vehicle public.vehicles%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges required' using errcode = '42501';
  end if;
  select * into v_admin from public.profiles where id = auth.uid();
  select * into v_vehicle from public.vehicles where id = p_taxi_id for update;
  if not found then raise exception 'Vehicle not found'; end if;

  if p_operator_uid is not null then
    select * into v_operator from public.profiles where id = p_operator_uid;
    if not found or v_operator.role <> 'operator' or v_operator.account_status <> 'active' then
      raise exception 'Target account must be an active operator';
    end if;
    update public.vehicles
    set operator_uid = v_operator.id, operator_name = v_operator.display_name, updated_at = now()
    where id = p_taxi_id;
  else
    update public.vehicles
    set operator_uid = null, operator_name = '', updated_at = now()
    where id = p_taxi_id;
  end if;

  insert into public.audit_logs (id, actor_uid, actor_email, action, target_type, target_id, summary)
  values (
    'audit_' || gen_random_uuid()::text,
    v_admin.id,
    v_admin.email,
    'vehicle_operator_assigned',
    'vehicle',
    p_taxi_id,
    case when p_operator_uid is null then 'Unassigned operator from ' || v_vehicle.registration_plate
         else 'Assigned ' || v_vehicle.registration_plate || ' to operator ' || v_operator.display_name end
  );
end;
$$;

revoke all on function public.admin_assign_taxi_to_operator(text, uuid) from public, anon;
grant execute on function public.admin_assign_taxi_to_operator(text, uuid) to authenticated;

create or replace function public.admin_delete_taxi(
  p_taxi_id text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles%rowtype;
  v_vehicle public.vehicles%rowtype;
  v_active_count integer;
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges required' using errcode = '42501';
  end if;
  select * into v_admin from public.profiles where id = auth.uid();
  select * into v_vehicle from public.vehicles where id = p_taxi_id for update;
  if not found then raise exception 'Vehicle not found'; end if;

  select count(*) into v_active_count
  from public.bookings
  where taxi_id = p_taxi_id and status in ('requested', 'accepted', 'arrived', 'boarded', 'in_progress');
  if v_active_count > 0 then
    raise exception 'Cannot delete a vehicle with active bookings';
  end if;

  delete from public.vehicles where id = p_taxi_id;

  insert into public.audit_logs (id, actor_uid, actor_email, action, target_type, target_id, summary)
  values (
    'audit_' || gen_random_uuid()::text,
    v_admin.id,
    v_admin.email,
    'vehicle_deleted',
    'vehicle',
    p_taxi_id,
    'Deleted vehicle ' || v_vehicle.registration_plate
  );
end;
$$;

revoke all on function public.admin_delete_taxi(text) from public, anon;
grant execute on function public.admin_delete_taxi(text) to authenticated;

create or replace function public.admin_save_route(
  p_id text default null,
  p_code text default '',
  p_name text default '',
  p_origin_rank_id text default null,
  p_origin_name text default '',
  p_origin_lat double precision default -26.2041,
  p_origin_lng double precision default 28.0473,
  p_destination_name text default '',
  p_destination_lat double precision default -26.15,
  p_destination_lng double precision default 28.05,
  p_stops jsonb default '[]'::jsonb,
  p_base_fare_zar numeric default 20,
  p_estimated_duration_min integer default 25,
  p_distance_km numeric default 10,
  p_active boolean default true
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles%rowtype;
  v_id text := coalesce(nullif(trim(p_id), ''), 'route_' || replace(gen_random_uuid()::text, '-', ''));
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges required' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_name, ''))) = 0 or length(trim(coalesce(p_destination_name, ''))) = 0 then
    raise exception 'Route name and destination are required';
  end if;
  select * into v_admin from public.profiles where id = auth.uid();

  insert into public.routes (
    id, code, name, origin_rank_id, origin_name, origin_lat, origin_lng,
    destination_name, destination_lat, destination_lng, stops,
    base_fare_zar, estimated_duration_min, distance_km, active
  ) values (
    v_id,
    left(trim(coalesce(p_code, '')), 30),
    left(trim(p_name), 120),
    nullif(trim(coalesce(p_origin_rank_id, '')), ''),
    left(trim(coalesce(p_origin_name, '')), 120),
    coalesce(p_origin_lat, -26.2041),
    coalesce(p_origin_lng, 28.0473),
    left(trim(p_destination_name), 120),
    coalesce(p_destination_lat, -26.15),
    coalesce(p_destination_lng, 28.05),
    coalesce(p_stops, '[]'::jsonb),
    greatest(0, coalesce(p_base_fare_zar, 20)),
    greatest(0, coalesce(p_estimated_duration_min, 25)),
    greatest(0, coalesce(p_distance_km, 10)),
    coalesce(p_active, true)
  )
  on conflict (id) do update
  set code = excluded.code,
      name = excluded.name,
      origin_rank_id = excluded.origin_rank_id,
      origin_name = excluded.origin_name,
      origin_lat = excluded.origin_lat,
      origin_lng = excluded.origin_lng,
      destination_name = excluded.destination_name,
      destination_lat = excluded.destination_lat,
      destination_lng = excluded.destination_lng,
      stops = excluded.stops,
      base_fare_zar = excluded.base_fare_zar,
      estimated_duration_min = excluded.estimated_duration_min,
      distance_km = excluded.distance_km,
      active = excluded.active,
      updated_at = now();

  insert into public.audit_logs (id, actor_uid, actor_email, action, target_type, target_id, summary)
  values (
    'audit_' || gen_random_uuid()::text,
    v_admin.id,
    v_admin.email,
    'route_saved',
    'route',
    v_id,
    'Saved route ' || left(trim(p_name), 100) || ' (active=' || coalesce(p_active, true)::text || ')'
  );

  return v_id;
end;
$$;

revoke all on function public.admin_save_route(text, text, text, text, text, double precision, double precision, text, double precision, double precision, jsonb, numeric, integer, numeric, boolean) from public, anon;
grant execute on function public.admin_save_route(text, text, text, text, text, double precision, double precision, text, double precision, double precision, jsonb, numeric, integer, numeric, boolean) to authenticated;

create or replace function public.admin_delete_route(p_route_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges required' using errcode = '42501';
  end if;
  select * into v_admin from public.profiles where id = auth.uid();
  delete from public.routes where id = p_route_id;

  insert into public.audit_logs (id, actor_uid, actor_email, action, target_type, target_id, summary)
  values (
    'audit_' || gen_random_uuid()::text,
    v_admin.id,
    v_admin.email,
    'route_deleted',
    'route',
    p_route_id,
    'Deleted route ' || p_route_id
  );
end;
$$;

revoke all on function public.admin_delete_route(text) from public, anon;
grant execute on function public.admin_delete_route(text) to authenticated;

create or replace function public.admin_save_rank(
  p_id text default null,
  p_name text default '',
  p_city text default '',
  p_address text default '',
  p_lat double precision default -26.2041,
  p_lng double precision default 28.0473,
  p_bays_count integer default 10,
  p_active boolean default true
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles%rowtype;
  v_id text := coalesce(nullif(trim(p_id), ''), 'rank_' || replace(gen_random_uuid()::text, '-', ''));
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges required' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_name, ''))) = 0 then
    raise exception 'Rank name is required';
  end if;
  select * into v_admin from public.profiles where id = auth.uid();

  insert into public.ranks (
    id, name, city, address, lat, lng, bays_count, active
  ) values (
    v_id,
    left(trim(p_name), 120),
    left(trim(coalesce(p_city, '')), 80),
    left(trim(coalesce(p_address, '')), 200),
    coalesce(p_lat, -26.2041),
    coalesce(p_lng, 28.0473),
    greatest(0, coalesce(p_bays_count, 10)),
    coalesce(p_active, true)
  )
  on conflict (id) do update
  set name = excluded.name,
      city = excluded.city,
      address = excluded.address,
      lat = excluded.lat,
      lng = excluded.lng,
      bays_count = excluded.bays_count,
      active = excluded.active,
      updated_at = now();

  insert into public.audit_logs (id, actor_uid, actor_email, action, target_type, target_id, summary)
  values (
    'audit_' || gen_random_uuid()::text,
    v_admin.id,
    v_admin.email,
    'rank_saved',
    'rank',
    v_id,
    'Saved taxi rank ' || left(trim(p_name), 100)
  );

  return v_id;
end;
$$;

revoke all on function public.admin_save_rank(text, text, text, text, double precision, double precision, integer, boolean) from public, anon;
grant execute on function public.admin_save_rank(text, text, text, text, double precision, double precision, integer, boolean) to authenticated;

create or replace function public.admin_delete_rank(p_rank_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges required' using errcode = '42501';
  end if;
  select * into v_admin from public.profiles where id = auth.uid();
  delete from public.ranks where id = p_rank_id;

  insert into public.audit_logs (id, actor_uid, actor_email, action, target_type, target_id, summary)
  values (
    'audit_' || gen_random_uuid()::text,
    v_admin.id,
    v_admin.email,
    'rank_deleted',
    'rank',
    p_rank_id,
    'Deleted taxi rank ' || p_rank_id
  );
end;
$$;

revoke all on function public.admin_delete_rank(text) from public, anon;
grant execute on function public.admin_delete_rank(text) to authenticated;

create or replace function public.admin_update_user_status_or_role(
  p_target_uid uuid,
  p_status text default null,
  p_role text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles%rowtype;
  v_target public.profiles%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges required' using errcode = '42501';
  end if;
  if p_target_uid = auth.uid() then
    raise exception 'Administrators cannot modify their own role or account status';
  end if;
  if p_status is not null and p_status not in ('active', 'suspended') then
    raise exception 'Invalid account status';
  end if;
  if p_role is not null and p_role not in ('passenger', 'driver', 'operator', 'admin') then
    raise exception 'Invalid account role';
  end if;

  select * into v_admin from public.profiles where id = auth.uid();
  select * into v_target from public.profiles where id = p_target_uid for update;
  if not found then raise exception 'User profile not found'; end if;

  update public.profiles
  set account_status = coalesce(p_status, account_status),
      role = coalesce(p_role, role),
      updated_at = now()
  where id = p_target_uid;

  if p_status = 'suspended' then
    update public.vehicles
    set is_online = false, accepting_requests = false, updated_at = now()
    where driver_uid = p_target_uid;
  end if;

  insert into public.audit_logs (id, actor_uid, actor_email, action, target_type, target_id, summary)
  values (
    'audit_' || gen_random_uuid()::text,
    v_admin.id,
    v_admin.email,
    'user_account_updated',
    'profile',
    p_target_uid::text,
    'Updated ' || coalesce(nullif(v_target.email, ''), v_target.display_name)
      || coalesce(' status=' || p_status, '')
      || coalesce(' role=' || p_role, '')
  );
end;
$$;

revoke all on function public.admin_update_user_status_or_role(uuid, text, text) from public, anon;
grant execute on function public.admin_update_user_status_or_role(uuid, text, text) to authenticated;

create or replace function public.admin_update_incident(
  p_incident_id text,
  p_status text,
  p_admin_notes text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles%rowtype;
  v_inc public.incidents%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges required' using errcode = '42501';
  end if;
  if p_status not in ('open', 'investigating', 'resolved') then
    raise exception 'Invalid incident status';
  end if;
  select * into v_admin from public.profiles where id = auth.uid();
  select * into v_inc from public.incidents where id = p_incident_id for update;
  if not found then raise exception 'Incident not found'; end if;

  update public.incidents
  set status = p_status,
      admin_notes = left(coalesce(trim(p_admin_notes), ''), 1000),
      updated_at = now()
  where id = p_incident_id;

  insert into public.notifications (id, recipient_uid, title, body, type, booking_id)
  values (
    'incupd_' || gen_random_uuid()::text,
    v_inc.reporter_uid,
    'Safety Report Updated',
    'Your report status is now ' || p_status || '.',
    'safety',
    v_inc.booking_id
  );

  insert into public.audit_logs (id, actor_uid, actor_email, action, target_type, target_id, summary)
  values (
    'audit_' || gen_random_uuid()::text,
    v_admin.id,
    v_admin.email,
    'incident_updated',
    'incident',
    p_incident_id,
    'Marked incident ' || p_incident_id || ' as ' || p_status
  );
end;
$$;

revoke all on function public.admin_update_incident(text, text, text) from public, anon;
grant execute on function public.admin_update_incident(text, text, text) to authenticated;

create or replace function public.admin_save_platform_config(
  p_commission_percent numeric,
  p_cancellation_fee_after_arrival_zar numeric,
  p_request_expiry_seconds integer,
  p_cash_enabled boolean,
  p_card_enabled boolean,
  p_digital_wallet_enabled boolean,
  p_emergency_hotline text default '10111'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges required' using errcode = '42501';
  end if;
  select * into v_admin from public.profiles where id = auth.uid();

  insert into public.platform_config (
    id, commission_percent, cancellation_fee_after_arrival_zar,
    request_expiry_seconds, cash_enabled, card_enabled,
    digital_wallet_enabled, emergency_hotline, updated_at
  ) values (
    'default',
    greatest(0, least(100, coalesce(p_commission_percent, 10))),
    greatest(0, coalesce(p_cancellation_fee_after_arrival_zar, 5)),
    greatest(15, least(900, coalesce(p_request_expiry_seconds, 90))),
    coalesce(p_cash_enabled, true),
    coalesce(p_card_enabled, true),
    coalesce(p_digital_wallet_enabled, true),
    left(coalesce(trim(p_emergency_hotline), '10111'), 40),
    now()
  )
  on conflict (id) do update
  set commission_percent = excluded.commission_percent,
      cancellation_fee_after_arrival_zar = excluded.cancellation_fee_after_arrival_zar,
      request_expiry_seconds = excluded.request_expiry_seconds,
      cash_enabled = excluded.cash_enabled,
      card_enabled = excluded.card_enabled,
      digital_wallet_enabled = excluded.digital_wallet_enabled,
      emergency_hotline = excluded.emergency_hotline,
      updated_at = now();

  insert into public.audit_logs (id, actor_uid, actor_email, action, target_type, target_id, summary)
  values (
    'audit_' || gen_random_uuid()::text,
    v_admin.id,
    v_admin.email,
    'platform_config_updated',
    'platform_config',
    'default',
    'Updated platform settings (commission ' || coalesce(p_commission_percent, 10)::text || '%, expiry ' || coalesce(p_request_expiry_seconds, 90)::text || 's)'
  );
end;
$$;

revoke all on function public.admin_save_platform_config(numeric, numeric, integer, boolean, boolean, boolean, text) from public, anon;
grant execute on function public.admin_save_platform_config(numeric, numeric, integer, boolean, boolean, boolean, text) to authenticated;

create or replace function public.admin_recalculate_seat_holds()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.profiles%rowtype;
  v_vehicle public.vehicles%rowtype;
  v_expected_reserved integer;
  v_clamped_reserved integer;
  v_available integer;
  v_updated integer := 0;
begin
  if not public.is_admin() then
    raise exception 'Administrator privileges required' using errcode = '42501';
  end if;
  select * into v_admin from public.profiles where id = auth.uid();

  for v_vehicle in select * from public.vehicles for update loop
    select coalesce(sum(seats_requested), 0)
      into v_expected_reserved
    from public.bookings
    where taxi_id = v_vehicle.id
      and status in ('requested', 'accepted', 'arrived');

    v_clamped_reserved := greatest(0, least(v_vehicle.capacity - v_vehicle.occupied_seats, v_expected_reserved));
    v_available := v_vehicle.capacity - v_vehicle.occupied_seats - v_clamped_reserved;

    if v_clamped_reserved <> v_vehicle.reserved_seats or v_available <> v_vehicle.available_seats then
      update public.vehicles
      set reserved_seats = v_clamped_reserved,
          available_seats = v_available,
          occupancy_status = public.compute_occupancy_status(v_vehicle.occupied_seats, v_clamped_reserved, v_vehicle.capacity),
          accepting_requests = v_vehicle.is_online and v_available > 0,
          updated_at = now()
      where id = v_vehicle.id;
      v_updated := v_updated + 1;
    end if;
  end loop;

  insert into public.audit_logs (id, actor_uid, actor_email, action, target_type, target_id, summary)
  values (
    'audit_' || gen_random_uuid()::text,
    v_admin.id,
    v_admin.email,
    'seat_holds_recalculated',
    'vehicles',
    'all',
    'Recalculated reserved seat holds across fleet (' || v_updated::text || ' vehicle(s) adjusted)'
  );

  return v_updated;
end;
$$;

revoke all on function public.admin_recalculate_seat_holds() from public, anon;
grant execute on function public.admin_recalculate_seat_holds() to authenticated;
