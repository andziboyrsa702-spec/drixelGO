-- Private storage for driver identity, licence, PDP and operating-permit files.
-- Never place KYC documents in the public drixgo-photos bucket.
-- Object path: {driver-auth-uuid}/{taxi-id}/{document-id}.{ext}

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'drixgo-kyc-private',
  'drixgo-kyc-private',
  false,
  10485760,
  array['image/jpeg','image/png','image/webp','application/pdf']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists drixgo_kyc_driver_upload_own on storage.objects;
create policy drixgo_kyc_driver_upload_own
on storage.objects for insert to authenticated
with check (
  bucket_id = 'drixgo-kyc-private'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.vehicles v
    where v.id = (storage.foldername(name))[2]
      and v.driver_uid = (select auth.uid())
  )
);

drop policy if exists drixgo_kyc_driver_read_own_or_admin on storage.objects;
create policy drixgo_kyc_driver_read_own_or_admin
on storage.objects for select to authenticated
using (
  bucket_id = 'drixgo-kyc-private'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or public.is_admin()
  )
);

drop policy if exists drixgo_kyc_driver_update_own on storage.objects;
create policy drixgo_kyc_driver_update_own
on storage.objects for update to authenticated
using (
  bucket_id = 'drixgo-kyc-private'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.vehicles v
    where v.id = (storage.foldername(name))[2]
      and v.driver_uid = (select auth.uid())
  )
)
with check (
  bucket_id = 'drixgo-kyc-private'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.vehicles v
    where v.id = (storage.foldername(name))[2]
      and v.driver_uid = (select auth.uid())
  )
);

drop policy if exists drixgo_kyc_driver_delete_own on storage.objects;
create policy drixgo_kyc_driver_delete_own
on storage.objects for delete to authenticated
using (
  bucket_id = 'drixgo-kyc-private'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.vehicles v
    where v.id = (storage.foldername(name))[2]
      and v.driver_uid = (select auth.uid())
  )
);
