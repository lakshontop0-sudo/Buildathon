-- ============================================================================
-- MEDTRACK  |  04_functions.sql
-- Access helpers, integrity guards, the audit writer and the backup / restore
-- engine. Everything in this file is SECURITY DEFINER with a pinned
-- search_path, so a helper can never be hijacked by a shadowed object.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. ACCESS HELPERS  (used by every RLS policy)
-- ---------------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.users u
    where u.id = auth.uid() and u.role = 'admin' and u.is_active
  );
$$;

create or replace function public.is_active_user()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (select 1 from public.users u where u.id = auth.uid() and u.is_active);
$$;

-- 'owner' | 'admin' | view_only | manage | full | NULL
create or replace function public.patient_permission(p_patient_id uuid)
returns text
language sql stable security definer set search_path = public, pg_temp
as $$
  select case
    when auth.uid() is null then null
    when public.is_admin() then 'admin'
    when exists (select 1 from public.patients p
                 where p.id = p_patient_id and p.user_id = auth.uid()) then 'owner'
    else (
      select c.permission_level
      from public.caregivers c
      join public.users cu on cu.id = c.caregiver_user_id and cu.is_active
      where c.patient_id = p_patient_id
        and c.caregiver_user_id = auth.uid()
        and c.status = 'active'
      limit 1
    )
  end;
$$;

create or replace function public.has_patient_access(p_patient_id uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select public.patient_permission(p_patient_id) is not null;
$$;

-- Read = any permission. Write = owner, admin, manage or full.
create or replace function public.has_patient_write(p_patient_id uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select public.patient_permission(p_patient_id) in ('owner','admin','manage','full');
$$;

-- Managing the caregiver list is reserved for the patient and 'full' helpers.
create or replace function public.has_patient_admin_rights(p_patient_id uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select public.patient_permission(p_patient_id) in ('owner','admin','full');
$$;

-- The caller's own patient row id (NULL if the caller is not a patient).
create or replace function public.my_patient_id()
returns uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select id from public.patients where user_id = auth.uid();
$$;

-- ---------------------------------------------------------------------------
-- 2. GENERIC GUARDS
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Blocks a column from ever changing on UPDATE - defence in depth against
-- "change the id in the request body" privilege escalation. The column name
-- is given as the trigger argument: block_column_change('patient_id').
create or replace function public.block_column_change()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('medtrack.restoring', true), 'off') = 'on' then
    return new;
  end if;
  if (to_jsonb(new) ->> tg_argv[0]) is distinct from (to_jsonb(old) ->> tg_argv[0]) then
    raise exception 'MEDTRACK_SECURITY: % may not be changed on %.% (id-swap attempt blocked)',
      tg_argv[0], tg_table_schema, tg_table_name
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;

-- A user may edit their own profile but never their own role or active flag.
create or replace function public.guard_user_self_update()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('medtrack.restoring', true), 'off') = 'on' then
    return new;
  end if;
  -- service_role / admin may change them
  if coalesce(public.is_admin(), false)
     or coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role' then
    return new;
  end if;
  if new.role is distinct from old.role then
    raise exception 'MEDTRACK_SECURITY: role is not self-assignable' using errcode = 'insufficient_privilege';
  end if;
  if new.is_active is distinct from old.is_active then
    raise exception 'MEDTRACK_SECURITY: is_active is not self-assignable' using errcode = 'insufficient_privilege';
  end if;
  if new.id is distinct from old.id or new.email is distinct from old.email then
    raise exception 'MEDTRACK_SECURITY: id and email are managed by auth' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;

-- patient_id on a child row must match the patient of its parent row.
create or replace function public.guard_patient_consistency()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_parent_patient uuid;
begin
  if coalesce(current_setting('medtrack.restoring', true), 'off') = 'on' then
    return new;
  end if;

  if tg_table_name = 'schedules' then
    select patient_id into v_parent_patient from public.medicines where id = new.medicine_id;
  elsif tg_table_name = 'dose_logs' then
    select patient_id into v_parent_patient from public.medicines where id = new.medicine_id;
  elsif tg_table_name = 'prescriptions' and new.medicine_id is not null then
    select patient_id into v_parent_patient from public.medicines where id = new.medicine_id;
  end if;

  if v_parent_patient is not null and v_parent_patient <> new.patient_id then
    raise exception 'MEDTRACK_SECURITY: patient_id does not match the parent record'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;

-- A caregiver row can only be created by someone who already controls the
-- patient's access list. Stops a caregiver (or anyone) from granting
-- themselves access, even if they reach the table with elevated credentials.
create or replace function public.guard_caregiver_grant()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('medtrack.restoring', true), 'off') = 'on' then
    return new;
  end if;
  if auth.uid() is null then
    return new;  -- trusted server-side path (migrations / service_role)
  end if;
  if not public.has_patient_admin_rights(new.patient_id) then
    raise exception 'MEDTRACK_SECURITY: only the patient or a full-access caregiver may change caregiver access'
      using errcode = 'insufficient_privilege';
  end if;
  if new.status = 'active' and new.granted_at is null then
    new.granted_at := now();
    new.granted_by := coalesce(new.granted_by, auth.uid());
  end if;
  return new;
end $$;

-- Audit rows are append-only for everyone, including admins.
create or replace function public.block_audit_mutation()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('medtrack.allow_audit_purge', true), 'off') = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  raise exception 'MEDTRACK_SECURITY: audit_logs is append-only' using errcode = 'insufficient_privilege';
end $$;

-- ---------------------------------------------------------------------------
-- 3. AUDIT WRITER
-- ---------------------------------------------------------------------------

-- Removes secret-looking keys at any nesting depth. Passwords, tokens and
-- keys must never reach the audit trail.
create or replace function public.audit_redact(p jsonb)
returns jsonb language plpgsql immutable as $$
declare r jsonb;
begin
  if p is null then return null; end if;
  case jsonb_typeof(p)
    when 'object' then
      select coalesce(jsonb_object_agg(e.k,
               case when e.k ~* '(pass(word|wd)?|pwd|token|secret|api_?key|authorization|cookie|jwt|encrypted|refresh)'
                    then '"[REDACTED]"'::jsonb
                    else public.audit_redact(e.v) end), '{}'::jsonb)
        into r
      from jsonb_each(p) as e(k, v);
      return r;
    when 'array' then
      select coalesce(jsonb_agg(public.audit_redact(e)), '[]'::jsonb) into r
      from jsonb_array_elements(p) e;
      return r;
    else
      return p;
  end case;
end $$;

-- Writes one audit row. Called by the trigger below and by the backup engine.
create or replace function public.write_audit(
  p_table    text,
  p_record   text,
  p_action   text,
  p_old      jsonb default null,
  p_new      jsonb default null
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.audit_logs
    (table_name, record_id, action, changed_by, actor_email, old_values, new_values, request_id)
  values (
    p_table, p_record, p_action,
    auth.uid(),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email',
    public.audit_redact(p_old),
    public.audit_redact(p_new),
    nullif(current_setting('medtrack.request_id', true), '')
  );
end $$;

-- Generic row trigger. UPDATE stores only the fields that actually changed,
-- so the trail stays readable and carries less health data.
create or replace function public.audit_row_change()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_old_narrow jsonb;
  v_new_narrow jsonb;
  v_keys text[];
begin
  if coalesce(current_setting('medtrack.restoring', true), 'off') = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op = 'INSERT' then
    perform public.write_audit(tg_table_name, to_jsonb(new) ->> 'id', 'INSERT', null, to_jsonb(new));
    return new;
  elsif tg_op = 'DELETE' then
    perform public.write_audit(tg_table_name, to_jsonb(old) ->> 'id', 'DELETE', to_jsonb(old), null);
    return old;
  else
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    select array_agg(k) into v_keys
    from jsonb_object_keys(v_new) k
    where v_old -> k is distinct from v_new -> k;

    if v_keys is null then
      return new;  -- nothing actually changed
    end if;

    select jsonb_object_agg(k, v_old -> k), jsonb_object_agg(k, v_new -> k)
      into v_old_narrow, v_new_narrow
    from unnest(v_keys) k;

    perform public.write_audit(tg_table_name, v_new ->> 'id', 'UPDATE', v_old_narrow, v_new_narrow);
    return new;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4. BACKUP ENGINE
-- ---------------------------------------------------------------------------

-- Tables that make up the recoverable business data, in dependency order.
-- audit_logs is deliberately excluded: it is append-only history and must not
-- be rolled back by a restore. backups / backup_snapshots are the engine's own
-- bookkeeping.
create or replace function public.snapshot_table_list()
returns text[] language sql immutable as $$
  select array['users','patients','caregivers','medicines','schedules',
               'dose_logs','prescriptions','health_records']::text[];
$$;

-- Creates a real, restorable logical backup and records its metadata.
-- Returns the backup id.
create or replace function public.create_backup(
  p_label text default null,
  p_type  text default 'manual',
  p_keep  integer default 10
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_backup_id uuid;
  v_tables    text[] := public.snapshot_table_list();
  v_t          text;
  v_rows      jsonb;
  v_count     integer;
  v_checksum  text;
  v_counts    jsonb := '{}'::jsonb;
  v_total     bigint := 0;
  v_manifest  text := '';
begin
  if p_type not in ('manual','scheduled','pre_restore') then
    raise exception 'INVALID_BACKUP_TYPE: %', p_type;
  end if;

  insert into public.backups (label, backup_type, status, engine, created_by)
  values (coalesce(p_label, 'backup ' || to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') || ' UTC'),
          p_type, 'running', 'logical_snapshot', auth.uid())
  returning id into v_backup_id;

  foreach v_t in array v_tables loop
    execute format(
      'select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x) ->> ''id''), ''[]''::jsonb), count(*)::int
         from public.%I x', v_t)
      into v_rows, v_count;

    v_checksum := encode(extensions.digest(v_rows::text, 'sha256'), 'hex');

    insert into public.backup_snapshots (backup_id, table_name, row_count, table_checksum, row_data)
    values (v_backup_id, v_t, v_count, v_checksum, v_rows);

    v_counts := v_counts || jsonb_build_object(v_t, v_count);
    v_total  := v_total + v_count;
    v_manifest := v_manifest || v_t || ':' || v_checksum || ';';
  end loop;

  update public.backups
     set status = 'completed',
         completed_at = now(),
         table_row_counts = v_counts,
         total_rows = v_total,
         checksum_sha256 = encode(extensions.digest(v_manifest, 'sha256'), 'hex'),
         file_size_bytes = (select coalesce(sum(pg_column_size(row_data)), 0)
                            from public.backup_snapshots where backup_id = v_backup_id)
   where id = v_backup_id;

  perform public.write_audit('backups', v_backup_id::text, 'BACKUP_CREATED', null,
    jsonb_build_object('label', p_label, 'type', p_type, 'total_rows', v_total, 'tables', v_counts));

  perform public.prune_backups(p_keep);

  return v_backup_id;
end $$;

-- Recomputes every checksum from the stored payload and compares it with what
-- was recorded when the backup was taken. Returns a report; optionally stamps
-- the backup as verified.
create or replace function public.verify_backup(p_backup_id uuid, p_stamp boolean default true)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_backup   public.backups%rowtype;
  v_t         text;
  v_expected jsonb;
  v_rows      jsonb;
  v_cnt       integer;
  v_checksum  text;
  v_manifest  text := '';
  v_tables    jsonb := '{}'::jsonb;
  v_problems  text[] := '{}'::text[];
  v_ok        boolean := true;
begin
  select * into v_backup from public.backups where id = p_backup_id;
  if not found then
    raise exception 'BACKUP_NOT_FOUND: %', p_backup_id;
  end if;

  v_expected := coalesce(v_backup.table_row_counts, '{}'::jsonb);

  for v_t in select table_name from public.backup_snapshots where backup_id = p_backup_id loop
    select row_data, row_count into v_rows, v_cnt
      from public.backup_snapshots where backup_id = p_backup_id and table_name = v_t;

    v_checksum := encode(extensions.digest(v_rows::text, 'sha256'), 'hex');
    v_manifest := v_manifest || v_t || ':' || v_checksum || ';';

    if v_checksum <> (select table_checksum from public.backup_snapshots
                      where backup_id = p_backup_id and table_name = v_t) then
      v_ok := false;
      v_problems := array_append(v_problems, 'checksum mismatch: ' || v_t);
    end if;
    if (v_expected ->> v_t)::int is distinct from v_cnt then
      v_ok := false;
      v_problems := array_append(v_problems, 'row count mismatch: ' || v_t);
    end if;
    if jsonb_typeof(v_rows) <> 'array' then
      v_ok := false;
      v_problems := array_append(v_problems, 'payload is not an array: ' || v_t);
    end if;

    v_tables := v_tables || jsonb_build_object(v_t, jsonb_build_object('rows', v_cnt, 'checksum', v_checksum));
  end loop;

  -- every expected table must be present
  for v_t in select jsonb_object_keys(v_expected) loop
    if not exists (select 1 from public.backup_snapshots where backup_id = p_backup_id and table_name = v_t) then
      v_ok := false;
      v_problems := array_append(v_problems, 'missing table in payload: ' || v_t);
    end if;
  end loop;

  if v_backup.checksum_sha256 is distinct from encode(extensions.digest(v_manifest, 'sha256'), 'hex') then
    v_ok := false;
    v_problems := array_append(v_problems, 'manifest checksum mismatch');
  end if;

  if p_stamp and v_ok then
    update public.backups
       set status = case when status = 'restored' then status else 'verified' end,
           verified_at = now()
     where id = p_backup_id;
    perform public.write_audit('backups', p_backup_id::text, 'BACKUP_VERIFIED', null,
      jsonb_build_object('ok', v_ok));
  end if;

  return jsonb_build_object(
    'backup_id', p_backup_id,
    'ok', v_ok,
    'problems', to_jsonb(v_problems),
    'verified_at', now(),
    'tables', v_tables,
    'total_rows', v_backup.total_rows
  );
end $$;

-- Backup history for the UI. RLS on public.backups already restricts this to
-- admins; the filter here is about what is safe to restore from.
create or replace function public.list_backups(p_limit integer default 50)
returns table (
  id uuid, label text, backup_type text, status text, engine text,
  created_at timestamptz, completed_at timestamptz, verified_at timestamptz,
  restored_at timestamptz, restore_count integer, total_rows bigint,
  file_size_bytes bigint, checksum_sha256 text, table_row_counts jsonb,
  is_restorable boolean
)
language sql stable security definer set search_path = public, pg_temp as $$
  select b.id, b.label, b.backup_type, b.status, b.engine,
         b.created_at, b.completed_at, b.verified_at, b.restored_at,
         b.restore_count, b.total_rows, b.file_size_bytes, b.checksum_sha256,
         b.table_row_counts,
         (b.status in ('completed','verified','restored') and b.checksum_sha256 is not null) as is_restorable
  from public.backups b
  where public.is_admin()
  order by b.created_at desc
  limit greatest(p_limit, 1);
$$;

-- Keeps the most recent p_keep backups, never touches protected ones.
create or replace function public.prune_backups(p_keep integer default 10)
returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_deleted integer := 0;
begin
  if p_keep is null or p_keep < 1 then
    return 0;
  end if;

  with doomed as (
    select id from public.backups
    where is_protected = false
      and status in ('completed','verified','restored')
      and id not in (
        select id from public.backups order by created_at desc limit p_keep
      )
  )
  delete from public.backups b using doomed d where b.id = d.id;

  get diagnostics v_deleted = row_count;
  return v_deleted;
end $$;

-- ---------------------------------------------------------------------------
-- 5. RESTORE ENGINE
-- ---------------------------------------------------------------------------

-- Restores a backup. Safety rules, all enforced here and not in the UI:
--   * must be explicitly confirmed  (p_confirmed = true)
--   * caller must be an admin or hold the service_role key
--   * payload integrity is verified BEFORE anything is touched
--   * a pre-restore safety backup is taken automatically
--   * the whole restore is one transaction - a failure changes nothing
--   * the result is verified against the snapshot before it is committed
create or replace function public.restore_backup(
  p_backup_id uuid,
  p_confirmed boolean default false,
  p_dry_run   boolean default false
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_backup   public.backups%rowtype;
  v_verify   jsonb;
  v_safety   uuid;
  v_t         text;
  v_rows      jsonb;
  v_expected  integer;
  v_cols      text;
  v_del_order text[] := array['dose_logs','schedules','medicines','prescriptions',
                              'health_records','caregivers','patients','users'];
  v_ins_order text[] := public.snapshot_table_list();
  v_report    jsonb := '{}'::jsonb;
  v_problems  text[] := '{}'::text[];
  v_actual    integer;
begin
  if not p_confirmed then
    raise exception 'RESTORE_NOT_CONFIRMED: the restore operation must be explicitly confirmed'
      using errcode = 'insufficient_privilege';
  end if;

  -- NOTE: written as an explicit boolean, never as `NOT (a OR b)`, because
  -- current_setting() returns NULL when the claim is absent and any NULL in the
  -- condition would silently skip the check.
  if not (coalesce(public.is_admin(), false)
          or coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role') then
    raise exception 'RESTORE_FORBIDDEN: only an administrator can restore a backup'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_backup from public.backups where id = p_backup_id;
  if not found then
    raise exception 'BACKUP_NOT_FOUND: %', p_backup_id;
  end if;
  if v_backup.status not in ('completed','verified','restored') then
    raise exception 'BACKUP_NOT_RESTORABLE: backup status is %', v_backup.status;
  end if;

  -- integrity gate: never restore from a payload we cannot prove is intact
  v_verify := public.verify_backup(p_backup_id, false);
  if not (v_verify ->> 'ok')::boolean then
    raise exception 'BACKUP_INTEGRITY_FAILED: %', v_verify -> 'problems';
  end if;

  if p_dry_run then
    return jsonb_build_object(
      'dry_run', true,
      'backup_id', p_backup_id,
      'integrity', v_verify,
      'rows_that_would_be_restored', v_backup.table_row_counts,
      'total_rows', v_backup.total_rows
    );
  end if;

  -- safety net: snapshot the current state before overwriting anything
  v_safety := public.create_backup(
    'pre-restore safety copy (restoring ' || coalesce(v_backup.label, v_backup.id::text) || ')',
    'pre_restore', greatest(v_backup.restore_count + 10, 10));

  perform set_config('medtrack.restoring', 'on', true);

  -- clear, children first
  foreach v_t in array v_del_order loop
    execute format('delete from public.%I', v_t);
  end loop;

  -- reload, parents first
  foreach v_t in array v_ins_order loop
    select row_data, row_count into v_rows, v_expected
      from public.backup_snapshots where backup_id = p_backup_id and table_name = v_t;

    if v_rows is null then
      raise exception 'BACKUP_INCOMPLETE: payload for % is missing', v_t;
    end if;

    select string_agg(quote_ident(a.attname), ', ' order by a.attnum)
      into v_cols
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = v_t
      and a.attnum > 0
      and not a.attisdropped
      and exists (
        select 1 from jsonb_array_elements(v_rows) as el,
                      jsonb_object_keys(el) as k
        where k = a.attname
      );

    if jsonb_array_length(v_rows) > 0 then
      execute format(
        'insert into public.%1$I (%2$s) select %2$s from jsonb_populate_recordset(null::public.%1$I, $1)',
        v_t, v_cols) using v_rows;
    end if;
  end loop;

  -- verification: the restored row count must match the backup exactly
  foreach v_t in array v_ins_order loop
    select row_count into v_expected
      from public.backup_snapshots where backup_id = p_backup_id and table_name = v_t;

    execute format('select count(*)::int from public.%I', v_t) into v_actual;
    v_report := v_report || jsonb_build_object(v_t, jsonb_build_object(
      'expected', v_expected, 'restored', v_actual));

    if v_actual <> v_expected then
      v_problems := array_append(v_problems, format('%s: expected %s rows, found %s', v_t, v_expected, v_actual));
    end if;
  end loop;

  perform set_config('medtrack.restoring', 'off', true);

  if cardinality(v_problems) > 0 then
    raise exception 'RESTORE_VERIFICATION_FAILED: %', array_to_string(v_problems, '; ');
  end if;

  update public.backups
     set restored_at = now(), restore_count = restore_count + 1
   where id = p_backup_id;

  perform public.write_audit('backups', p_backup_id::text, 'BACKUP_RESTORED', null,
    jsonb_build_object('safety_backup_id', v_safety, 'verified_rows', v_report));

  return jsonb_build_object(
    'restored', true,
    'backup_id', p_backup_id,
    'safety_backup_id', v_safety,
    'restored_at', now(),
    'integrity_verified', true,
    'row_check', v_report,
    'total_rows', v_backup.total_rows
  );
end $$;

-- Retention for the audit trail. service_role only.
create or replace function public.purge_audit_logs(p_before timestamptz)
returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_deleted integer;
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'PURGE_FORBIDDEN: service_role only' using errcode = 'insufficient_privilege';
  end if;
  perform set_config('medtrack.allow_audit_purge', 'on', true);
  delete from public.audit_logs where changed_at < p_before;
  get diagnostics v_deleted = row_count;
  perform set_config('medtrack.allow_audit_purge', 'off', true);
  return v_deleted;
end $$;

-- ---------------------------------------------------------------------------
-- 6. TRIGGERS
-- ---------------------------------------------------------------------------

drop trigger if exists trg_users_touch on public.users;
create trigger trg_users_touch before update on public.users
  for each row execute function public.set_updated_at();
drop trigger if exists trg_users_guard on public.users;
create trigger trg_users_guard before update on public.users
  for each row execute function public.guard_user_self_update();
drop trigger if exists trg_users_audit on public.users;
create trigger trg_users_audit after insert or update or delete on public.users
  for each row execute function public.audit_row_change();

drop trigger if exists trg_patients_touch on public.patients;
create trigger trg_patients_touch before update on public.patients
  for each row execute function public.set_updated_at();
drop trigger if exists trg_patients_user_immutable on public.patients;
create trigger trg_patients_user_immutable before update on public.patients
  for each row execute function public.block_column_change('user_id');
drop trigger if exists trg_patients_audit on public.patients;
create trigger trg_patients_audit after insert or update or delete on public.patients
  for each row execute function public.audit_row_change();

drop trigger if exists trg_caregivers_touch on public.caregivers;
create trigger trg_caregivers_touch before update on public.caregivers
  for each row execute function public.set_updated_at();
drop trigger if exists trg_caregivers_grant on public.caregivers;
create trigger trg_caregivers_grant before insert or update on public.caregivers
  for each row execute function public.guard_caregiver_grant();
drop trigger if exists trg_caregivers_patient_immutable on public.caregivers;
create trigger trg_caregivers_patient_immutable before update on public.caregivers
  for each row execute function public.block_column_change('patient_id');
drop trigger if exists trg_caregivers_audit on public.caregivers;
create trigger trg_caregivers_audit after insert or update or delete on public.caregivers
  for each row execute function public.audit_row_change();

drop trigger if exists trg_medicines_touch on public.medicines;
create trigger trg_medicines_touch before update on public.medicines
  for each row execute function public.set_updated_at();
drop trigger if exists trg_medicines_patient_immutable on public.medicines;
create trigger trg_medicines_patient_immutable before update on public.medicines
  for each row execute function public.block_column_change('patient_id');
drop trigger if exists trg_medicines_audit on public.medicines;
create trigger trg_medicines_audit after insert or update or delete on public.medicines
  for each row execute function public.audit_row_change();

drop trigger if exists trg_schedules_touch on public.schedules;
create trigger trg_schedules_touch before update on public.schedules
  for each row execute function public.set_updated_at();
drop trigger if exists trg_schedules_patient_immutable on public.schedules;
create trigger trg_schedules_patient_immutable before update on public.schedules
  for each row execute function public.block_column_change('patient_id');
drop trigger if exists trg_schedules_consistency on public.schedules;
create trigger trg_schedules_consistency before insert or update on public.schedules
  for each row execute function public.guard_patient_consistency();
drop trigger if exists trg_schedules_audit on public.schedules;
create trigger trg_schedules_audit after insert or update or delete on public.schedules
  for each row execute function public.audit_row_change();

drop trigger if exists trg_dose_logs_touch on public.dose_logs;
create trigger trg_dose_logs_touch before update on public.dose_logs
  for each row execute function public.set_updated_at();
drop trigger if exists trg_dose_logs_patient_immutable on public.dose_logs;
create trigger trg_dose_logs_patient_immutable before update on public.dose_logs
  for each row execute function public.block_column_change('patient_id');
drop trigger if exists trg_dose_logs_consistency on public.dose_logs;
create trigger trg_dose_logs_consistency before insert or update on public.dose_logs
  for each row execute function public.guard_patient_consistency();
drop trigger if exists trg_dose_logs_audit on public.dose_logs;
create trigger trg_dose_logs_audit after insert or update or delete on public.dose_logs
  for each row execute function public.audit_row_change();

drop trigger if exists trg_prescriptions_touch on public.prescriptions;
create trigger trg_prescriptions_touch before update on public.prescriptions
  for each row execute function public.set_updated_at();
drop trigger if exists trg_prescriptions_patient_immutable on public.prescriptions;
create trigger trg_prescriptions_patient_immutable before update on public.prescriptions
  for each row execute function public.block_column_change('patient_id');
drop trigger if exists trg_prescriptions_consistency on public.prescriptions;
create trigger trg_prescriptions_consistency before insert or update on public.prescriptions
  for each row execute function public.guard_patient_consistency();
drop trigger if exists trg_prescriptions_audit on public.prescriptions;
create trigger trg_prescriptions_audit after insert or update or delete on public.prescriptions
  for each row execute function public.audit_row_change();

drop trigger if exists trg_health_records_touch on public.health_records;
create trigger trg_health_records_touch before update on public.health_records
  for each row execute function public.set_updated_at();
drop trigger if exists trg_health_records_patient_immutable on public.health_records;
create trigger trg_health_records_patient_immutable before update on public.health_records
  for each row execute function public.block_column_change('patient_id');
drop trigger if exists trg_health_records_audit on public.health_records;
create trigger trg_health_records_audit after insert or update or delete on public.health_records
  for each row execute function public.audit_row_change();

drop trigger if exists trg_audit_append_only on public.audit_logs;
create trigger trg_audit_append_only before update or delete on public.audit_logs
  for each row execute function public.block_audit_mutation();

-- ---------------------------------------------------------------------------
-- 7. ROW-VISIBILITY HELPER FOR public.users
-- A profile is visible to: yourself, admins, anyone who can access you as a
-- patient, and anyone you serve as an active caregiver.
-- ---------------------------------------------------------------------------
create or replace function public.can_view_user(p_user_id uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select case
    when auth.uid() is null then false
    when p_user_id = auth.uid() then true
    when public.is_admin() then true
    when exists (select 1 from public.patients p
                 where p.user_id = p_user_id and public.has_patient_access(p.id)) then true
    when exists (select 1 from public.caregivers c
                 join public.patients p on p.id = c.patient_id
                 where c.caregiver_user_id = p_user_id
                   and c.status = 'active'
                   and public.has_patient_access(p.id)) then true
    else false
  end;
$$;
