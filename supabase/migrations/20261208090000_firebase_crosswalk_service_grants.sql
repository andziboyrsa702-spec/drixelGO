-- Ensure trusted Edge Functions can maintain the server-only identity crosswalk.
grant select, insert, update, delete on public.firebase_uid_map to service_role;
