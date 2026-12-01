-- ============================================================================
-- MEDTRACK  |  07_seed_fictional.sql
-- DEMO / TEST DATA ONLY. Every person, medicine and measurement below is
-- invented. Never load this file into a production project.
--
-- Accounts (also created in auth.users so the local auth shim can sign in):
--   admin@example.test        Database Admin    role=admin
--   alice@example.test        Alice Alpha       role=patient   (patient record A)
--   bob@example.test          Bob Beta          role=patient   (patient record B)
--   carol@example.test        Carol Caregiver   role=caregiver (full access to Alice)
--   dave@example.test         Dave Stranger     role=caregiver (NO access to anything)
-- ============================================================================

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-000000000001', 'admin@example.test', '{"seed":true}'),
  ('00000000-0000-4000-8000-000000000002', 'alice@example.test', '{"seed":true}'),
  ('00000000-0000-4000-8000-000000000003', 'bob@example.test',   '{"seed":true}'),
  ('00000000-0000-4000-8000-000000000004', 'carol@example.test', '{"seed":true}'),
  ('00000000-0000-4000-8000-000000000005', 'dave@example.test',  '{"seed":true}')
on conflict (id) do nothing;

insert into public.users (id, email, full_name, role) values
  ('00000000-0000-4000-8000-000000000001', 'admin@example.test', 'Database Admin',  'admin'),
  ('00000000-0000-4000-8000-000000000002', 'alice@example.test', 'Alice Alpha',     'patient'),
  ('00000000-0000-4000-8000-000000000003', 'bob@example.test',   'Bob Beta',        'patient'),
  ('00000000-0000-4000-8000-000000000004', 'carol@example.test', 'Carol Caregiver', 'caregiver'),
  ('00000000-0000-4000-8000-000000000005', 'dave@example.test',  'Dave Stranger',   'caregiver')
on conflict (id) do nothing;

insert into public.patients (id, user_id, full_name, date_of_birth, gender, blood_group, allergies, emergency_contact_name, emergency_contact_phone) values
  ('a0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002',
   'Alice Alpha', '1984-03-12', 'female', 'O+', '{penicillin}',
   'Carol Caregiver', '+15550100'),
  ('b0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003',
   'Bob Beta', '1971-11-02', 'male', 'A-', '{}',
   'Bob Beta', '+15550101')
on conflict (id) do nothing;

-- Alice's daughter has full access; Dave is a stranger with no row at all.
insert into public.caregivers (id, patient_id, caregiver_user_id, relationship, permission_level, status, granted_by, granted_at) values
  ('c1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
   '00000000-0000-4000-8000-000000000004', 'daughter', 'full', 'active',
   '00000000-0000-4000-8000-000000000002', now())
on conflict (id) do nothing;

insert into public.medicines (id, patient_id, name, dosage, form, frequency, instructions, prescribed_by, created_by) values
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
   'Metformin', '500 mg', 'tablet', 'twice daily', 'Take with food', 'Dr. Fictional', '00000000-0000-4000-8000-000000000002'),
  ('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001',
   'Amlodipine', '5 mg', 'tablet', 'once daily', 'Take in the morning', 'Dr. Fictional', '00000000-0000-4000-8000-000000000002'),
  ('c0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001',
   'Atorvastatin', '20 mg', 'tablet', 'once daily at night', 'Take before bed', 'Dr. Fictional', '00000000-0000-4000-8000-000000000003')
on conflict (id) do nothing;

insert into public.schedules (id, medicine_id, patient_id, time_of_day, days_of_week, quantity, created_by) values
  ('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000001', '08:00', '{1,2,3,4,5,6,7}', '1 tablet', '00000000-0000-4000-8000-000000000002'),
  ('d0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000001', '20:00', '{1,2,3,4,5,6,7}', '1 tablet', '00000000-0000-4000-8000-000000000002'),
  ('d0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000003',
   'b0000000-0000-4000-8000-000000000001', '21:00', '{1,2,3,4,5,6,7}', '1 tablet', '00000000-0000-4000-8000-000000000003')
on conflict (id) do nothing;

insert into public.dose_logs (id, schedule_id, medicine_id, patient_id, scheduled_at, status, taken_at, recorded_by) values
  ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
   'c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
   '2026-11-30 08:00+00', 'taken', '2026-11-30 08:07+00', '00000000-0000-4000-8000-000000000002'),
  ('e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000002',
   'c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
   '2026-11-30 20:00+00', 'missed', null, null),
  ('e0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000003',
   'c0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001',
   '2026-11-30 21:00+00', 'skipped', null, '00000000-0000-4000-8000-000000000003')
on conflict (id) do nothing;

insert into public.prescriptions (id, patient_id, medicine_id, doctor_name, hospital, prescription_date, file_path, created_by) values
  ('f0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
   'c0000000-0000-4000-8000-000000000001', 'Dr. Fictional', 'Example General Hospital',
   '2026-11-01', 'a0000000-0000-4000-8000-000000000001/metformin-script.pdf',
   '00000000-0000-4000-8000-000000000002')
on conflict (id) do nothing;

insert into public.health_records (id, patient_id, recorded_at, systolic, diastolic, blood_sugar, weight_kg, temperature_c, heart_rate, symptoms, recorded_by) values
  ('1a000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
   '2026-11-30 07:30+00', 128, 82, 142.00, 68.40, 36.7, 74, '{fatigue}', '00000000-0000-4000-8000-000000000002'),
  ('1a000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
   '2026-11-30 08:15+00', 135, 88, 118.00, 81.20, 36.5, 69, '{}', '00000000-0000-4000-8000-000000000003')
on conflict (id) do nothing;
