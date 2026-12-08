-- Schedule automatic stale booking expiry worker every minute via pg_cron.
-- Idempotent and safe when pg_cron is enabled on Supabase Cloud.

create extension if not exists pg_cron with schema extensions;

do $$
declare
  v_job_id bigint;
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    select jobid into v_job_id
    from cron.job
    where jobname = 'drixgo-expire-stale-bookings'
    limit 1;

    if v_job_id is not null then
      perform cron.unschedule(v_job_id);
    end if;

    perform cron.schedule(
      'drixgo-expire-stale-bookings',
      '* * * * *',
      'select public.expire_stale_taxi_bookings();'
    );
  end if;
exception
  when insufficient_privilege then null;
  when undefined_function then null;
  when undefined_table then null;
end;
$$;
