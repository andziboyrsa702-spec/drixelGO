-- Server-authoritative booking lifecycle. Every transition runs in one
-- transaction with ownership checks and synchronized seat counters.
create or replace function public.transition_taxi_booking(
  p_booking_id text,
  p_action text,
  p_reason text default '',
  p_boarding_pin text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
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
  v_available integer;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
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
    -- Expiry is server-only; no authenticated client can force it.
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
    v_new_status := 'rejected';
    v_reserved := greatest(0, v_reserved - v_booking.seats_requested);
    v_notification_uid := v_booking.passenger_uid;
    v_title := 'Seat Request Declined';
    v_body := left(coalesce(nullif(trim(p_reason),''),'The driver declined your request.'),260);
  elsif p_action = 'arrive' then
    if v_booking.status <> 'accepted' then raise exception 'Only an accepted booking can be marked arrived'; end if;
    v_new_status := 'arrived';
    v_notification_uid := v_booking.passenger_uid;
    v_title := 'Your Taxi Has Arrived';
    v_body := v_vehicle.registration_plate || ' is at your pickup point. Confirm your boarding PIN with the driver.';
    v_type := 'boarding';
  elsif p_action = 'board' then
    if v_booking.status not in ('accepted','arrived') then raise exception 'Booking cannot be boarded in its current state'; end if;
    if length(trim(coalesce(p_boarding_pin,''))) <> 4 or trim(p_boarding_pin) !~ '^[0-9]{4}$'
       or encode(digest(trim(p_boarding_pin) || v_booking.id, 'sha256'),'hex') <> v_booking.boarding_pin_hash then
      raise exception 'Incorrect boarding PIN' using errcode = '42501';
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
    if v_booking.status <> 'in_progress' then raise exception 'Only an active trip can be completed'; end if;
    if v_occupied < v_booking.seats_requested then raise exception 'Occupied seat counter is inconsistent'; end if;
    v_occupied := v_occupied - v_booking.seats_requested;
    v_new_status := 'completed';
    v_notification_uid := v_booking.passenger_uid;
    v_title := 'Trip Completed';
    v_body := 'Your trip has been completed. Payment remains ' || v_booking.payment_status || '.';
    v_type := 'payout';
  elsif p_action = 'cancel' then
    if v_booking.status not in ('requested','accepted','arrived') then raise exception 'This booking can no longer be cancelled'; end if;
    if v_booking.status = 'arrived' then
      v_fee := coalesce(v_config.cancellation_fee_after_arrival_zar,0);
    end if;
    v_reserved := greatest(0, v_reserved - v_booking.seats_requested);
    v_new_status := 'cancelled';
    v_notification_uid := v_booking.driver_uid;
    v_title := 'Seat Request Cancelled';
    v_body := left(coalesce(nullif(trim(p_reason),''),'The passenger cancelled the request.'),260);
  elsif p_action = 'cash_paid' then
    if v_booking.status <> 'completed' or v_booking.payment_method <> 'cash' then
      raise exception 'Only completed cash bookings can be settled';
    end if;
    if v_booking.payment_status = 'paid' then return jsonb_build_object('status','completed','payment_status','paid'); end if;
    if v_booking.payment_status <> 'pending' then raise exception 'Cash payment is not pending'; end if;
    update public.bookings set payment_status='paid', updated_at=now() where id=p_booking_id;
    insert into public.audit_logs(id,actor_uid,action,target_type,target_id,summary)
      values ('cash_'||gen_random_uuid()::text,v_uid,'cash_payment_confirmed','booking',p_booking_id,'Driver confirmed cash collection');
    return jsonb_build_object('status','completed','payment_status','paid');
  end if;

  update public.vehicles
  set reserved_seats = v_reserved,
      occupied_seats = v_occupied,
      available_seats = capacity - v_occupied - v_reserved,
      occupancy_status = case
        when v_occupied + v_reserved = 0 then 'empty'
        when (v_occupied + v_reserved)::numeric / capacity >= 0.85 then 'full'
        when (v_occupied + v_reserved)::numeric / capacity >= 0.60 then 'almost_full'
        else 'few_seats' end,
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
