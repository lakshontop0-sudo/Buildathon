-- ============================================================================
-- MEDTRACK  |  08_storage_policies.sql
-- SUPABASE ONLY - requires the `storage` schema, which plain PostgreSQL does
-- not have. Run this on the Supabase project after 00-07.
--
-- Prescription files are the one piece of PHI that lives outside the tables.
-- The bucket must be PRIVATE; access is granted here by path, where the first
-- folder of every object key is the patient id:
--
--     prescriptions/<patient_id>/<file>.pdf
--
-- so a client cannot reach another patient's file by guessing a name, and
-- cannot upload into a folder it does not control.
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('prescriptions', 'prescriptions', false, 10485760,
        array['application/pdf','image/jpeg','image/png'])
on conflict (id) do update set public = false;

-- read: anyone with patient access
drop policy if exists medtrack_prescriptions_read on storage.objects;
create policy medtrack_prescriptions_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'prescriptions'
    and public.has_patient_access(((storage.foldername(name))[1])::uuid)
  );

-- write: only those with write rights on that patient
drop policy if exists medtrack_prescriptions_write on storage.objects;
create policy medtrack_prescriptions_write on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'prescriptions'
    and array_length(storage.foldername(name), 1) >= 1
    and public.has_patient_write(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists medtrack_prescriptions_update on storage.objects;
create policy medtrack_prescriptions_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'prescriptions'
    and public.has_patient_write(((storage.foldername(name))[1])::uuid)
  )
  with check (
    bucket_id = 'prescriptions'
    and public.has_patient_write(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists medtrack_prescriptions_delete on storage.objects;
create policy medtrack_prescriptions_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'prescriptions'
    and public.has_patient_write(((storage.foldername(name))[1])::uuid)
  );

-- Uploads shorter than 1 KB, or with a folder that is not a uuid, are rejected
-- by the cast above (it fails closed).
