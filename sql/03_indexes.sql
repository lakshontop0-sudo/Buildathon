-- ============================================================================
-- MEDTRACK  |  03_indexes.sql
-- Every foreign key gets an index (Postgres does not create them) and the
-- screens described in the brief get a covering index for their main query.
-- ============================================================================

-- patients
create index if not exists patients_user_idx on public.patients (user_id);

-- caregivers: the hot path of every RLS check is
--   "is there an ACTIVE caregiver row for (patient_id, auth.uid()) ?"
create index if not exists caregivers_lookup_idx
  on public.caregivers (patient_id, caregiver_user_id)
  where status = 'active';
create index if not exists caregivers_user_idx on public.caregivers (caregiver_user_id);

-- medicines
create index if not exists medicines_patient_idx on public.medicines (patient_id, is_active);
create index if not exists medicines_name_trgm_idx on public.medicines using gin (name extensions.gin_trgm_ops);

-- schedules
create index if not exists schedules_patient_idx  on public.schedules (patient_id, is_active);
create index if not exists schedules_medicine_idx on public.schedules (medicine_id);

-- dose_logs
create index if not exists dose_logs_medicine_idx on public.dose_logs (medicine_id);
create index if not exists dose_logs_schedule_idx on public.dose_logs (schedule_id);
create index if not exists dose_logs_status_idx   on public.dose_logs (patient_id, status, scheduled_at);

-- prescriptions
create index if not exists prescriptions_patient_idx on public.prescriptions (patient_id, prescription_date desc);
create index if not exists prescriptions_medicine_idx on public.prescriptions (medicine_id);

-- health_records
create index if not exists health_records_patient_idx on public.health_records (patient_id, recorded_at desc);

-- users
create index if not exists users_role_idx on public.users (role) where is_active;
