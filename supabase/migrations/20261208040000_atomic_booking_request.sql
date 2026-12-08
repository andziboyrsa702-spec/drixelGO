-- Atomic passenger seat-request creation.
-- Seat counts, fare calculation, expiry, and PIN hashing happen in PostgreSQL
-- so two passengers cannot reserve the same final seat concurrently.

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
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_vehicle public.vehicles%rowtype;
  v_config public.platform_config%rowtype;
  v_seats integer;
  v_available integer;
  v_fare numeric(10,2);
  v_fee numeric(10,2);
  v_pin text;
  v_expires timestamptz;
  v_booking public.bookings%rowtype;
  v_random bytea;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_booking_id is null or p_booking_id !~ '^[A-Za-z0-9_-]{1,128}$' then
    raise exception 'Invalid booking ID';
  end if;
  v_seats := greatest(1, least(4, coalesce(p_seats_requested, 1)));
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

  insert into public.bookings (
    id, passenger_uid, passenger_name, driver_uid, taxi_id, operator_uid,
    registration_plate, route_id, route_name,
    pickup_address, pickup_lat, pickup_lng, destination_address, destination_lat, destination_lng,
    seats_requested, fare_zar, platform_fee_zar, driver_earnings_zar,
    payment_method, payment_status, status, boarding_pin_hash, boarding_method,
    expires_at, cancellation_fee_zar, cancel_reason
  ) values (
    p_booking_id, v_user_id, left(coalesce(nullif(trim(p_passenger_name),''),'Passenger'),80),
    v_vehicle.driver_uid, v_vehicle.id, v_vehicle.operator_uid,
    v_vehicle.registration_plate, v_vehicle.route_id, v_vehicle.route_name,
    left(coalesce(nullif(trim(p_pickup_address),''),'Current GPS Location'),160),
    p_pickup_lat, p_pickup_lng,
    left(coalesce(nullif(trim(p_destination_address),''),v_vehicle.destination_name),160),
    p_destination_lat, p_destination_lng,
    v_seats, v_fare, v_fee, v_fare-v_fee,
    p_payment_method, 'pending', 'requested',
    encode(digest(v_pin || p_booking_id, 'sha256'),'hex'),
    'pending', v_expires, 0, ''
  ) returning * into v_booking;

  update public.vehicles
  set reserved_seats = reserved_seats + v_seats,
      available_seats = capacity - occupied_seats - reserved_seats - v_seats,
      accepting_requests = is_online and (capacity - occupied_seats - reserved_seats - v_seats) > 0,
      updated_at = now()
  where id = v_vehicle.id;

  return jsonb_build_object(
    'booking', to_jsonb(v_booking),
    'boarding_pin', v_pin,
    'expires_at_ms', floor(extract(epoch from v_expires) * 1000)
  );
end;
$$;

revoke all on function public.create_taxi_seat_request(text,text,text,text,double precision,double precision,text,double precision,double precision,integer,text) from public, anon;
grant execute on function public.create_taxi_seat_request(text,text,text,text,double precision,double precision,text,double precision,double precision,integer,text) to authenticated;
