# MEDTRACK — Backend (Member 2)

Application logic and API for the Smart Medication & Family Healthcare Management
Platform. Node 22 + TypeScript + Fastify, backed by Supabase (PostgreSQL).

Member 3 owns the database schema and security policies; Member 1 owns the
frontend. This service sits between them:
**frontend → this API → Supabase (PostgreSQL + Auth + RLS)**.

## What is implemented

| Area | Where |
|---|---|
| Authentication integration (register, login, refresh, logout, session) | `src/services/auth.ts`, `/api/auth/*` |
| Medicine management (add / edit / delete / list / detail, dosage, dates, multiple timings) | `src/services/medicines.ts`, `/api/medicines/*` |
| Medication schedule (generation, daily & weekly, today's schedule, versioned edits) | `src/services/medicines.ts` (`materializeDoses`, `ScheduleService`) |
| Dose tracking (taken / skipped / missed, who confirmed, history, corrections) | `src/services/doses.ts` |
| Medicine stock (remaining, low stock, days of supply, refill reminders, no double decrement) | `src/services/stock.ts` |
| Reminders + caregiver escalation (upcoming, overdue, sweep) | `src/services/reminders.ts` |
| Caregiver access + confirmations + activity | `src/services/caregivers.ts` |
| Health tracking (BP, glucose, heart rate, temperature, weight, symptoms, observations) | `src/services/health.ts` |
| Reports & analytics (counts, weekly adherence, stock summary) | `src/services/reports.ts` |
| Database schema, RLS and atomic RPCs (proposal for Member 3) | `supabase/migrations/` |
| API documentation | `docs/API.md` |
| Testing evidence | `tests/`, `docs/test-evidence.txt` |
| Database tests (migrations, RLS, RPCs against a real PostgreSQL) | `tests/sql.integration.test.ts` |

## Architecture

```
src/
  api/server.ts        HTTP routes, auth guard, error contract
  services/            business rules (the part that must be correct)
  db/port.ts           storage interface
  db/supabaseDb.ts     PostgreSQL/Supabase adapter (production)
  db/memoryDb.ts       in-memory adapter (tests, local dev)
  validation.ts        zod schemas for every request body/query
  time.ts              timezone-safe dose scheduling
  types.ts, errors.ts, config.ts
supabase/migrations/   0001 schema, 0002 RLS + RPCs, 0003 seed (fake data)
```

Two design decisions worth knowing:

1. **Storage port + two adapters.** All business logic talks to `Db` (a narrow
   interface). Production uses `SupabaseDb`; the test suite uses `MemoryDb`, which
   mirrors the SQL constraints (one dose per slot, one stock movement per dose).
   That means the rules are tested without a live database, and the same rules run
   in production.
2. **Append-only history.** Dose corrections never overwrite a row: a new
   `dose_logs` row supersedes the old one (`supersedes_id`), and stock moves by the
   difference only. Stock itself is derived from `stock_ledger`, never stored twice,
   so a retried request cannot subtract units twice.

## Run it

```bash
npm install
cp .env.example .env      # fill in Supabase keys
npm run dev               # DATA_MODE=supabase when keys are set
npm test                  # 55 tests: 45 logic/API + 10 against a real PostgreSQL
npm run typecheck
npm run build && npm start
```

Without Supabase credentials the server starts with `DATA_MODE=memory` and
prints a warning — convenient for wiring up the frontend before the database is
ready.

### Environment

| Variable | Purpose |
|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Auth verification and DB access |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side client + scheduled jobs. **Never** in frontend code |
| `DATA_MODE` | `supabase` (default when URL is set) or `memory` |
| `PORT`, `LOG_LEVEL`, `DEFAULT_TIMEZONE` | Runtime settings |
| `REMINDER_SWEEP_TOKEN` | Shared secret for `POST /internal/reminders/sweep` |

Secret keys never leave the server: the frontend gets tokens from `/api/auth/*`
and calls this API with `Authorization: Bearer <access_token>`.

## Scheduling model (the subtle part)

A timing is a **local wall-clock time** ("08:00") in the patient's timezone; a
dose row is a **UTC instant**. `src/time.ts` does that conversion and is covered
by DST tests.

- Doses are generated on read (`GET /api/schedules`, `GET /api/reminders/upcoming`)
  and by the sweep. Generation is idempotent on `(schedule, timing, scheduled_for)`.
- Editing a medicine's timings **closes the current schedule version** and opens a
  new one. Recorded doses keep pointing at the version that produced them; only
  unconfirmed *future* doses of the old version are cancelled. Past unconfirmed
  doses stay as unconfirmed records — a schedule edit must not erase a possible miss.
- A dose is `pending` → `taken` / `skipped` / `missed` (sweep, after the grace
  period) or `cancelled` (schedule changed / medicine removed).

## Reminders — what is and is not promised

`POST /internal/reminders/sweep` (cron or Supabase Edge Function, shared token)
marks overdue doses missed and writes `caregiver_notifications` rows. That is
**reminder data**, not delivery: reliable push/email notifications need a real
notification service (Web Push, FCM/APNs, or email). The sweep output is designed
to feed one. The browser-side in-app banner works today via
`GET /api/reminders/upcoming`; it is not a guaranteed background notification.

## Status

- Code, tests and docs: complete for the nine areas above.
- `supabase/migrations/0001`–`0002` are a **proposal pending Member 3's review**
  (tables, RLS policies, RPC signatures). Nothing was created in a live database —
  but both migrations are now executed by `tests/sql.integration.test.ts` against a
  real PostgreSQL engine, so they apply cleanly and their constraints behave as
  documented (RLS isolation, idempotent confirm, append-only correction).
- Two SQL defects found by that test and fixed: `ON CONFLICT` clauses now match the
  partial unique indexes, and `correct_dose` supersedes the old row *before*
  inserting its replacement (otherwise `dose_current_uk` fires).
- Not yet done: push notification delivery, caregiver invite by email (needs the
  accounts table lookup), and the integration pass against the real Supabase
  project once Member 3 approves the schema.
