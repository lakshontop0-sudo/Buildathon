-- ============================================================================
-- MEDTRACK  |  Member 3 - Database & Security
-- 00_extensions.sql
-- Run order: 00 -> 01 -> 02 -> 03 -> 04 -> 05 -> 06 -> 07
-- (08_storage_policies.sql is Supabase-only; run it on Supabase after 07)
-- ============================================================================

-- Supabase keeps extensions in their own schema; create it on plain Postgres.
create schema if not exists extensions;

-- pgcrypto: gen_random_uuid() and digest() for backup checksums.
-- Already present on every Supabase project; safe to re-run.
create extension if not exists pgcrypto with schema extensions;

-- Trigram indexes make the "find medicine by name" screens fast.
create extension if not exists pg_trgm with schema extensions;
