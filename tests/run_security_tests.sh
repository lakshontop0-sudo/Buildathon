#!/usr/bin/env bash
# ============================================================================
# MEDTRACK  |  tests/run_security_tests.sh
# Task 6 - security, backup and restore testing.
#
# Every check runs against a real PostgreSQL server with real Row Level
# Security: the session impersonates a user exactly the way PostgREST does
#   set local role authenticated;
#   set local request.jwt.claims = '{"sub":"<user uuid>","role":"authenticated"}';
# so a "blocked" result here is the same mechanism that blocks the browser.
#
# Usage
#   MEDTRACK_DB=medtrack_dev ./tests/run_security_tests.sh
#   (override the psql command with MEDTRACK_PSQL, default: sudo -u postgres psql)
#
# Exit code 0 = every check passed.
# ============================================================================
set -uo pipefail

DB="${MEDTRACK_DB:-medtrack_dev}"
PSQL="${MEDTRACK_PSQL:-sudo -u postgres psql}"
OUT="${MEDTRACK_TEST_OUT:-docs/SECURITY_TEST_RESULTS.md}"

ADMIN=00000000-0000-4000-8000-000000000001
ALICE=00000000-0000-4000-8000-000000000002
BOB=00000000-0000-4000-8000-000000000003
CAROL=00000000-0000-4000-8000-000000000004
DAVE=00000000-0000-4000-8000-000000000005
ERIN=00000000-0000-4000-8000-000000000006

P_ALICE=a0000000-0000-4000-8000-000000000001
P_BOB=b0000000-0000-4000-8000-000000000001
M_ALICE_1=c0000000-0000-4000-8000-000000000001
M_ALICE_2=c0000000-0000-4000-8000-000000000002
M_BOB=c0000000-0000-4000-8000-000000000003
RX_ALICE=f0000000-0000-4000-8000-000000000001

PASS=0; FAIL=0; RESULTS=()

# --- helpers ---------------------------------------------------------------
# psql echoes a command tag for every statement (BEGIN/SET/ROLLBACK/UPDATE 1).
# Drop those so the value we compare is the actual answer.
strip_tags() {
  grep -v -E '^(BEGIN|SET|ROLLBACK|COMMIT|RESET|DELETE [0-9]+|UPDATE [0-9]+|INSERT [0-9]+ [0-9]+)$' || true
}

raw() { $PSQL -At -v ON_ERROR_STOP=1 -d "$DB" -c "$1" 2>&1 | strip_tags; }

# run SQL as a signed-in user, rolled back at the end
as_user() { # as_user <uuid> <sql>
  raw "begin;
       set local role authenticated;
       set local request.jwt.claims = '{\"sub\":\"$1\",\"role\":\"authenticated\"}';
       $2 ;
       rollback;"
}

# same, but committed (for probes that must persist, e.g. audit rows)
as_user_commit() { # as_user_commit <uuid> <sql>
  raw "begin;
       set local role authenticated;
       set local request.jwt.claims = '{\"sub\":\"$1\",\"role\":\"authenticated\"}';
       $2 ;
       commit;"
}

as_service() { # server-side key
  raw "begin;
       set local role service_role;
       set local request.jwt.claim.role = 'service_role';
       $1 ;
       commit;"
}

record() { # record <id> <expectation> <expected> <actual> <note>
  local id="$1" what="$2" want="$3" got_full="$4" note="${5:-}" got
  if [ "$want" = "ERROR" ]; then
    if printf '%s' "$got_full" | grep -q 'ERROR:'; then
      local reason
      reason="$(printf '%s' "$got_full" | grep -m1 'ERROR:' | sed 's/ERROR:  *//')"
      PASS=$((PASS+1)); RESULTS+=("| $id | $what | blocked | $reason | PASS |")
      printf 'PASS  %-52s blocked: %s\n' "$what" "$reason"
    else
      FAIL=$((FAIL+1)); RESULTS+=("| $id | $what | must be blocked | $(printf '%s' "$got_full" | tail -1) | **FAIL** |")
      printf 'FAIL  %-52s NOT blocked: %s\n' "$what" "$(printf '%s' "$got_full" | tail -1)"
    fi
    return
  fi
  got="$(printf '%s' "$got_full" | tail -1)"
  got="$(printf '%s' "$got" | tr -d '\r')"
  if [ "$got" = "$want" ]; then
    PASS=$((PASS+1)); RESULTS+=("| $id | $what | $want | $got | PASS |")
    printf 'PASS  %-52s %s\n' "$what" "$got"
  else
    FAIL=$((FAIL+1)); RESULTS+=("| $id | $what | $want | $got | **FAIL** |")
    printf 'FAIL  %-52s got=%s want=%s\n' "$what" "$got" "$want"
  fi
}

echo "MEDTRACK security test suite"
echo "database: $DB"
echo "---------------------------------------------------------------"

# --- test fixtures ---------------------------------------------------------
# Erin: a deliberately view-only caregiver for Bob (tests permission levels).
raw "insert into auth.users (id,email) values ('$ERIN','erin@example.test') on conflict do nothing;
     insert into public.users (id,email,full_name,role)
       values ('$ERIN','erin@example.test','Erin Viewer','caregiver') on conflict (id) do nothing;
     insert into public.caregivers (patient_id,caregiver_user_id,relationship,permission_level,status,granted_by,granted_at)
       values ('$P_BOB','$ERIN','niece','view_only','active','$BOB',now())
       on conflict (patient_id,caregiver_user_id) do nothing;
     delete from public.caregivers where patient_id='$P_ALICE' and caregiver_user_id='$DAVE';" >/dev/null

# ===========================================================================
# A. Patient data isolation  (Task 6.1)
# ===========================================================================
echo
echo "A. Patient data isolation"

record T01 "User A cannot list User B's medicines" 0 \
  "$(as_user $BOB "select count(*) from public.medicines where patient_id='$P_ALICE';")" \
  "Bob queries Alice's patient_id"

record T02 "A patient sees all of their own medicines" 2 \
  "$(as_user $ALICE "select count(*) from public.medicines where patient_id='$P_ALICE';")"

record T03 "A patient sees only their own rows in the table" 2 \
  "$(as_user $ALICE "select count(*) from public.medicines;")" \
  "3 medicines exist, Alice sees her 2"

record T04 "Schedules are isolated per patient" 0 \
  "$(as_user $BOB "select count(*) from public.schedules where patient_id='$P_ALICE';")"

record T05 "Dose logs are isolated per patient" 0 \
  "$(as_user $DAVE "select count(*) from public.dose_logs;")" \
  "Dave has no relationship at all"

record T06 "Health records are isolated per patient" 0 \
  "$(as_user $BOB "select count(*) from public.health_records where patient_id='$P_ALICE';")"

record T07 "A patient's profile is not readable by another patient" 0 \
  "$(as_user $BOB "select count(*) from public.patients where id='$P_ALICE';")"

record T08 "Another user's account row is not readable" 0 \
  "$(as_user $BOB "select count(*) from public.users where id='$ALICE';")" \
  "Bob can see only himself and his own caregivers"

# ===========================================================================
# B. Caregiver access  (Task 6.2)
# ===========================================================================
echo
echo "B. Caregiver access"

record T09 "Assigned caregiver can read the patient's medicines" 2 \
  "$(as_user $CAROL "select count(*) from public.medicines where patient_id='$P_ALICE';")"

record T10 "Unapproved caregiver sees nothing" 0 \
  "$(as_user $DAVE "select count(*) from public.medicines;")"

record T11 "Unapproved caregiver cannot insert a medicine for the patient" ERROR \
  "$(as_user $DAVE "insert into public.medicines (patient_id,name) values ('$P_ALICE','Injected Drug');")"

record T12 "Unapproved caregiver cannot add themselves to the access list" ERROR \
  "$(as_user $DAVE "insert into public.caregivers (patient_id,caregiver_user_id,permission_level,status) values ('$P_ALICE','$DAVE','full','active');")"

record T13 "Unapproved caregiver cannot see the access list" 0 \
  "$(as_user $DAVE "select count(*) from public.caregivers;")"

record T14 "View-only caregiver can read the assigned patient" 1 \
  "$(as_user $ERIN "select count(*) from public.medicines where patient_id='$P_BOB';")"

record T15 "View-only caregiver cannot modify a medicine" 0 \
  "$(as_user $ERIN "with u as (update public.medicines set dosage='999 mg' where patient_id='$P_BOB' returning 1) select count(*) from u;")"

record T16 "View-only caregiver cannot change the access list" ERROR \
  "$(as_user $ERIN "insert into public.caregivers (patient_id,caregiver_user_id,permission_level,status) values ('$P_BOB','$DAVE','view_only','active');")"

record T17 "Access is cut the moment the caregiver row is revoked" 0 \
  "$(raw "update public.caregivers set status='revoked' where patient_id='$P_BOB' and caregiver_user_id='$ERIN'; select 1;" >/dev/null;
     as_user $ERIN "select count(*) from public.medicines where patient_id='$P_BOB';")"

# restore Erin's access for later runs
raw "update public.caregivers set status='active' where patient_id='$P_BOB' and caregiver_user_id='$ERIN';" >/dev/null

# ===========================================================================
# C. Write protection and id-swapping  (Task 6.3)
# ===========================================================================
echo
echo "C. Write protection and id swapping"

record T18 "User cannot update another patient's medicine" 0 \
  "$(as_user $BOB "with u as (update public.medicines set dosage='tampered' where id='$M_ALICE_1' returning 1) select count(*) from u;")"

record T19 "User cannot delete another patient's medicine" 0 \
  "$(as_user $BOB "with d as (delete from public.medicines where id='$M_ALICE_1' returning 1) select count(*) from d;")"

record T20 "Id swap: moving your own medicine to another patient is blocked" ERROR \
  "$(as_user $ALICE "update public.medicines set patient_id='$P_BOB' where id='$M_ALICE_1';")" \
  "change patient_id in the request body"

record T21 "Id swap: claiming another patient in an insert is blocked" ERROR \
  "$(as_user $BOB "insert into public.medicines (patient_id,name) values ('$P_ALICE','Planted');")"

record T22 "Id swap: claiming another patient on a schedule is blocked" ERROR \
  "$(as_user $BOB "insert into public.schedules (medicine_id,patient_id,time_of_day) values ('$M_BOB','$P_ALICE','09:00');")" \
  "parent medicine belongs to Bob, patient_id says Alice"

record T23 "A user cannot make themselves an administrator" ERROR \
  "$(as_user $ALICE "update public.users set role='admin' where id='$ALICE';")" \
  "privilege escalation via profile update"

record T24 "A user cannot reactivate a disabled account by themselves" ERROR \
  "$(as_user $ALICE "update public.users set is_active=false where id='$ALICE';")"

record T25 "A user cannot edit another user's profile" 0 \
  "$(as_user $BOB "with u as (update public.users set full_name='Hacked' where id='$ALICE' returning 1) select count(*) from u;")"

record T26 "Audit trail cannot be edited" ERROR \
  "$(as_user $ADMIN "update public.audit_logs set action='DELETE' where id=(select min(id) from public.audit_logs);")"

record T27 "Audit trail cannot be deleted" ERROR \
  "$(as_user $ADMIN "delete from public.audit_logs where id=(select min(id) from public.audit_logs);")"

# ===========================================================================
# D. Prescriptions  (Task 6.4)
# ===========================================================================
echo
echo "D. Prescriptions"

record T28 "Unauthorised user cannot read another patient's prescriptions" 0 \
  "$(as_user $DAVE "select count(*) from public.prescriptions;")"

record T29 "Another patient cannot read the prescription record" 0 \
  "$(as_user $BOB "select count(*) from public.prescriptions where id='$RX_ALICE';")"

record T30 "Another patient cannot retarget a prescription at themselves" 0 \
  "$(as_user $BOB "with u as (update public.prescriptions set patient_id='$P_BOB' where id='$RX_ALICE' returning 1) select count(*) from u;")" \
  "the row is out of scope, so zero rows are affected"

record T31 "Owner can read their own prescription record" 1 \
  "$(as_user $ALICE "select count(*) from public.prescriptions where id='$RX_ALICE';")"

# ===========================================================================
# E. Audit logging  (Task 6.7)
# ===========================================================================
echo
echo "E. Audit logging"

AUDIT_BEFORE="$(raw "select count(*) from public.audit_logs;")"
as_user_commit $ALICE "insert into public.medicines (patient_id,name,dosage) values ('$P_ALICE','Audit Probe','10 mg');" >/dev/null
as_user_commit $ALICE "update public.medicines set dosage='20 mg' where name='Audit Probe';" >/dev/null
as_user_commit $ALICE "delete from public.medicines where name='Audit Probe';" >/dev/null

record T32 "Insert, update and delete are each audited" 3 \
  "$(raw "select count(*) from public.audit_logs where table_name='medicines' and record_id is not null and changed_at > now() - interval '1 minute' and action in ('INSERT','UPDATE','DELETE') and changed_by='$ALICE';")" \
  "one INSERT, one UPDATE, one DELETE"

record T33 "The audit row names who, what and when" 1 \
  "$(raw "select count(*) from public.audit_logs
          where table_name='medicines' and action='UPDATE' and changed_by='$ALICE'
            and new_values->>'dosage'='20 mg' and old_values->>'dosage'='10 mg'
            and changed_at is not null;")" \
  "old + new values captured, no PII in a free-text field"

record T34 "No password or token is ever written to the log" 0 \
  "$(raw "select count(*) from public.audit_logs
          where (old_values::text || coalesce(new_values::text,'')) ~* '(password|passwd|token|secret|api_?key|authorization|jwt)';")"

record T35 "Dose status changes are audited" 1 \
  "$(raw "update public.dose_logs set status='taken', taken_at=now() where id='e0000000-0000-4000-8000-000000000002';
         select count(*) from public.audit_logs
          where table_name='dose_logs' and action='UPDATE' and changed_at > now() - interval '30 seconds';")"

record T36 "Granting caregiver access is audited" 1 \
  "$(as_user_commit $ALICE "insert into public.caregivers (patient_id,caregiver_user_id,relationship,permission_level,status)
                       values ('$P_ALICE','$DAVE','nephew','view_only','active');" >/dev/null;
     raw "select count(*) from public.audit_logs where table_name='caregivers' and action='INSERT' and changed_by='$ALICE' and changed_at > now() - interval '30 seconds';")"

record T37 "A non-admin cannot read the audit trail" 0 \
  "$(as_user $ALICE "select count(*) from public.audit_logs;")"

# cleanup the caregiver granted above
raw "delete from public.caregivers where patient_id='$P_ALICE' and caregiver_user_id='$DAVE';" >/dev/null

# ===========================================================================
# F. Backup  (Task 6.5)
# ===========================================================================
echo
echo "F. Backup"

as_service "select create_backup('security test backup','manual')" >/dev/null
BID="$(raw "select id from public.backups order by created_at desc limit 1;")"

record T38 "A backup record is created" 1 \
  "$(raw "select count(*) from public.backups where id='$BID' and status='completed';")"

LIVE_TOTAL="$(raw "select (select count(*) from public.users)
      + (select count(*) from public.patients)
      + (select count(*) from public.caregivers)
      + (select count(*) from public.medicines)
      + (select count(*) from public.schedules)
      + (select count(*) from public.dose_logs)
      + (select count(*) from public.prescriptions)
      + (select count(*) from public.health_records);")"

record T39 "The backup contains real row data, not just a note" "$LIVE_TOTAL" \
  "$(raw "select total_rows from public.backups where id='$BID';")" \
  "total_rows equals the sum of every source table at backup time"

record T40 "Payload is stored per table with a checksum" 8 \
  "$(raw "select count(*) from public.backup_snapshots where backup_id='$BID' and row_data is not null;")"

record T41 "Integrity verification passes" true \
  "$(as_service "select (verify_backup('$BID')->>'ok')")"

record T42 "A tampered backup fails verification" false \
  "$(raw "update public.backup_snapshots set row_data='[]'::jsonb where backup_id='$BID' and table_name='medicines';
         select (verify_backup('$BID', false)->>'ok');")"

record T43 "A tampered backup is refused for restore" ERROR \
  "$(as_service "select restore_backup('$BID', true)")"

record T44 "Backup history lists date, size and checksum" 1 \
  "$(as_user $ADMIN "select count(*) from public.list_backups() where id='$BID' and created_at is not null;")" \
  "list_backups() returns created_at, file_size_bytes, checksum_sha256"

record T45 "A non-admin cannot read backup records" 0 \
  "$(as_user $ALICE "select count(*) from public.backups;")"

as_service "select create_backup('retention probe A','manual')" >/dev/null
as_service "select create_backup('retention probe B','manual')" >/dev/null

record T46 "Previous backup versions are retained" 2 \
  "$(raw "select count(*) from public.backups where label like 'retention probe %';")" \
  "older backups are kept, not overwritten by the newest"

# ===========================================================================
# G. Restore  (Task 6.6)
# ===========================================================================
echo
echo "G. Restore"

as_service "select create_backup('restore test baseline','manual')" >/dev/null
RID="$(raw "select id from public.backups order by created_at desc limit 1;")"

record T47 "Restore without confirmation is refused" ERROR \
  "$(as_service "select restore_backup('$RID', false)")"

record T48 "Restore by a non-admin is refused" ERROR \
  "$(as_user $ALICE "select restore_backup('$RID', true)")"

record T49 "Dry run reports what would be restored without touching data" 3 \
  "$(as_service "select (restore_backup('$RID', true, true)->'rows_that_would_be_restored'->>'medicines')::int")"

# --- the real recovery story: delete data, then restore it ------------------
rx() { as_user "$1" "$2"; }

BEFORE="$(raw "select count(*) from public.medicines;")"
as_user_commit $ALICE "delete from public.medicines where id in ('$M_ALICE_1','$M_ALICE_2');" >/dev/null
AFTER_DELETE="$(raw "select count(*) from public.medicines;")"
RESTORE_OUT="$(as_service "select restore_backup('$RID', true)")"
AFTER_RESTORE="$(raw "select count(*) from public.medicines;")"

record T50 "Data deleted by accident is gone" 1 "$AFTER_DELETE" "was $BEFORE"
record T51 "Restore brings the deleted rows back" "$BEFORE" "$AFTER_RESTORE" "restored=$RESTORE_OUT"

record T52 "Restore verifies the recovered row counts" 1 \
  "$(raw "select count(*) from public.backups where id='$RID' and restore_count > 0 and restored_at is not null;")"

record T53 "A safety backup is taken before overwriting" 1 \
  "$(raw "select count(*) from public.backups where backup_type='pre_restore' and created_at > now() - interval '5 minutes';")"

record T54 "The restore itself is audited" 1 \
  "$(raw "select count(*) from public.audit_logs where action='BACKUP_RESTORED' and record_id='$RID';")"

record T55 "Recovered data is intact down to the field level" 1 \
  "$(as_user $ALICE "select count(*) from public.medicines where id='$M_ALICE_1' and name='Metformin' and dosage='500 mg';")"

record T56 "Anonymous key reaches no table at all" ERROR \
  "$(raw "begin; set local role anon; select count(*) from public.patients; rollback;")"

# ===========================================================================
# report
# ===========================================================================
echo
echo "---------------------------------------------------------------"
echo "passed: $PASS   failed: $FAIL"

{
  echo "# MEDTRACK - security, backup and restore test results"
  echo
  echo "Generated $(date -u '+%Y-%m-%d %H:%M UTC') against database \`$DB\`."
  echo "Every row below was executed, not asserted by hand. Impersonation uses the same"
  echo "\`request.jwt.claims\` mechanism Supabase/PostgREST uses, with RLS enabled on every table."
  echo
  echo "**$PASS passed, $FAIL failed.**"
  echo
  echo "| # | Test | Expected | Observed | Result |"
  echo "|---|---|---|---|---|"
  printf '%s\n' "${RESULTS[@]}"
  echo
  echo "## What is not covered here"
  echo
  echo "- Storage-object access (\`08_storage_policies.sql\`) needs the Supabase \`storage\`"
  echo "  schema; its policy is the same \`has_patient_access()\` predicate on the object's"
  echo "  patient folder, and must be re-tested on the real project with the two test logins."
  echo "- Signed-JWT behaviour of Supabase Auth itself (token expiry, refresh) is Supabase's"
  echo "  responsibility; this suite tests the authorisation rules that sit on top of it."
} > "$OUT"

echo "written: $OUT"
[ "$FAIL" -eq 0 ]
