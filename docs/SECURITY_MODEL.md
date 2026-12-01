# MEDTRACK — security model, in one page

## Threat

A signed-in user changes something in a request (a patient id, a record id, a
role) to reach data that is not theirs. That is the whole threat model; the RLS
layer is built around it.

## The chain of trust

```
Supabase Auth (JWT, signed, expiring)
   └─ auth.uid()            the ONLY identity the database believes
        └─ table GRANT      which operations this role may attempt at all
             └─ RLS POLICY  which rows each operation may touch
                  └─ TRIGGER  invariants that must hold even for a privileged caller
                       └─ AUDIT LOG  who did what, afterwards
```

Every layer fails closed. `anon` has no table grant at all, so an unsigned
request never reaches RLS. A missing policy on an enabled table is deny-all.
A `NULL` in a policy predicate is treated as false (this bit us once during
development — see "Three-valued logic" below).

## Why the helpers are SECURITY DEFINER

`has_patient_access()` reads `caregivers`; a policy on `caregivers` reads
`has_patient_access()`. If both ran with the caller's rights, they would recurse.
Running the helper as its owner (with `search_path` pinned to `public, pg_temp`)
breaks the cycle and is why RLS is *enabled* but not *forced*: only the owner
bypasses the policies, and the owner is only ever the function, never a browser.

The trade-off is explicit: anything holding the owner's credentials (the
`postgres` password or the `service_role` JWT) is outside this model. Those keys
belong on the server, and `service_role` is used only by the backup worker.

## Three-valued logic

The first version of `restore_backup` checked:

```sql
if not (public.is_admin() or current_setting('request.jwt.claim.role', true) = 'service_role')
```

With no role claim, `current_setting(..., true)` is `NULL`, `NULL = 'x'` is
`NULL`, `NOT (false OR NULL)` is `NULL` — and an `IF NULL` branch does not run.
Result: any signed-in user could restore. The test suite caught it (T48, "Restore
by a non-admin is refused"). Every authorisation predicate now uses
`coalesce(..., false)` or `coalesce(..., '')`, and the test remains in the suite
as the regression guard.

## What an attacker with a stolen patient id can do

| Attempt | Result |
|---|---|
| `select` another patient's medicines | 0 rows (policy) |
| `select` another patient's prescriptions | 0 rows |
| `update` another patient's row | 0 rows affected |
| `delete` another patient's row | 0 rows affected, and `USING` fails first |
| insert a row with someone else's `patient_id` | `42501 row-level security policy` |
| update `patient_id` on their own row | `MEDTRACK_SECURITY: id-swap attempt blocked` |
| add themselves as a caregiver | `42501` from policy **and** the grant trigger |
| set `users.role = 'admin'` | `MEDTRACK_SECURITY: role is not self-assignable` |
| set `is_active = false` on themselves | refused by the same trigger |
| rewrite or delete `audit_logs` | `permission denied` (no grant) even for admins |
| read backups or trigger a restore | admins only, confirmed, integrity-checked |

## Residual risks, stated plainly

1. **A stolen `service_role` key is game over.** That is true of every Supabase
   project; the mitigation is operational — server-side only, rotated, never in
   a bundle.
2. **The database is only as good as the JWT issuer.** `auth.users` is Supabase's;
   account compromise is an auth problem, not a policy problem.
3. **Backups hold real patient data in plain JSONB** inside the database and in
   the `.dump` archives on disk. Restrict access to both, and encrypt the disk
   if the host is not trusted.
4. **No encryption at the column level.** Data is protected at rest by the
   platform's disk encryption, not by a field cipher; field-level encryption
   would break search and the reminder queries.
5. **Deletion is real.** A deleted patient is gone from the live tables; recovery
   depends on a backup taken after that patient existed.
