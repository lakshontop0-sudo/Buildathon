# MEDTRACK - security, backup and restore test results

Generated 2026-12-01 05:57 UTC against database `medtrack_dev`.
Every row below was executed, not asserted by hand. Impersonation uses the same
`request.jwt.claims` mechanism Supabase/PostgREST uses, with RLS enabled on every table.

**56 passed, 0 failed.**

| # | Test | Expected | Observed | Result |
|---|---|---|---|---|
| T01 | User A cannot list User B's medicines | 0 | 0 | PASS |
| T02 | A patient sees all of their own medicines | 2 | 2 | PASS |
| T03 | A patient sees only their own rows in the table | 2 | 2 | PASS |
| T04 | Schedules are isolated per patient | 0 | 0 | PASS |
| T05 | Dose logs are isolated per patient | 0 | 0 | PASS |
| T06 | Health records are isolated per patient | 0 | 0 | PASS |
| T07 | A patient's profile is not readable by another patient | 0 | 0 | PASS |
| T08 | Another user's account row is not readable | 0 | 0 | PASS |
| T09 | Assigned caregiver can read the patient's medicines | 2 | 2 | PASS |
| T10 | Unapproved caregiver sees nothing | 0 | 0 | PASS |
| T11 | Unapproved caregiver cannot insert a medicine for the patient | blocked | new row violates row-level security policy for table "medicines" | PASS |
| T12 | Unapproved caregiver cannot add themselves to the access list | blocked | new row violates row-level security policy for table "caregivers" | PASS |
| T13 | Unapproved caregiver cannot see the access list | 0 | 0 | PASS |
| T14 | View-only caregiver can read the assigned patient | 1 | 1 | PASS |
| T15 | View-only caregiver cannot modify a medicine | 0 | 0 | PASS |
| T16 | View-only caregiver cannot change the access list | blocked | MEDTRACK_SECURITY: only the patient or a full-access caregiver may change caregiver access | PASS |
| T17 | Access is cut the moment the caregiver row is revoked | 0 | 0 | PASS |
| T18 | User cannot update another patient's medicine | 0 | 0 | PASS |
| T19 | User cannot delete another patient's medicine | 0 | 0 | PASS |
| T20 | Id swap: moving your own medicine to another patient is blocked | blocked | MEDTRACK_SECURITY: patient_id may not be changed on public.medicines (id-swap attempt blocked) | PASS |
| T21 | Id swap: claiming another patient in an insert is blocked | blocked | new row violates row-level security policy for table "medicines" | PASS |
| T22 | Id swap: claiming another patient on a schedule is blocked | blocked | MEDTRACK_SECURITY: patient_id does not match the parent record | PASS |
| T23 | A user cannot make themselves an administrator | blocked | MEDTRACK_SECURITY: role is not self-assignable | PASS |
| T24 | A user cannot reactivate a disabled account by themselves | blocked | MEDTRACK_SECURITY: is_active is not self-assignable | PASS |
| T25 | A user cannot edit another user's profile | 0 | 0 | PASS |
| T26 | Audit trail cannot be edited | blocked | permission denied for table audit_logs | PASS |
| T27 | Audit trail cannot be deleted | blocked | permission denied for table audit_logs | PASS |
| T28 | Unauthorised user cannot read another patient's prescriptions | 0 | 0 | PASS |
| T29 | Another patient cannot read the prescription record | 0 | 0 | PASS |
| T30 | Another patient cannot retarget a prescription at themselves | 0 | 0 | PASS |
| T31 | Owner can read their own prescription record | 1 | 1 | PASS |
| T32 | Insert, update and delete are each audited | 3 | 3 | PASS |
| T33 | The audit row names who, what and when | 1 | 1 | PASS |
| T34 | No password or token is ever written to the log | 0 | 0 | PASS |
| T35 | Dose status changes are audited | 1 | 1 | PASS |
| T36 | Granting caregiver access is audited | 1 | 1 | PASS |
| T37 | A non-admin cannot read the audit trail | 0 | 0 | PASS |
| T38 | A backup record is created | 1 | 1 | PASS |
| T39 | The backup contains real row data, not just a note | 22 | 22 | PASS |
| T40 | Payload is stored per table with a checksum | 8 | 8 | PASS |
| T41 | Integrity verification passes | true | true | PASS |
| T42 | A tampered backup fails verification | false | false | PASS |
| T43 | A tampered backup is refused for restore | blocked | BACKUP_INTEGRITY_FAILED: ["checksum mismatch: medicines", "manifest checksum mismatch"] | PASS |
| T44 | Backup history lists date, size and checksum | 1 | 1 | PASS |
| T45 | A non-admin cannot read backup records | 0 | 0 | PASS |
| T46 | Previous backup versions are retained | 2 | 2 | PASS |
| T47 | Restore without confirmation is refused | blocked | RESTORE_NOT_CONFIRMED: the restore operation must be explicitly confirmed | PASS |
| T48 | Restore by a non-admin is refused | blocked | RESTORE_FORBIDDEN: only an administrator can restore a backup | PASS |
| T49 | Dry run reports what would be restored without touching data | 3 | 3 | PASS |
| T50 | Data deleted by accident is gone | 1 | 1 | PASS |
| T51 | Restore brings the deleted rows back | 3 | 3 | PASS |
| T52 | Restore verifies the recovered row counts | 1 | 1 | PASS |
| T53 | A safety backup is taken before overwriting | 1 | 1 | PASS |
| T54 | The restore itself is audited | 1 | 1 | PASS |
| T55 | Recovered data is intact down to the field level | 1 | 1 | PASS |
| T56 | Anonymous key reaches no table at all | blocked | permission denied for table patients | PASS |

## What is not covered here

- Storage-object access (`08_storage_policies.sql`) needs the Supabase `storage`
  schema; its policy is the same `has_patient_access()` predicate on the object's
  patient folder, and must be re-tested on the real project with the two test logins.
- Signed-JWT behaviour of Supabase Auth itself (token expiry, refresh) is Supabase's
  responsibility; this suite tests the authorisation rules that sit on top of it.
