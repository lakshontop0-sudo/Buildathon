-- =============================================================================
-- MEDTRACK — 0001 core schema
-- Owner: Member 3 (database & security). PROPOSED by Member 2 (backend).
-- Status: DRAFT until Member 3 signs off. Do not create a divergent structure:
-- every backend module in src/ reads and writes exactly these tables.
-- =============================================================================

-- gen_random_uuid() is built into PostgreSQL 13+ (no pgcrypto needed), which keeps
-- this migration portable across Supabase and a plain Postgres.


-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'user_role') then
    create type public.user_role as enum ('patient', 'caregiver', 'admin');
  end if;
  if not exists (select 1 from pg_type where typname = 'dose_status') then
    create type public.dose_status as enum
      ('pending', 'taken', 'skipped', 'missed', 'cancelled', 'superseded');
  end if;
  if not exists (select 1 from pg_type where typname = 'schedule_status') then
    create type public.schedule_status as enum
      ('active', 'cancelled', 'superseded', 'completed');
  end if;
  if not exists (select 1 from pg_type where typname = 'health_record_type') then
    create type public.health_record_type as enum
      ('blood_pressure', 'blood_glucose', 'heart_rate',
       'body_temperature', 'weight', 'symptom', 'observation');
  end if;
  if not exists (select 1 from pg_type where typname = 'stock_reason') then
    create type public.stock_reason as enum
      ('dose_taken', 'dose_correction', 'refill', 'adjustment');
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- profiles — 1:1 with auth.users
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text        not null default '',
  role        public.user_role not null default 'patient',
  phone       text,
  timezone    text        not null default 'UTC',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists profiles_role_idx on public.profiles (role);

-- ---------------------------------------------------------------------------
-- medicines
-- ---------------------------------------------------------------------------
create table if not exists public.medicines (
  id                  uuid primary key default gen_random_uuid(),
  patient_id          uuid not null references public.profiles (id) on delete cascade,
  name                text not null,
  form                text not null default 'tablet',
  strength            text,
  instructions        text,
  start_date          date not null,
  end_date            date,
  stock_initial       numeric(10, 2) not null default 0,
  stock_unit          text not null default 'tablet',
  low_stock_threshold numeric(10, 2) not null default 5,
  refill_lead_days    integer not null default 3,
  is_active           boolean not null default true,
  created_by          uuid references public.profiles (id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint medicines_dates_chk check (end_date is null or end_date >= start_date),
  constraint medicines_stock_chk check (stock_initial >= 0),
  constraint medicines_threshold_chk check (low_stock_threshold >= 0)
);

create index if not exists medicines_patient_idx
  on public.medicines (patient_id, is_active);

-- ---------------------------------------------------------------------------
-- medicine_timings — one row per daily/selected-day dosing slot
-- days_of_week: 0 = Sunday ... 6 = Saturday
-- ---------------------------------------------------------------------------
create table if not exists public.medicine_timings (
  id          uuid primary key default gen_random_uuid(),
  medicine_id uuid not null references public.medicines (id) on delete cascade,
  slot_label  text,
  time_of_day time not null,
  days_of_week smallint[] not null default '{0,1,2,3,4,5,6}',
  quantity    numeric(10, 2) not null default 1,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  constraint timings_qty_chk check (quantity > 0),
  constraint timings_days_chk check (days_of_week <@ '{0,1,2,3,4,5,6}'::smallint[])
);

create index if not exists timings_medicine_idx
  on public.medicine_timings (medicine_id) where is_active;

-- ---------------------------------------------------------------------------
-- schedules — a versioned schedule per medicine.
-- Editing a schedule closes the old version (effective_to = now) and inserts a
-- new one, so historical dose rows keep pointing at the schedule that produced
-- them and nothing is corrupted by a later edit.
-- ---------------------------------------------------------------------------
create table if not exists public.schedules (
  id             uuid primary key default gen_random_uuid(),
  medicine_id    uuid not null references public.medicines (id) on delete cascade,
  patient_id     uuid not null references public.profiles (id) on delete cascade,
  version        integer not null default 1,
  status         public.schedule_status not null default 'active',
  effective_from timestamptz not null default now(),
  effective_to   timestamptz,
  created_by     uuid references public.profiles (id),
  created_at     timestamptz not null default now(),
  unique (medicine_id, version)
);

create index if not exists schedules_patient_status_idx
  on public.schedules (patient_id, status);

-- ---------------------------------------------------------------------------
-- dose_logs — append-only dose history.
-- A correction never overwrites: a new row is inserted with supersedes_id set,
-- and the previous row flips is_current = false, status = 'superseded'.
-- ---------------------------------------------------------------------------
create table if not exists public.dose_logs (
  id             uuid primary key default gen_random_uuid(),
  schedule_id    uuid not null references public.schedules (id) on delete cascade,
  medicine_id    uuid not null references public.medicines (id) on delete cascade,
  patient_id     uuid not null references public.profiles (id) on delete cascade,
  timing_id      uuid not null references public.medicine_timings (id) on delete cascade,
  scheduled_for  timestamptz not null,
  quantity       numeric(10, 2) not null,
  status         public.dose_status not null default 'pending',
  confirmed_by   uuid references public.profiles (id),
  confirmed_role text check (confirmed_role in ('patient', 'caregiver', 'system')),
  confirmed_at   timestamptz,
  note           text,
  supersedes_id  uuid references public.dose_logs (id),
  is_current     boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint dose_qty_chk check (quantity > 0)
);

-- Idempotent generation: one generated row per (schedule, timing, time).
-- Partial on supersedes_id is null so an append-only CORRECTION can insert a new
-- row for the same slot while the original stays in history.
create unique index if not exists dose_generation_uk
  on public.dose_logs (schedule_id, timing_id, scheduled_for)
  where supersedes_id is null;

-- Exactly one current row per logical dose.
create unique index if not exists dose_current_uk
  on public.dose_logs (medicine_id, timing_id, scheduled_for)
  where is_current;

create index if not exists dose_patient_time_idx
  on public.dose_logs (patient_id, scheduled_for desc);
create index if not exists dose_pending_idx
  on public.dose_logs (patient_id, status, scheduled_for)
  where is_current;

-- ---------------------------------------------------------------------------
-- stock_ledger — the ONLY source of truth for stock movement.
-- remaining = medicines.stock_initial + sum(delta)
-- unique (dose_log_id, reason) makes a retried confirmation a no-op instead of
-- a double decrement.
-- ---------------------------------------------------------------------------
create table if not exists public.stock_ledger (
  id          uuid primary key default gen_random_uuid(),
  medicine_id uuid not null references public.medicines (id) on delete cascade,
  dose_log_id uuid references public.dose_logs (id) on delete cascade,
  delta       numeric(10, 2) not null,
  reason      public.stock_reason not null,
  note        text,
  created_by  uuid references public.profiles (id),
  created_at  timestamptz not null default now(),
  constraint ledger_dose_ref_chk
    check (reason not in ('dose_taken', 'dose_correction') or dose_log_id is not null)
);

-- Non-partial on purpose: refill/adjustment rows have a null dose_log_id and are
-- distinct from each other, so they never collide. This is the index that makes a
-- retried confirmation a no-op instead of a second decrement.
create unique index if not exists ledger_dose_once_uk
  on public.stock_ledger (dose_log_id, reason);

create index if not exists ledger_medicine_idx
  on public.stock_ledger (medicine_id, created_at desc);

-- ---------------------------------------------------------------------------
-- caregivers
-- ---------------------------------------------------------------------------
create table if not exists public.caregiver_assignments (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.profiles (id) on delete cascade,
  caregiver_id uuid not null references public.profiles (id) on delete cascade,
  relationship text,
  can_confirm  boolean not null default true,
  status       text not null default 'active'
                 check (status in ('active', 'revoked')),
  created_at   timestamptz not null default now(),
  unique (patient_id, caregiver_id),
  constraint caregiver_not_self check (patient_id <> caregiver_id)
);

create index if not exists caregiver_by_caregiver_idx
  on public.caregiver_assignments (caregiver_id, status);

create table if not exists public.escalation_rules (
  id                     uuid primary key default gen_random_uuid(),
  patient_id             uuid not null unique references public.profiles (id) on delete cascade,
  overdue_after_minutes  integer not null default 60,
  escalate_after_minutes integer not null default 120,
  enabled                boolean not null default true,
  updated_at             timestamptz not null default now()
);

create table if not exists public.caregiver_notifications (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.profiles (id) on delete cascade,
  caregiver_id uuid not null references public.profiles (id) on delete cascade,
  dose_log_id  uuid references public.dose_logs (id) on delete cascade,
  reason       text not null,
  delivered_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (caregiver_id, dose_log_id, reason)
);

create index if not exists notifications_patient_idx
  on public.caregiver_notifications (patient_id, created_at desc);

-- ---------------------------------------------------------------------------
-- health_records — records, never diagnoses
-- ---------------------------------------------------------------------------
create table if not exists public.health_records (
  id              uuid primary key default gen_random_uuid(),
  patient_id      uuid not null references public.profiles (id) on delete cascade,
  record_type     public.health_record_type not null,
  value_numeric   numeric(10, 2),
  value_secondary numeric(10, 2),
  unit            text,
  severity        smallint check (severity between 1 and 5),
  measured_at     timestamptz not null default now(),
  note            text,
  recorded_by     uuid references public.profiles (id),
  created_at      timestamptz not null default now(),
  constraint health_bp_pair_chk
    check (record_type <> 'blood_pressure'
           or (value_numeric is not null and value_secondary is not null))
);

create index if not exists health_patient_idx
  on public.health_records (patient_id, record_type, measured_at desc);

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists medicines_touch on public.medicines;
create trigger medicines_touch before update on public.medicines
  for each row execute function public.touch_updated_at();

drop trigger if exists dose_touch on public.dose_logs;
create trigger dose_touch before update on public.dose_logs
  for each row execute function public.touch_updated_at();

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();
