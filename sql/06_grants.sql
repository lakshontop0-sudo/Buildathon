-- ============================================================================
-- MEDTRACK  |  06_grants.sql
-- Table privileges. RLS decides WHICH ROWS; grants decide WHICH OPERATIONS.
-- Both are needed: a user who cannot be granted the operation fails before RLS
-- is even consulted. This is the second lock on the audit trail and on the
-- backup engine - they are reachable only through their RPCs.
-- ============================================================================

grant usage on schema public to anon, authenticated, service_role;
grant usage on schema extensions to anon, authenticated, service_role;

-- Business tables: full DML for logged-in users, RLS filters rows.
grant select, insert, update, delete on
  public.users, public.patients, public.caregivers, public.medicines,
  public.schedules, public.dose_logs, public.prescriptions, public.health_records
  to authenticated;

-- Read-only surfaces.
grant select on public.audit_logs, public.backups, public.backup_snapshots to authenticated;

-- Explicitly withhold writes that must go through SECURITY DEFINER functions.
revoke insert, update, delete on public.audit_logs       from anon, authenticated;
revoke insert, update, delete on public.backups          from anon, authenticated;
revoke insert, update, delete on public.backup_snapshots from anon, authenticated;

-- anon (not signed in) reaches no table at all.
revoke all on public.users, public.patients, public.caregivers, public.medicines,
              public.schedules, public.dose_logs, public.prescriptions,
              public.health_records, public.audit_logs, public.backups,
              public.backup_snapshots
  from anon;

-- Functions.
grant execute on all functions in schema public to authenticated, service_role;
revoke execute on all functions in schema public from anon;

-- service_role is the server-side key (never shipped to a browser): it bypasses
-- RLS and is used by the backup worker and migrations.
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;

grant usage, select on all sequences in schema public to authenticated;

-- Future tables created by this schema owner inherit the same shape.
alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public
  grant usage, select on sequences to authenticated;

comment on schema public is
  'MEDTRACK. RLS on every table. The anon key sees nothing; the authenticated key sees only its own rows; service_role is server-side only.';
