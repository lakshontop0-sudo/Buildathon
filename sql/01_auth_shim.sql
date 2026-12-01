-- ============================================================================
-- MEDTRACK  |  01_auth_shim.sql
-- LOCAL / CI ONLY - DO NOT RUN ON SUPABASE.
--
-- Supabase already provides the `auth` schema, auth.uid(), auth.role(),
-- auth.jwt() and the anon / authenticated / service_role roles. This file
-- recreates them, with the *same* function bodies Supabase uses, so the
-- schema, RLS policies and test suite can be executed on a plain local
-- PostgreSQL instance and still prove real behaviour.
--
-- Nothing in here changes how the policies behave: auth.uid() reads the JWT
-- claims from the connection exactly like Supabase does. The test harness
-- impersonates a user with:
--     set local request.jwt.claims = '{"sub":"<user-uuid>","role":"authenticated"}';
--     set local role authenticated;
-- ============================================================================

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end
$$;

create schema if not exists auth;

create or replace function auth.uid() returns uuid
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid
$$;

create or replace function auth.role() returns text
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  )
$$;

create or replace function auth.jwt() returns jsonb
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb,
    '{}'::jsonb
  )
$$;

create or replace function auth.email() returns text
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.email', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email'
  )
$$;

-- Mirror of Supabase's auth.users, only as far as MEDTRACK needs it:
-- the id that public.users points at. On Supabase this table is managed by GoTrue.
create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  encrypted_password text,
  raw_user_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz not null default now()
);

grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
grant select on auth.users to service_role;
