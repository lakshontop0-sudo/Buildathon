# MEDTRACK — Database, Security, Backup & Recovery

**Member 3 — Database & Security Developer**

This repository is the data layer of MEDTRACK: the PostgreSQL schema, the Row
Level Security rules that protect patient data, the backup and recovery system,
and the audit trail. The website interface (Member 1) and the medicine/reminder
application logic (Member 2) consume it and do not define it.

Everything here runs on plain PostgreSQL 16 and is written for Supabase
(PostgreSQL + Supabase Auth + RLS). It has been executed and tested against a
real database — see `docs/SECURITY_TEST_RESULTS.md` (56 checks, 0 failures).

---

## 1. What was delivered

| Brief | Where | Status |
|---|---|---|
| TASK 1 — database tables (10) | `sql/02_schema.sql` | done, tested |
| TASK 2 — patient data protection (RLS) | `sql/05_rls_policies.sql` + `sql/04_functions.sql` | done, tested |
| TASK 3 — backup system | `sql/04_functions.sql` (`create_backup`, `verify_backup`, `list_backups`), `scripts/backup.sh` | done, tested |
| TASK 4 — recovery system | `sql/04_functions.sql` (`restore_backup`), `scripts/restore.sh` | done, tested |
| TASK 5 — audit logging | `sql/04_functions.sql` (`audit_row_change`, `write_audit`) | done, tested |
| TASK 6 — security testing | `tests/run_security_tests.sh` → `docs/SECURITY_TEST_RESULTS.md` | done, 56/56 |
| Documentation | this file, `docs/API_FOR_MEMBER2.md`, `docs/SECURITY_MODEL.md` | done |

---

## 2. The ten tables

| Table | Holds | Access model |
|---|---|---|
| `users` | account profile, mirrors `auth.users.id`, app role | own row; caregivers/admins see theirs |
| `patients` | patient profile, one per patient account | owner, assigned caregiver, admin |
| `caregivers` | **the access list**: active row = may see that patient | owner / `full` caregiver / admin only |
| `medicines` | medicine details | read = any access, write = manage+ |
| `schedules` | medicine timings | same |
| `dose_logs` | taken / skipped / missed records | read = any access, logging allowed to all |
| `prescriptions` | prescription records + private file key | same |
| `health_records` | measurements and symptoms | read = any access, write = manage+ |
| `audit_logs` | append-only trail | admins read; nobody writes directly |
| `backups` | backup history and metadata | admins read; written by the engine |
| `backup_snapshots` | the actual rows inside a logical backup | admins read; written by the engine |

Design decisions worth knowing:

- **`patient_id` is repeated on every patient-scoped table.** RLS then needs one
  predicate, not a chain of joins, which keeps the checks fast and impossible to
  get subtly wrong.
- **`caregivers` is the only thing that grants access.** There is no "is trusted"
  flag on a user — revoking a row revokes access on the next request.
- **Text + CHECK instead of enums** for states, so a value can be added later
  without a type migration.
- **No soft-delete childishness:** deleting a medicine deletes its schedules and
  dose logs by cascade; the audit trail keeps the record of what was there.

Run order: `00` extensions → `01` local auth shim (local only) → `02` schema →
`03` indexes → `04` functions/triggers → `05` RLS → `06` grants → `07` demo data
(never on production) → `08` storage policies (Supabase only).

---

## 3. How patient data is protected

Four independent locks. A request has to pass all of them, and none of them
trusts anything the browser sends.

**1. Authentication** — Supabase Auth issues the JWT. `auth.uid()` is the only
identity the database believes.

**2. Table grants** — a signed-in user may reach only the tables it needs, and
none of the write paths into `audit_logs`, `backups` or `backup_snapshots`. The
`anon` key reaches no table at all.

**3. Row Level Security** — every table has it enabled, one predicate per
operation (`SELECT` / `INSERT` / `UPDATE` / `DELETE`), answered by a
`SECURITY DEFINER` helper:

| Helper | Question it answers |
|---|---|
| `patient_permission(patient_id)` | `owner` · `admin` · `view_only` · `manage` · `full` · `NULL` |
| `has_patient_access(patient_id)` | may this caller *see* this patient? |
| `has_patient_write(patient_id)` | may this caller *change* clinical data? |
| `has_patient_admin_rights(patient_id)` | may this caller change **who else** has access? |
| `is_admin()` | is this caller an active admin? |

Because ownership is read from the row (`patients.user_id = auth.uid()`), not
from the request, **changing an id in the request body changes nothing** — the
row the caller is allowed to touch is decided by the row itself.

**4. Triggers** — the belt-and-braces layer that still holds if someone reaches
the table with an over-privileged connection:

- `block_column_change` — `patient_id` / `user_id` can never be reassigned
  ("id swap" attack).
- `guard_patient_consistency` — a schedule, dose log or prescription may not
  point at a patient that differs from its parent medicine's patient.
- `guard_caregiver_grant` — a caregiver row can only be created or changed by
  the patient, a `full` caregiver, or an admin; nobody can grant themselves
  access.
- `guard_user_self_update` — `role`, `is_active`, `id` and `email` are not
  self-editable, so a user cannot promote themselves to admin or revive a
  disabled account.
- `block_audit_mutation` — audit rows are append-only, even for admins.

### Permission levels

| Action | Patient (owner) | `full` caregiver | `manage` caregiver | `view_only` | Admin |
|---|---|---|---|---|---|
| Read patient, medicines, schedules, logs, prescriptions, health records | ✓ | ✓ | ✓ | ✓ | ✓ |
| Add / edit / delete medicines, schedules, prescriptions | ✓ | ✓ | ✓ | — | ✓ |
| Log a dose taken/skipped | ✓ | ✓ | ✓ | ✓ | ✓ |
| Edit patient profile | ✓ | ✓ | ✓ | — | ✓ |
| Grant / revoke caregiver access | ✓ | ✓ | — | — | ✓ |
| Delete the patient record | ✓ | — | — | — | ✓ |
| Read audit log / backups | — | — | — | — | ✓ |
| Create / restore a backup | — | — | — | — | ✓ (+ `service_role`) |

`view_only` can still record a dose — that is care, not a change to the clinical
record — but cannot edit anything that already exists.

---

## 4. Backup system

Two tiers, because they answer different disasters, and both write to the same
`public.backups` history so one screen shows everything.

### Tier 1 — logical snapshot (inside the database)

```sql
select public.create_backup('before tonight''s import', 'manual');
select public.verify_backup('<backup id>');
select * from public.list_backups(50);
```

`create_backup` copies every row of the eight business tables into
`backup_snapshots` as JSONB, one row per table, each with its own SHA-256
checksum, then records the row count, byte size and a manifest checksum on the
`backups` row. The payload **is** the data — a restore reads those rows back.
`verify_backup` recomputes every checksum from the stored payload and compares
it with what was recorded, so a corrupted or truncated backup is detected
*before* anyone tries to restore from it.

Retention: `create_backup(..., p_keep => 10)` keeps the newest 10 and never
touches a protected one (`is_protected = true`).

### Tier 2 — `pg_dump` archive (on disk)

```bash
PGURL='postgresql://...' BACKUP_DIR=/var/backups/medtrack KEEP=30 ./scripts/backup.sh
```

Dumps the whole database in custom format, checks the archive is readable with
`pg_restore --list`, refuses to keep it if fewer than 8 tables carry data,
computes the SHA-256, appends it to `checksums.txt`, records the metadata row,
and prunes to the newest `KEEP` archives. `--logical` also takes a Tier 1
snapshot in the same run.

Schedule it (example, every 6 hours, keeping 30):

```
0 */6 * * * PGURL=... BACKUP_DIR=/var/backups/medtrack KEEP=30 /opt/medtrack/scripts/backup.sh >> /var/log/medtrack-backup.log 2>&1
```

---

## 5. Recovery system

### In-app restore (an admin, from the UI)

```sql
-- 1. what can I restore from?
select * from public.list_backups(50);
-- 2. what would it do? (no changes)
select public.restore_backup('<id>', true, true);
-- 3. do it, having confirmed in the UI
select public.restore_backup('<id>', true);
```

`restore_backup` refuses to run unless all of these hold, in this order:

1. `p_confirmed = true` — the UI's "restore" button is the second click, not
   the first.
2. the caller is an active **admin** or holds the `service_role` key.
3. the payload's checksums and row counts verify. A tampered or truncated
   backup is refused with `BACKUP_INTEGRITY_FAILED`.
4. a **`pre_restore` safety backup of the current state** is taken first, and
   its id is returned in the report.
5. the whole restore is one transaction: if any insert fails, or if the
   post-restore row count differs from the backup by even one row, it raises and
   **nothing changes**.

The returned report gives, per table, `expected` vs `restored` counts, plus the
safety backup id — that is the "verify the data has been recovered" step, done
by the database rather than by eye.

### File restore (disaster recovery)

```bash
# rehearse into a scratch database — proves the archive without touching live
PGURL=... ./scripts/restore.sh --into medtrack_rehearsal backups/medtrack_2026.dump
# for real (refuses without the word "restore")
CONFIRM=restore PGURL=... ./scripts/restore.sh backups/medtrack_2026.dump
```

The rehearsal path is tested: a dump of the seeded database restores into a
fresh database with the same row counts (2 patients, 3 medicines, 3 dose logs).

`audit_logs` are deliberately **not** restored. Rolling back an audit trail
would destroy the evidence of the mistake being repaired.

---

## 6. Audit logging

One trigger per business table (`audit_row_change`) plus explicit entries from
the backup engine. Each row records **who** (`changed_by`, `actor_email`),
**what** (`action`, `old_values`, `new_values`), **which record**
(`table_name`, `record_id`) and **when** (`changed_at`).

- `INSERT` stores the new row; `DELETE` stores the old one; `UPDATE` stores only
  the fields that actually changed, so the trail stays readable.
- `write_audit` runs `audit_redact` over the payload: any key matching
  `password|pwd|token|secret|api_key|authorization|cookie|jwt|encrypted|refresh`
  becomes `"[REDACTED]"`, at any nesting depth. Passwords and tokens are never
  written, whatever a future table looks like.
- Covered events: medicine added / edited / deleted, dose status changed,
  caregiver access granted / revoked, backup created / verified / restored.
- Append-only: no `UPDATE` or `DELETE` grant exists for `authenticated`, and a
  trigger refuses mutation anyway. Retention is handled by
  `purge_audit_logs(before)` which only `service_role` can call.

---

## 7. Running it

### On Supabase

1. Create the project (region closest to your users).
2. SQL editor → run `sql/00`, `02`, `03`, `04`, `05`, `06` in order.
   *Skip `01` — it is the local shim; Supabase already provides `auth.uid()`,
   the roles and `auth.users`.*
3. Run `sql/08_storage_policies.sql` (creates the private `prescriptions` bucket
   and its policies).
4. Test with two real accounts (`docs/SECURITY_TEST_RESULTS.md` says which
   checks to repeat there).
5. Put `SUPABASE_URL` and the **anon** key in the frontend; the
   **`service_role`** key only in a server-side worker (backups). It bypasses
   RLS — never ship it to a browser.

### Locally / in CI

```bash
./scripts/setup_local.sh --seed --reset     # builds medtrack_dev from scratch
./tests/run_security_tests.sh               # 56 checks
```

The suite impersonates users the same way PostgREST does
(`set local role authenticated; set local request.jwt.claims = '{"sub":"..."}'`),
so a "blocked" result is the real mechanism, not a mock.

### Verified on this machine

```
PostgreSQL 16.15  •  56 checks passed  •  0 failed
```

---

## 8. Known limits — read this before approving

- **Not yet deployed to a real Supabase project.** Everything runs on a local
  PostgreSQL 16 with Supabase-compatible auth (same `auth.uid()` body, same
  roles). It needs one run on the actual project to confirm, plus the two
  real-account tests.
- **Storage policies are written but untested.** `08_storage_policies.sql` needs
  the Supabase storage schema. The logic is the same `has_patient_access()`
  predicate applied to the patient id in the object's folder name.
- **`pg_dump` against a Supabase project** needs the direct database connection
  string (port 5432), not the API URL. On the free tier, prefer the logical
  snapshot until you know how much data you carry.
- **RLS is enabled, not forced.** The table owner (and `service_role`) bypasses
  it by design, which is what lets the helpers run. Never expose the
  `service_role` key — it is the master key.
- **The logical snapshot has no cross-version guarantee.** It stores the table
  rows as JSON; a restore after a *column is renamed* needs the restore code
  updated. The column list is computed from the live catalogue at restore time,
  so adding a column is safe, renaming one is not.
- **Point-in-time recovery** (restore to an arbitrary second) is a Supabase paid
  feature; this repo provides the snapshot/archive level, not WAL replay.

---

## 9. Coordination with Member 2

`docs/API_FOR_MEMBER2.md` is the contract: the tables, the exact columns the
application may write, the RPCs to call, and what must not be changed without
agreeing it first. Anything that changes a shared column or a policy belongs in
a PR that touches this repository, not in the app.
