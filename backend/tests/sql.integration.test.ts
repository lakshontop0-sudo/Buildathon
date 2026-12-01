import { readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * SQL integration test against a real PostgreSQL engine (PGlite = PostgreSQL
 * compiled to WASM, same parser/planner/executor).
 *
 * The TypeScript suite proves the application logic; this proves the parts only
 * the database can guarantee:
 *   - the migrations actually apply
 *   - Row Level Security isolates patients and unassigned caregivers
 *   - confirm_dose / correct_dose are atomic and idempotent (no double stock
 *     decrement, append-only corrections)
 *
 * Supabase-only objects (auth.users, auth.uid()) are stubbed here in the same
 * shape Supabase provides.
 */

const migration = (name: string) =>
  readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8");

const SUPABASE_STUB = `
create schema if not exists auth;

create table if not exists auth.users (
  id    uuid primary key,
  email text unique not null
);

-- Supabase sets this claim from the caller's JWT.
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end
$$;
`;

let db: PGlite;

const PATIENT = "11111111-1111-4111-8111-111111111111";
const OTHER_PATIENT = "22222222-2222-4222-8222-222222222222";
const CAREGIVER = "33333333-3333-4333-8333-333333333333";

/** Runs `fn` as the given user, the way a Supabase request does. */
async function asUser<T>(userId: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${userId ?? ""}', false)`);
  await db.exec("set role authenticated");
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const res = await db.query<T>(sql, params);
  return res.rows[0] as T;
}

describe("MEDTRACK SQL schema (real PostgreSQL)", () => {
  let medicineId = "";
  let timingId = "";
  let scheduleId = "";
  let doseId = "";

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(SUPABASE_STUB);
    await db.exec(migration("0001_core_schema.sql"));
    await db.exec(migration("0002_rls_and_rpc.sql"));

    // Supabase grants these by default to signed-in users; RLS still constrains them.
    await db.exec(`
      grant usage on schema public to authenticated;
      grant select, insert, update, delete on all tables in schema public to authenticated;
    `);

    await db.exec(`
      insert into auth.users (id, email) values
        ('${PATIENT}', 'patient@example.test'),
        ('${OTHER_PATIENT}', 'other@example.test'),
        ('${CAREGIVER}', 'carer@example.test');

      insert into public.profiles (id, full_name, role, timezone) values
        ('${PATIENT}',        'Demo Patient',  'patient',  'Asia/Kolkata'),
        ('${OTHER_PATIENT}',  'Other Patient', 'patient',  'UTC'),
        ('${CAREGIVER}',      'Demo Caregiver','caregiver','Asia/Kolkata');
    `);
  });

  afterAll(async () => {
    await db.close();
  });

  it("creates every table the backend depends on", async () => {
    const res = await db.query<{ table_name: string }>(
      `select table_name from information_schema.tables
        where table_schema = 'public' and table_type = 'BASE TABLE'
        order by table_name`,
    );
    const names = res.rows.map((r) => r.table_name);
    for (const t of [
      "profiles",
      "medicines",
      "medicine_timings",
      "schedules",
      "dose_logs",
      "stock_ledger",
      "caregiver_assignments",
      "escalation_rules",
      "caregiver_notifications",
      "health_records",
    ]) {
      expect(names).toContain(t);
    }
  });

  it("stores a medicine with two timings and opens a schedule", async () => {
    await asUser(PATIENT, async () => {
      const med = await one<{ id: string }>(
        `insert into public.medicines
           (patient_id, name, form, strength, instructions, start_date, stock_initial, stock_unit, low_stock_threshold)
         values ($1, 'Metformin', 'tablet', '500 mg', 'With food', current_date - 7, 10, 'tablet', 5)
         returning id`,
        [PATIENT],
      );
      medicineId = med.id;

      const t = await one<{ id: string }>(
        `insert into public.medicine_timings
           (medicine_id, slot_label, time_of_day, days_of_week, quantity)
         values ($1, 'Morning', '08:00', '{0,1,2,3,4,5,6}', 1)
         returning id`,
        [medicineId],
      );
      timingId = t.id;

      const s = await one<{ id: string }>(
        `insert into public.schedules (medicine_id, patient_id, version, status, created_by)
         values ($1, $2, 1, 'active', $2) returning id`,
        [medicineId, PATIENT],
      );
      scheduleId = s.id;
    });

    expect(medicineId).toBeTruthy();
    expect(scheduleId).toBeTruthy();
  });

  it("generates a dose idempotently (ensure_dose called twice)", async () => {
    await asUser(PATIENT, async () => {
      const forTime = new Date(Date.now()).toISOString();
      const first = await one<{ id: string; status: string }>(
        `select id, status from public.ensure_dose($1, $2, $3, 1, $4)`,
        [scheduleId, timingId, forTime, PATIENT],
      );
      doseId = first.id;
      expect(first.status).toBe("pending");

      const second = await one<{ id: string }>(
        `select id from public.ensure_dose($1, $2, $3, 1, $4)`,
        [scheduleId, timingId, forTime, PATIENT],
      );
      expect(second.id).toBe(doseId);
    });

    const count = await one<{ n: number }>(
      `select count(*)::int as n from public.dose_logs where medicine_id = $1`,
      [medicineId],
    );
    expect(count.n).toBe(1);
  });

  it("confirms a dose and moves stock exactly once, even when retried", async () => {
    await asUser(PATIENT, async () => {
      await db.query(`select public.confirm_dose($1, 'taken', $2, 'after breakfast', null)`, [
        doseId,
        PATIENT,
      ]);
      // Retry: a flaky connection or a double tap must not decrement twice.
      await db.query(`select public.confirm_dose($1, 'taken', $2, null, null)`, [doseId, PATIENT]);
    });

    const ledger = await db.query<{ delta: number; reason: string }>(
      `select delta, reason from public.stock_ledger where dose_log_id = $1`,
      [doseId],
    );
    expect(ledger.rows).toHaveLength(1);
    expect(Number(ledger.rows[0]!.delta)).toBe(-1);

    const stock = await one<{ remaining: number; is_low_stock: boolean }>(
      `select remaining, is_low_stock from public.v_medicine_stock where medicine_id = $1`,
      [medicineId],
    );
    expect(Number(stock.remaining)).toBe(9);
    expect(stock.is_low_stock).toBe(false);
  });

  it("corrects a dose append-only and reverses the stock difference", async () => {
    const corrected = await asUser(PATIENT, async () =>
      one<{ id: string; status: string; supersedes_id: string }>(
        `select id, status, supersedes_id from public.correct_dose($1, 'skipped', 'taken by mistake', $2, null)`,
        [doseId, PATIENT],
      ),
    );
    expect(corrected.status).toBe("skipped");
    expect(corrected.supersedes_id).toBe(doseId);

    const old = await one<{ status: string; is_current: boolean }>(
      `select status, is_current from public.dose_logs where id = $1`,
      [doseId],
    );
    expect(old.status).toBe("superseded");
    expect(old.is_current).toBe(false);

    const correction = await one<{ delta: number }>(
      `select delta from public.stock_ledger where dose_log_id = $1 and reason = 'dose_correction'`,
      [corrected.id],
    );
    expect(Number(correction.delta)).toBe(1);

    const stock = await one<{ remaining: number }>(
      `select remaining from public.v_medicine_stock where medicine_id = $1`,
      [medicineId],
    );
    expect(Number(stock.remaining)).toBe(10);

    // Exactly one live row for the slot after the correction.
    const current = await one<{ n: number }>(
      `select count(*)::int as n from public.dose_logs
        where medicine_id = $1 and timing_id = $2 and is_current`,
      [medicineId, timingId],
    );
    expect(current.n).toBe(1);
  });

  it("rejects a correction of an already corrected dose", async () => {
    await expect(
      asUser(PATIENT, async () =>
        db.query(`select public.correct_dose($1, 'taken', 'again', $2, null)`, [doseId, PATIENT]),
      ),
    ).rejects.toThrow(/STALE_DOSE/);
  });

  it("hides a patient's doses from another patient (RLS)", async () => {
    const rows = await asUser(OTHER_PATIENT, async () =>
      db.query<{ n: number }>(`select count(*)::int as n from public.dose_logs`),
    );
    expect(rows.rows[0]!.n).toBe(0);

    const meds = await asUser(OTHER_PATIENT, async () =>
      db.query<{ n: number }>(`select count(*)::int as n from public.medicines`),
    );
    expect(meds.rows[0]!.n).toBe(0);
  });

  it("blocks an unassigned caregiver, then allows the assigned one", async () => {
    const before = await asUser(CAREGIVER, async () =>
      db.query<{ n: number }>(`select count(*)::int as n from public.dose_logs`),
    );
    expect(before.rows[0]!.n).toBe(0);

    // The patient grants access.
    await asUser(PATIENT, async () =>
      db.exec(
        `insert into public.caregiver_assignments (patient_id, caregiver_id, relationship, can_confirm)
         values ('${PATIENT}', '${CAREGIVER}', 'son', true)`,
      ),
    );

    const after = await asUser(CAREGIVER, async () =>
      db.query<{ total: number; current: number }>(
        `select count(*)::int as total, count(*) filter (where is_current)::int as current
           from public.dose_logs`,
      ),
    );
    // Both versions of the corrected dose are readable, exactly one is live.
    expect(after.rows[0]!.total).toBe(2);
    expect(after.rows[0]!.current).toBe(1);

    const profile = await asUser(CAREGIVER, async () =>
      db.query<{ full_name: string }>(`select full_name from public.profiles where id = $1`, [PATIENT]),
    );
    expect(profile.rows[0]?.full_name).toBe("Demo Patient");
  });

  it("lets the assigned caregiver record a confirmation under their own id", async () => {
    const fresh = await asUser(PATIENT, async () => {
      const row = await one<{ id: string }>(
        `select id from public.ensure_dose($1, $2, now() + interval '1 hour', 1, $3)`,
        [scheduleId, timingId, PATIENT],
      );
      return row.id;
    });

    const confirmed = await asUser(CAREGIVER, async () =>
      one<{ confirmed_by: string; confirmed_role: string; status: string }>(
        `select confirmed_by, confirmed_role, status from public.confirm_dose($1, 'taken', $2, 'in front of me', null)`,
        [fresh, CAREGIVER],
      ),
    );
    expect(confirmed.status).toBe("taken");
    expect(confirmed.confirmed_by).toBe(CAREGIVER);
    expect(confirmed.confirmed_role).toBe("caregiver");
  });

  it("still refuses a caregiver whose access was revoked", async () => {
    await asUser(PATIENT, async () =>
      db.exec(
        `update public.caregiver_assignments set status = 'revoked'
          where patient_id = '${PATIENT}' and caregiver_id = '${CAREGIVER}'`,
      ),
    );

    const rows = await asUser(CAREGIVER, async () =>
      db.query<{ n: number }>(`select count(*)::int as n from public.dose_logs`),
    );
    expect(rows.rows[0]!.n).toBe(0);
  });
});
