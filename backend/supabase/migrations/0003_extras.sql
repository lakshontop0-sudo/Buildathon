-- ============================================================================
-- 0003_extras.sql — prescriptions, audit trail, notification read-state
--
-- Additive only: nothing here alters an existing table or policy. Written in
-- the same style as 0001/0002 (profile ids are auth.users ids; access is
-- expressed with the existing public.is_caregiver_of() helper).
--
-- This migration backs the routes added in src/api/extras.ts:
--   /api/prescriptions, /api/audit-logs, /api/notifications
-- The API also works without it in DATA_MODE=memory (which is what the demo
-- runs on); applying it is what makes those routes persistent on Supabase.
-- ============================================================================

/* ------------------------------------------------------------ prescriptions */
create table if not exists public.prescriptions (
  id                uuid primary key default gen_random_uuid(),
  patient_id        uuid not null references public.profiles(id) on delete cascade,
  medicine_id       uuid references public.medicines(id) on delete set null,
  doctor_name       text,
  hospital          text,
  prescription_date date not null default current_date,
  notes             text,
  -- Storage key for a future upload feature. No file is uploaded yet: the
  -- column exists so adding that feature does not need a migration.
  file_name         text,
  created_by        uuid references public.profiles(id) on delete set null,
  created_at        timestamptz not null default now(),
  constraint prescriptions_notes_len check (notes is null or length(notes) <= 2000)
);
create index if not exists prescriptions_patient_idx
  on public.prescriptions (patient_id, prescription_date desc);

/* ---------------------------------------------------------------- audit ---- */
-- Append-only. No password, token or health reading value is written here —
-- the API records "who did what to which record", never the record's content.
create table if not exists public.audit_logs (
  id         uuid primary key default gen_random_uuid(),
  patient_id uuid references public.profiles(id) on delete cascade,
  actor_id   uuid references public.profiles(id) on delete set null,
  actor_name text,
  actor_role text,
  action     text not null,
  entity     text not null,
  entity_id  text,
  summary    text not null,
  metadata   jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_patient_idx on public.audit_logs (patient_id, created_at desc);
create index if not exists audit_logs_actor_idx   on public.audit_logs (actor_id, created_at desc);

/* -------------------------------------------------- notification read state */
create table if not exists public.notification_reads (
  patient_id      uuid not null references public.profiles(id) on delete cascade,
  notification_id text not null,
  read_at         timestamptz not null default now(),
  primary key (patient_id, notification_id)
);

/* ------------------------------------------------------------------ RLS ---- */
alter table public.prescriptions        enable row level security;
alter table public.audit_logs           enable row level security;
alter table public.notification_reads   enable row level security;

-- prescriptions: the patient, an active caregiver (read), and admins
drop policy if exists prescriptions_read on public.prescriptions;
create policy prescriptions_read on public.prescriptions
  for select using (patient_id = auth.uid() or public.is_caregiver_of(patient_id));

drop policy if exists prescriptions_write on public.prescriptions;
create policy prescriptions_write on public.prescriptions
  for insert with check (patient_id = auth.uid() and created_by = auth.uid());

drop policy if exists prescriptions_delete on public.prescriptions;
create policy prescriptions_delete on public.prescriptions
  for delete using (patient_id = auth.uid());

-- audit: a patient sees their own trail; a caregiver sees what they did
drop policy if exists audit_read on public.audit_logs;
create policy audit_read on public.audit_logs
  for select using (patient_id = auth.uid() or actor_id = auth.uid());

-- audit rows are written by the API's service-role connection only:
-- no insert/update/delete policy exists for authenticated users, so a client
-- cannot forge or erase one.

-- notification read state belongs to the reader
drop policy if exists notification_reads_own on public.notification_reads;
create policy notification_reads_own on public.notification_reads
  for all using (patient_id = auth.uid()) with check (patient_id = auth.uid());

/* --------------------------------------------------------------- grants ---- */
grant select, insert, delete on public.prescriptions      to authenticated;
grant select                 on public.audit_logs         to authenticated;
grant select, insert, delete on public.notification_reads to authenticated;
revoke update on public.prescriptions from authenticated;
revoke update, delete on public.audit_logs from authenticated;
