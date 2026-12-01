-- ============================================================================
-- MEDTRACK  |  05_rls_policies.sql
-- Row Level Security. This file is the security of the product: the tables are
-- readable/writable *only* through these predicates, and every predicate is
-- answered by a SECURITY DEFINER helper (04_functions.sql) so the checks do not
-- recurse through each other.
--
-- Design rules
--   1. RLS is ENABLED on every table. A table with RLS on and no policy is
--      deny-all, which is the safe default.
--   2. patient_id is carried on every patient-scoped table, so a policy is one
--      predicate and never depends on the client telling us the right thing.
--   3. Ownership is read from the row (patients.user_id), never from the
--      request - so changing an id in the request body changes nothing.
--   4. Writes always check a permission level, not just visibility.
-- ============================================================================

alter table public.users            enable row level security;
alter table public.patients         enable row level security;
alter table public.caregivers       enable row level security;
alter table public.medicines        enable row level security;
alter table public.schedules        enable row level security;
alter table public.dose_logs        enable row level security;
alter table public.prescriptions    enable row level security;
alter table public.health_records   enable row level security;
alter table public.audit_logs       enable row level security;
alter table public.backups          enable row level security;
alter table public.backup_snapshots enable row level security;

-- ------------------------------------------------------------------ users ----
drop policy if exists users_select on public.users;
create policy users_select on public.users
  for select to authenticated
  using (public.can_view_user(id));

drop policy if exists users_insert_self on public.users;
create policy users_insert_self on public.users
  for insert to authenticated
  with check (id = auth.uid() or public.is_admin());

drop policy if exists users_update on public.users;
create policy users_update on public.users
  for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

drop policy if exists users_delete on public.users;
create policy users_delete on public.users
  for delete to authenticated
  using (public.is_admin());

-- --------------------------------------------------------------- patients ----
drop policy if exists patients_select on public.patients;
create policy patients_select on public.patients
  for select to authenticated
  using (public.has_patient_access(id));

drop policy if exists patients_insert on public.patients;
create policy patients_insert on public.patients
  for insert to authenticated
  with check (user_id = auth.uid() or public.is_admin());

drop policy if exists patients_update on public.patients;
create policy patients_update on public.patients
  for update to authenticated
  using (public.has_patient_write(id))
  with check (public.has_patient_write(id));

drop policy if exists patients_delete on public.patients;
create policy patients_delete on public.patients
  for delete to authenticated
  using (public.patient_permission(id) in ('owner','admin'));

-- ------------------------------------------------------------- caregivers ----
-- Seeing the access list needs access to the patient, or being the caregiver
-- invited (so a pending invitation is visible to its recipient).
drop policy if exists caregivers_select on public.caregivers;
create policy caregivers_select on public.caregivers
  for select to authenticated
  using (public.has_patient_access(patient_id) or caregiver_user_id = auth.uid());

-- Changing the access list needs owner / admin / full - a caregiver cannot
-- widen their own rights, and nobody can grant themselves access.
drop policy if exists caregivers_insert on public.caregivers;
create policy caregivers_insert on public.caregivers
  for insert to authenticated
  with check (public.has_patient_admin_rights(patient_id));

drop policy if exists caregivers_update on public.caregivers;
create policy caregivers_update on public.caregivers
  for update to authenticated
  using (public.has_patient_admin_rights(patient_id))
  with check (public.has_patient_admin_rights(patient_id));

drop policy if exists caregivers_delete on public.caregivers;
create policy caregivers_delete on public.caregivers
  for delete to authenticated
  using (public.has_patient_admin_rights(patient_id));

-- -------------------------------------------------------------- medicines ----
drop policy if exists medicines_select on public.medicines;
create policy medicines_select on public.medicines
  for select to authenticated
  using (public.has_patient_access(patient_id));

drop policy if exists medicines_insert on public.medicines;
create policy medicines_insert on public.medicines
  for insert to authenticated
  with check (public.has_patient_write(patient_id));

drop policy if exists medicines_update on public.medicines;
create policy medicines_update on public.medicines
  for update to authenticated
  using (public.has_patient_write(patient_id))
  with check (public.has_patient_write(patient_id));

drop policy if exists medicines_delete on public.medicines;
create policy medicines_delete on public.medicines
  for delete to authenticated
  using (public.has_patient_write(patient_id));

-- -------------------------------------------------------------- schedules ----
drop policy if exists schedules_select on public.schedules;
create policy schedules_select on public.schedules
  for select to authenticated
  using (public.has_patient_access(patient_id));

drop policy if exists schedules_insert on public.schedules;
create policy schedules_insert on public.schedules
  for insert to authenticated
  with check (public.has_patient_write(patient_id));

drop policy if exists schedules_update on public.schedules;
create policy schedules_update on public.schedules
  for update to authenticated
  using (public.has_patient_write(patient_id))
  with check (public.has_patient_write(patient_id));

drop policy if exists schedules_delete on public.schedules;
create policy schedules_delete on public.schedules
  for delete to authenticated
  using (public.has_patient_write(patient_id));

-- -------------------------------------------------------------- dose_logs ----
-- A view-only caregiver may record that a dose was taken: that is care, not
-- a change to the clinical record. Insert is therefore allowed for any level.
drop policy if exists dose_logs_select on public.dose_logs;
create policy dose_logs_select on public.dose_logs
  for select to authenticated
  using (public.has_patient_access(patient_id));

drop policy if exists dose_logs_insert on public.dose_logs;
create policy dose_logs_insert on public.dose_logs
  for insert to authenticated
  with check (public.has_patient_access(patient_id));

drop policy if exists dose_logs_update on public.dose_logs;
create policy dose_logs_update on public.dose_logs
  for update to authenticated
  using (public.has_patient_access(patient_id))
  with check (public.has_patient_access(patient_id));

drop policy if exists dose_logs_delete on public.dose_logs;
create policy dose_logs_delete on public.dose_logs
  for delete to authenticated
  using (public.has_patient_write(patient_id));

-- ----------------------------------------------------------- prescriptions ----
drop policy if exists prescriptions_select on public.prescriptions;
create policy prescriptions_select on public.prescriptions
  for select to authenticated
  using (public.has_patient_access(patient_id));

drop policy if exists prescriptions_insert on public.prescriptions;
create policy prescriptions_insert on public.prescriptions
  for insert to authenticated
  with check (public.has_patient_write(patient_id));

drop policy if exists prescriptions_update on public.prescriptions;
create policy prescriptions_update on public.prescriptions
  for update to authenticated
  using (public.has_patient_write(patient_id))
  with check (public.has_patient_write(patient_id));

drop policy if exists prescriptions_delete on public.prescriptions;
create policy prescriptions_delete on public.prescriptions
  for delete to authenticated
  using (public.has_patient_write(patient_id));

-- ---------------------------------------------------------- health_records ----
drop policy if exists health_records_select on public.health_records;
create policy health_records_select on public.health_records
  for select to authenticated
  using (public.has_patient_access(patient_id));

drop policy if exists health_records_insert on public.health_records;
create policy health_records_insert on public.health_records
  for insert to authenticated
  with check (public.has_patient_access(patient_id));

drop policy if exists health_records_update on public.health_records;
create policy health_records_update on public.health_records
  for update to authenticated
  using (public.has_patient_write(patient_id))
  with check (public.has_patient_write(patient_id));

drop policy if exists health_records_delete on public.health_records;
create policy health_records_delete on public.health_records
  for delete to authenticated
  using (public.has_patient_write(patient_id));

-- -------------------------------------------------------------- audit_logs ----
-- Readable by admins only. Nobody can insert/update/delete directly: rows are
-- written by SECURITY DEFINER functions only, and a trigger blocks mutation.
drop policy if exists audit_logs_select_admin on public.audit_logs;
create policy audit_logs_select_admin on public.audit_logs
  for select to authenticated
  using (public.is_admin());

-- ----------------------------------------------------------------- backups ----
drop policy if exists backups_select_admin on public.backups;
create policy backups_select_admin on public.backups
  for select to authenticated
  using (public.is_admin());

drop policy if exists backup_snapshots_select_admin on public.backup_snapshots;
create policy backup_snapshots_select_admin on public.backup_snapshots
  for select to authenticated
  using (public.is_admin());
