# Coordination — Member 2 (backend) → Members 1 & 3

## For Member 3 (database & security)

`supabase/migrations/0001_core_schema.sql` and `0002_rls_and_rpc.sql` are a
**proposal only** — nothing has been created in a live database. Please review and
own them; the backend code reads and writes exactly these tables and column names,
so a change here goes straight into `src/db/supabaseDb.ts` (one file, snake_case
mapping lives there).

### What the backend needs from the schema

1. **Tables** — `profiles, medicines, medicine_timings, schedules, dose_logs,
   stock_ledger, caregiver_assignments, escalation_rules, caregiver_notifications,
   health_records`.
2. **Three constraints the correctness depends on** (please don't drop them):
   - `dose_generation_uk` on `(schedule_id, timing_id, scheduled_for) where supersedes_id is null`
     → idempotent dose generation.
   - `dose_current_uk` on `(medicine_id, timing_id, scheduled_for) where is_current`
     → exactly one live row per dose slot after a correction.
   - `ledger_dose_once_uk` on `(dose_log_id, reason) where dose_log_id is not null`
     → no double stock decrement on retry.
3. **Two RPC functions** (atomic status change + stock movement):
   `confirm_dose(p_dose_log_id, p_status, p_actor, p_note, p_quantity)` and
   `correct_dose(p_dose_log_id, p_status, p_reason, p_actor, p_quantity)`.
   They take the acting user explicitly because the server calls them with the
   service role; they do the authorisation check themselves and raise
   `FORBIDDEN` / `DOSE_NOT_FOUND` / `STALE_DOSE`. Please keep that contract if you
   rewrite them.
4. **A trigger on `auth.users` → `public.profiles`** is optional: the backend
   creates the profile row itself after sign-up (`ensureProfile`, idempotent). If
   you add the trigger, the backend will simply find the row already there.
5. **RLS**: policies in `0002` let a patient read/write their own rows and a
   caregiver read assigned patients. The API enforces the same rules in
   `src/services/access.ts`, so RLS is the second layer for any direct client
   access — not the only one.

### Decisions I made that touch your area (flag if you disagree)

- **Soft delete** for medicines (`is_active = false`) — dose history is never
  deleted.
- **Cancelled doses are kept** (`status = 'cancelled'`, still `is_current`) so the
  report can exclude them explicitly instead of losing the row.
- **Schedules are versioned** (`version`, `effective_from/to`) instead of edited in
  place, so dose rows always point at the version that produced them.
- Reminder delivery is out of scope for the database: escalation rows are written,
  a notification service consumes them.

### Verified on a real PostgreSQL engine (2026-12-01)

Both migrations are applied and exercised by `tests/sql.integration.test.ts`
(PGlite = PostgreSQL compiled to WASM, with `auth.users` / `auth.uid()` stubbed the
way Supabase provides them). It covers: clean application, dose generation
idempotency, single stock decrement on a retried confirm, append-only correction
with the difference-only stock movement, RLS isolation between patients, and
caregiver access before/after assignment and after revocation.

Two defects it caught, already fixed in `0002`:

1. `ON CONFLICT (schedule_id, timing_id, scheduled_for)` needs the partial index
   predicate (`where supersedes_id is null`) or PostgreSQL refuses the statement.
2. `correct_dose` inserted the replacement row before retiring the old one, which
   violates `dose_current_uk`. It now supersedes first, then inserts (one
   transaction, so a failure rolls back).

Please apply the files as they stand; the constraints below are load-bearing.

### What I need back

- Green light (or your revised DDL) for `0001`/`0002`.
- Confirmation of the Supabase project URL and the two keys, so I can run the
  integration pass against the real database.

## For Member 1 (frontend)

`docs/API.md` is the contract. Integration order that keeps you unblocked:

1. **Auth** — `POST /api/auth/register` / `login`, store `accessToken` +
   `refreshToken`, send `Authorization: Bearer …`, refresh on 401, then
   `POST /api/auth/logout`.
2. **Medicines** — `POST /api/medicines` (timings inline), list, detail, edit.
3. **Today** — `GET /api/schedules?date=<local today>`; each dose has `id`,
   `medicineName`, `slotLabel`, `scheduledFor` (UTC — format in the patient's
   timezone), `status`, `isOverdue`.
4. **Dose actions** — `POST /api/dose-logs/:id/confirm {status:"taken"|"skipped"}`.
   Treat `idempotent: true` as success (safe retry). On `422 INVALID_STATE` show
   "already recorded — correct it?" and call `/correct` with a required reason.
5. **Stock** — `GET /api/medicines/:id/stock` for the card; `refill-alerts` for the
   badge.
6. **Reminders** — poll `GET /api/reminders/upcoming` (or refresh on screen focus).
   In-app banners are reliable; do **not** promise background notifications unless
   Member 3 wires a notification service.
7. **Caregiver** — `GET /api/caregiver/patients`, then patient schedule/doses and
   `POST /api/caregiver/doses/:id/confirm`. Every call returns `403` for an
   unassigned patient — render that as "no access", not as an error state.
8. **Health** — `POST /api/health-records` with the shape per `recordType`; show
   values plainly ("128/82 mmHg"), never a diagnosis label.
9. **Reports** — `GET /api/reports?from&to` for the dashboard: `totals`,
   `weekly`, `byMedicine`, `stock`.

### Open questions for you (Member 1)

- Which fields do you need on the "today" card that `DoseView` does not return yet?
- Do you want a single `GET /api/dashboard` call (today + upcoming + stock alerts)
  to save round trips? It is ~30 minutes of work on my side.
- Timezone: the app should read the patient's zone from `profile.timezone` and
  render `scheduledFor` in it. Please don't format UTC dates directly.

## Suggested branch / repo workflow

- Branch: `feature/backend` (per the team rule: one branch per member).
- Commits are small and scoped: schema proposal, storage adapters, services, API,
  tests, docs.
- Migration files are additive and numbered; Member 3 applies them.
