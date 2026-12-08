-- Trusted scheduled expiry worker. Execute only from service_role / Supabase Cron.
create or replace function public.expire_stale_taxi_bookings()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings%rowtype;
  v_count integer := 0;
begin
  for v_booking in
    select * from public.bookings
    where status='requested' and expires_at is not null and expires_at <= now()
    order by expires_at
    for update skip locked
    limit 200
  loop
    update public.vehicles
      set reserved_seats=greatest(0,reserved_seats-v_booking.seats_requested),
          available_seats=capacity-occupied_seats-greatest(0,reserved_seats-v_booking.seats_requested),
          accepting_requests=is_online and (capacity-occupied_seats-greatest(0,reserved_seats-v_booking.seats_requested))>0,
          updated_at=now()
      where id=v_booking.taxi_id;

    update public.bookings set status='expired',
      cancel_reason='No driver accepted within the response window',
      updated_at=now()
      where id=v_booking.id and status='requested';

    insert into public.notifications(id,recipient_uid,title,body,type,booking_id)
      values ('expire_'||gen_random_uuid()::text,v_booking.passenger_uid,
        'Seat Request Expired','The driver did not accept your request in time.','booking',v_booking.id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.expire_stale_taxi_bookings() from public, anon, authenticated;
grant execute on function public.expire_stale_taxi_bookings() to service_role;
