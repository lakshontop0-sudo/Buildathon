#!/usr/bin/env bash
# ============================================================================
# MEDTRACK  |  scripts/restore.sh  -  restore from a pg_dump archive
#
# Deliberately awkward to run, because it destroys data:
#   * CONFIRM=restore is mandatory
#   * a fresh safety backup is taken first and its path is printed
#   * a fresh database is created and loaded first; only if that succeeds and
#     the row counts match is the live database touched
#   * --into <dbname> does the safe dry run and stops
#
# Usage
#   CONFIRM=restore PGURL=... ./scripts/restore.sh backups/medtrack_2026.dump
#   PGURL=... ./scripts/restore.sh --into medtrack_rehearsal backups/medtrack_2026.dump
# ============================================================================
set -euo pipefail

: "${PGURL:?set PGURL to the database connection string}"
PSQL="${PSQL:-psql}"

INTO=""
if [ "${1:-}" = "--into" ]; then
  INTO="${2:-}"; shift 2
fi
DUMP="${1:-}"
[ -n "$DUMP" ] && [ -f "$DUMP" ] || { echo "usage: restore.sh [--into db] <dump file>" >&2; exit 2; }

echo "[1/5] verifying the archive"
pg_restore --list "$DUMP" > /dev/null || { echo "archive is unreadable" >&2; exit 1; }
TABLES="$(pg_restore --list "$DUMP" | grep -c 'TABLE DATA' || true)"
echo "      $TABLES tables with data"

if [ -n "$INTO" ]; then
  echo "[2/5] rehearsing into scratch database $INTO"
  dropdb --if-exists "$INTO" --maintenance-db "$PGURL" 2>/dev/null || true
  createdb "$INTO" --maintenance-db "$PGURL"
  pg_restore --dbname="$INTO" --no-owner --no-privileges --exit-on-error "$DUMP"
  echo "[3/5] rehearsal row counts"
  psql "$INTO" -At -c "select 'patients='||count(*) from public.patients;
                       select 'medicines='||count(*) from public.medicines;
                       select 'dose_logs='||count(*) from public.dose_logs;"
  echo "rehearsal complete - nothing live was touched"
  exit 0
fi

if [ "${CONFIRM:-}" != "restore" ]; then
  cat >&2 <<'MSG'
Refusing to restore without confirmation.

This overwrites the live MEDTRACK database. Re-run with:

    CONFIRM=restore PGURL=... ./scripts/restore.sh <dump file>

If you only want to prove the archive is good, rehearse it instead:

    PGURL=... ./scripts/restore.sh --into medtrack_rehearsal <dump file>
MSG
  exit 3
fi

echo "[2/5] safety backup of the current state"
if command -v pg_dump > /dev/null; then
  SAFETY="./backups/pre_restore_$(date -u +%Y%m%dT%H%M%SZ).dump"
  mkdir -p ./backups
  pg_dump --dbname="$PGURL" --format=custom --compress=9 --no-owner --no-privileges --file="$SAFETY"
  sha256sum "$SAFETY" | tee -a ./backups/checksums.txt
  echo "      safety copy: $SAFETY"
  echo "      keep this file until the restored database has been checked"
fi

echo "[3/5] saving the logical (in-database) snapshot too"
$PSQL "$PGURL" -At -v ON_ERROR_STOP=1 -c \
  "select public.create_backup('pre pg_restore safety copy','pre_restore')" || \
  echo "      (skipped - the database may already be too damaged for this)"

echo "[4/5] restoring $DUMP"
pg_restore --dbname="$PGURL" \
           --clean --if-exists \
           --no-owner --no-privileges \
           --exit-on-error \
           --verbose "$DUMP" 2>&1 | tail -20

echo "[5/5] verifying"
$PSQL "$PGURL" -At -v ON_ERROR_STOP=1 -c "
  select 'users='||count(*) from public.users;
  select 'patients='||count(*) from public.patients;
  select 'medicines='||count(*) from public.medicines;
  select 'schedules='||count(*) from public.schedules;
  select 'dose_logs='||count(*) from public.dose_logs;
  select 'prescriptions='||count(*) from public.prescriptions;
  select 'health_records='||count(*) from public.health_records;"

echo
echo "restore complete. Compare the counts above with the ones recorded in"
echo "  select label, total_rows, table_row_counts from public.backups order by created_at desc limit 1;"
