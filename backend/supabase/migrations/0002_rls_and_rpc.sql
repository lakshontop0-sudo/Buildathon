-- =============================================================================
-- MEDTRACK — 0002 row level security + server-side functions
-- Owner: Member 3 (security policies). PROPOSED by Member 2 (backend logic).
-- The backend calls these RPCs with the caller's JWT, so policies apply to the
-- real user; the service role is used only for scheduled jobs (reminder sweep).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Helper: does the current user have an active assignment to this patient?
-- ---------------------------------------------------------------------------
create or replace function public.is_caregiver_of(p_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.caregiver_assignments ca
     where ca.patient_id = p_patient_id
       and ca.caregiver_id = auth.uid()
       and ca.status = 'active'
  );
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.profiles              enable row level security;
alter table public.medicines             enable row level security;
alter table public.medicine_timings      enable row level security;
alter table public.schedules             enable row level security;
alter table public.dose_logs             enable row level security;
alter table public.stock_ledger          enable row level security;
alter table public.caregiver_assignments enable row level security;
alter table public.escalation_rules      enable row level security;
alter table public.caregiver_notifications enable row level security;
alter table public.health_records        enable row level security;

-- profiles ------------------------------------------------------------------
drop policy if exists profiles_self_read on public.profiles;
create policy profiles_self_read on public.profiles
  for select using (
    id = auth.uid()
    or public.is_caregiver_of(id)
    or exists (select 1 from public.caregiver_assignments ca
                where ca.caregiver_id = auth.uid()
                  and ca.patient_id = profiles.id
                  and ca.status = 'active')
  );

drop policy if exists profiles_self_write on public.profiles;
create policy profiles_self_write on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists profiles_self_insert on public.profiles;
create policy profiles_self_insert on public.profiles
  for insert with check (id = auth.uid());

-- medicines -----------------------------------------------------------------
drop policy if exists medicines_patient_all on public.medicines;
create policy medicines_patient_all on public.medicines
  for all using (patient_id = auth.uid()) with check (patient_id = auth.uid());

drop policy if exists medicines_caregiver_read on public.medicines;
create policy medicines_caregiver_read on public.medicines
  for select using (public.is_caregiver_of(patient_id));

-- medicine_timings ----------------------------------------------------------
drop policy if exists timings_patient_all on public.medicine_timings;
create policy timings_patient_all on public.medicine_timings
  for all using (
    exists (select 1 from public.medicines m
             where m.id = medicine_id and m.patient_id = auth.uid())
  ) with check (
    exists (select 1 from public.medicines m
             where m.id = medicine_id and m.patient_id = auth.uid())
  );

drop policy if exists timings_caregiver_read on public.medicine_timings;
create policy timings_caregiver_read on public.medicine_timings
  for select using (
    exists (select 1 from public.medicines m
             where m.id = medicine_id and public.is_caregiver_of(m.patient_id))
  );

-- schedules -----------------------------------------------------------------
drop policy if exists schedules_patient_all on public.schedules;
create policy schedules_patient_all on public.schedules
  for all using (patient_id = auth.uid()) with check (patient_id = auth.uid());

drop policy if exists schedules_caregiver_read on public.schedules;
create policy schedules_caregiver_read on public.schedules
  for select using (public.is_caregiver_of(patient_id));

-- dose_logs -----------------------------------------------------------------
drop policy if exists dose_patient_read on public.dose_logs;
create policy dose_patient_read on public.dose_logs
  for select using (patient_id = auth.uid());

drop policy if exists dose_patient_write on public.dose_logs;
create policy dose_patient_write on public.dose_logs
  for insert with check (patient_id = auth.uid());

drop policy if exists dose_patient_update on public.dose_logs;
create policy dose_patient_update on public.dose_logs
  for update using (patient_id = auth.uid()) with check (patient_id = auth.uid());

drop policy if exists dose_caregiver_read on public.dose_logs;
create policy dose_caregiver_read on public.dose_logs
  for select using (public.is_caregiver_of(patient_id));

drop policy if exists dose_caregiver_confirm on public.dose_logs;
create policy dose_caregiver_confirm on public.dose_logs
  for update using (
    public.is_caregiver_of(patient_id)
    and exists (select 1 from public.caregiver_assignments ca
                 where ca.patient_id = dose_logs.patient_id
                   and ca.caregiver_id = auth.uid()
                   and ca.status = 'active'
                   and ca.can_confirm)
  );

-- stock_ledger --------------------------------------------------------------
drop policy if exists ledger_patient_all on public.stock_ledger;
create policy ledger_patient_all on public.stock_ledger
  for all using (
    exists (select 1 from public.medicines m
             where m.id = medicine_id and m.patient_id = auth.uid())
  ) with check (
    exists (select 1 from public.medicines m
             where m.id = medicine_id and m.patient_id = auth.uid())
  );

drop policy if exists ledger_caregiver_read on public.stock_ledger;
create policy ledger_caregiver_read on public.stock_ledger
  for select using (
    exists (select 1 from public.medicines m
             where m.id = medicine_id and public.is_caregiver_of(m.patient_id))
  );

-- caregiver_assignments -----------------------------------------------------
drop policy if exists assignments_party_read on public.caregiver_assignments;
create policy assignments_party_read on public.caregiver_assignments
  for select using (patient_id = auth.uid() or caregiver_id = auth.uid());

drop policy if exists assignments_patient_write on public.caregiver_assignments;
create policy assignments_patient_write on public.caregiver_assignments
  for all using (patient_id = auth.uid()) with check (patient_id = auth.uid());

-- escalation_rules / notifications ------------------------------------------
drop policy if exists rules_patient_all on public.escalation_rules;
create policy rules_patient_all on public.escalation_rules
  for all using (patient_id = auth.uid()) with check (patient_id = auth.uid());

drop policy if exists notifications_party_read on public.caregiver_notifications;
create policy notifications_party_read on public.caregiver_notifications
  for select using (patient_id = auth.uid() or caregiver_id = auth.uid());

-- health_records ------------------------------------------------------------
drop policy if exists health_patient_all on public.health_records;
create policy health_patient_all on public.health_records
  for all using (patient_id = auth.uid()) with check (patient_id = auth.uid());

drop policy if exists health_caregiver_read on public.health_records;
create policy health_caregiver_read on public.health_records
  for select using (public.is_caregiver_of(patient_id));

-- Drop-then-create so re-applying this migration after a signature change cannot
-- leave a stale overload behind (create or replace cannot change parameters).
drop function if exists public.confirm_dose(uuid, text, text, numeric);
drop function if exists public.confirm_dose(uuid, text, uuid, text, numeric);
drop function if exists public.correct_dose(uuid, text, text, numeric);
drop function if exists public.correct_dose(uuid, text, text, uuid, numeric);
drop function if exists public.ensure_dose(uuid, uuid, timestamptz, numeric);
drop function if exists public.ensure_dose(uuid, uuid, timestamptz, numeric, uuid);

-- ---------------------------------------------------------------------------
-- RPC: confirm_dose — the single atomic path for Taken / Skipped.
-- Idempotent: repeating the same confirmation is a no-op, and the unique
-- index on stock_ledger(dose_log_id, reason) blocks a double decrement.
-- ---------------------------------------------------------------------------
create or replace function public.confirm_dose(
  p_dose_log_id uuid,
  p_status      text,
  p_actor       uuid,
  p_note        text default null,
  p_quantity    numeric default null
)
returns public.dose_logs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row   public.dose_logs;
  v_patient uuid;
  v_allowed boolean;
  v_actor_role text;
begin
  if p_status not in ('taken', 'skipped') then
    raise exception 'INVALID_STATUS: %', p_status using errcode = '22023';
  end if;

  select * into v_row from public.dose_logs where id = p_dose_log_id for update;
  if not found then
    raise exception 'DOSE_NOT_FOUND' using errcode = 'P0002';
  end if;

  v_patient := v_row.patient_id;
  select exists (
    select 1 from public.caregiver_assignments ca
     where ca.patient_id = v_patient
       and ca.caregiver_id = p_actor
       and ca.status = 'active'
       and ca.can_confirm
  ) into v_allowed;

  if v_patient <> p_actor and not v_allowed then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  v_actor_role := case when v_patient = p_actor then 'patient' else 'caregiver' end;

  -- already confirmed the same way -> no-op, keep history untouched
  if v_row.status = p_status::public.dose_status
     and v_row.is_current and v_row.status in ('taken', 'skipped') then
    return v_row;
  end if;

  update public.dose_logs
     set status         = p_status::public.dose_status,
         confirmed_by   = p_actor,
         confirmed_role = v_actor_role,
         confirmed_at   = now(),
         note           = coalesce(p_note, note),
         quantity       = coalesce(p_quantity, quantity)
   where id = p_dose_log_id
  returning * into v_row;

  if p_status = 'taken' then
    insert into public.stock_ledger
      (medicine_id, dose_log_id, delta, reason, created_by)
    values
      (v_row.medicine_id, v_row.id, -v_row.quantity, 'dose_taken', p_actor)
    on conflict (dose_log_id, reason) do nothing;
  end if;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: correct_dose — append-only correction.
-- A new dose_logs row supersedes the old one; the old row stays in history.
-- Stock is adjusted by the DIFFERENCE only.
-- ---------------------------------------------------------------------------
create or replace function public.correct_dose(
  p_dose_log_id uuid,
  p_status      text,
  p_reason      text,
  p_actor       uuid,
  p_quantity    numeric default null
)
returns public.dose_logs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old public.dose_logs;
  v_new public.dose_logs;
  v_delta numeric := 0;
  v_old_qty numeric := 0;
  v_new_qty numeric := 0;
begin
  if p_status not in ('taken', 'skipped') then
    raise exception 'INVALID_STATUS: %', p_status using errcode = '22023';
  end if;
  if coalesce(length(trim(p_reason)), 0) = 0 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;

  select * into v_old from public.dose_logs where id = p_dose_log_id for update;
  if not found then
    raise exception 'DOSE_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_old.patient_id <> p_actor
     and not exists (select 1 from public.caregiver_assignments ca
                      where ca.patient_id = v_old.patient_id
                        and ca.caregiver_id = p_actor
                        and ca.status = 'active'
                        and ca.can_confirm) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if not v_old.is_current then
    raise exception 'STALE_DOSE: dose was already corrected' using errcode = '40001';
  end if;

  v_new_qty := coalesce(p_quantity, v_old.quantity);
  if v_old.status = 'taken' then v_old_qty := v_old.quantity; end if;

  -- Supersede FIRST: the partial unique index allows only one is_current row per
  -- dose slot, so the replacement cannot be inserted while the old row is live.
  update public.dose_logs
     set is_current = false, status = 'superseded'
   where id = v_old.id;

  insert into public.dose_logs
    (schedule_id, medicine_id, patient_id, timing_id, scheduled_for, quantity,
     status, confirmed_by, confirmed_role, confirmed_at, note, supersedes_id)
  values
    (v_old.schedule_id, v_old.medicine_id, v_old.patient_id, v_old.timing_id,
     v_old.scheduled_for, v_new_qty, p_status::public.dose_status, p_actor,
     case when v_old.patient_id = p_actor then 'patient' else 'caregiver' end,
     now(), p_reason, v_old.id)
  returning * into v_new;

  if p_status = 'taken' then
    v_delta := -v_new_qty;
  else
    v_delta := 0;
  end if;
  v_delta := v_delta + v_old_qty;   -- undo previous consumption if it happened

  if v_delta <> 0 then
    insert into public.stock_ledger
      (medicine_id, dose_log_id, delta, reason, note, created_by)
    values
      (v_new.medicine_id, v_new.id, v_delta, 'dose_correction', p_reason, p_actor)
    on conflict (dose_log_id, reason) do nothing;
  end if;

  return v_new;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: ensure_dose — idempotent dose generation from a schedule + timing.
-- ---------------------------------------------------------------------------
create or replace function public.ensure_dose(
  p_schedule_id   uuid,
  p_timing_id     uuid,
  p_scheduled_for timestamptz,
  p_quantity      numeric,
  p_actor         uuid
)
returns public.dose_logs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.dose_logs;
  v_med uuid;
  v_patient uuid;
begin
  select m.id, m.patient_id into v_med, v_patient
    from public.medicine_timings t
    join public.medicines m on m.id = t.medicine_id
   where t.id = p_timing_id;

  if v_med is null then
    raise exception 'TIMING_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_patient <> p_actor
     and not exists (select 1 from public.caregiver_assignments ca
                      where ca.patient_id = v_patient
                        and ca.caregiver_id = p_actor
                        and ca.status = 'active') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  -- Already materialised and still live? Return it unchanged (idempotent).
  select * into v_row
    from public.dose_logs
   where schedule_id = p_schedule_id
     and timing_id = p_timing_id
     and scheduled_for = p_scheduled_for
     and is_current
   limit 1;
  if found then
    return v_row;
  end if;

  insert into public.dose_logs
    (schedule_id, medicine_id, patient_id, timing_id, scheduled_for, quantity)
  values
    (p_schedule_id, v_med, v_patient, p_timing_id, p_scheduled_for, p_quantity)
  on conflict (schedule_id, timing_id, scheduled_for) where supersedes_id is null do nothing
  returning * into v_row;

  if v_row.id is null then
    select * into v_row
      from public.dose_logs
     where schedule_id = p_schedule_id
       and timing_id = p_timing_id
       and scheduled_for = p_scheduled_for
       and is_current
     limit 1;
  end if;

  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- View: medicine stock summary (remaining = initial + ledger sum)
-- ---------------------------------------------------------------------------
create or replace view public.v_medicine_stock as
select m.id                                as medicine_id,
       m.patient_id,
       m.name,
       m.stock_unit,
       m.stock_initial,
       coalesce(sum(l.delta), 0)           as ledger_delta,
       m.stock_initial + coalesce(sum(l.delta), 0) as remaining,
       m.low_stock_threshold,
       (m.stock_initial + coalesce(sum(l.delta), 0) <= m.low_stock_threshold)
         as is_low_stock
  from public.medicines m
  left join public.stock_ledger l on l.medicine_id = m.id
 group by m.id;

grant select on public.v_medicine_stock to authenticated;

grant execute on function public.confirm_dose(uuid, text, uuid, text, numeric) to authenticated;
grant execute on function public.correct_dose(uuid, text, text, uuid, numeric) to authenticated;
grant execute on function public.ensure_dose(uuid, uuid, timestamptz, numeric, uuid) to authenticated;
grant execute on function public.is_caregiver_of(uuid) to authenticated;
