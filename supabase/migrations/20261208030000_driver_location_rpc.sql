-- Secure driver GPS updates for DrixGO.
-- The caller must be signed in with Supabase Auth. A driver can update only
-- the vehicle whose driver_uid matches auth.uid(); clients cannot change
-- verification, availability, or seat counters through this function.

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
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_vehicle_id is null or length(trim(p_vehicle_id)) = 0
     or p_lat is null or p_lng is null
     or p_lat < -90 or p_lat > 90
     or p_lng < -180 or p_lng > 180
     or p_heading is null or p_heading < 0 or p_heading > 360 then
    raise exception 'Invalid vehicle location';
  end if;

  update public.vehicles
  set lat = p_lat,
      lng = p_lng,
      heading = p_heading,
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
