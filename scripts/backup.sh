#!/usr/bin/env bash
# ============================================================================
# MEDTRACK  |  scripts/backup.sh  -  file-level backup (disaster recovery)
#
# Two tiers of backup exist in MEDTRACK:
#
#   logical_snapshot  db function public.create_backup()
#                     rows stored as JSONB inside the database.
#                     Restored in-app by an admin, no shell access needed.
#                     Good for "someone deleted a patient an hour ago".
#
#   pg_dump           this script.
#                     A compressed archive of the whole database on disk.
#                     Good for "the project itself is gone".
#
# Both record their metadata in public.backups, so one history screen shows
# everything: when, by whom, size, checksum, row counts.
#
# Usage
#   PGURL='postgresql://user:pass@host:5432/postgres' ./scripts/backup.sh
#   BACKUP_DIR=/var/backups/medtrack KEEP=30 ./scripts/backup.sh --logical
# ============================================================================
set -euo pipefail

: "${PGURL:?set PGURL to the database connection string}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP="${KEEP:-30}"
LABEL="${LABEL:-scheduled}"
PSQL="${PSQL:-psql}"

DO_LOGICAL=0
for arg in "$@"; do
  case "$arg" in
    --logical) DO_LOGICAL=1 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$BACKUP_DIR/medtrack_${STAMP}.dump"

echo "[1/6] dumping database -> $FILE"
pg_dump --dbname="$PGURL" \
        --format=custom \
        --compress=9 \
        --no-owner \
        --no-privileges \
        --file="$FILE"

# --- integrity of the archive itself ---------------------------------------
echo "[2/6] checking the archive is readable"
if ! pg_restore --list "$FILE" > /dev/null; then
  echo "backup FAILED: archive is unreadable" >&2
  rm -f "$FILE"
  exit 1
fi

TABLES_IN_ARCHIVE="$(pg_restore --list "$FILE" | grep -c 'TABLE DATA' || true)"
if [ "$TABLES_IN_ARCHIVE" -lt 8 ]; then
  echo "backup FAILED: expected at least 8 tables with data, found $TABLES_IN_ARCHIVE" >&2
  exit 1
fi

echo "[3/6] checksum"
SHA="$(sha256sum "$FILE" | awk '{print $1}')"
SIZE="$(stat -c%s "$FILE")"
echo "      sha256=$SHA size=${SIZE}B tables=$TABLES_IN_ARCHIVE"
echo "$SHA  $(basename "$FILE")" >> "$BACKUP_DIR/checksums.txt"

# --- record it in the backup history --------------------------------------
echo "[4/6] recording metadata in public.backups"
BACKUP_ID="$("$PSQL" "$PGURL" -At -v ON_ERROR_STOP=1 \
  -v path="$FILE" -v sha="$SHA" -v size="$SIZE" -v label="$LABEL" <<'SQL'
with ins as (
  insert into public.backups
    (label, backup_type, status, engine, storage_path, file_size_bytes,
     checksum_sha256, completed_at)
  values
    (:'label', 'scheduled', 'completed', 'pg_dump', :'path', :'size'::bigint, :'sha', now())
  returning id
)
select id from ins;
SQL
)"
echo "      backup id: $BACKUP_ID"

# --- row counts, so a restore can be verified afterwards ------------------
COUNTS="$("$PSQL" "$PGURL" -At -v ON_ERROR_STOP=1 <<'SQL'
select jsonb_build_object(
  'users',          (select count(*) from public.users),
  'patients',       (select count(*) from public.patients),
  'caregivers',     (select count(*) from public.caregivers),
  'medicines',      (select count(*) from public.medicines),
  'schedules',      (select count(*) from public.schedules),
  'dose_logs',      (select count(*) from public.dose_logs),
  'prescriptions',  (select count(*) from public.prescriptions),
  'health_records', (select count(*) from public.health_records)
);
SQL
)"
TOTAL="$("$PSQL" "$PGURL" -At -v ON_ERROR_STOP=1 -c \
  "select coalesce(sum((value)::int),0) from jsonb_each_text('$COUNTS'::jsonb);")"

"$PSQL" "$PGURL" -At -v ON_ERROR_STOP=1 -c \
  "update public.backups
      set table_row_counts = jsonb_build_object('tables_in_archive', $TABLES_IN_ARCHIVE) || '$COUNTS'::jsonb,
          total_rows = $TOTAL
    where id = '$BACKUP_ID';" > /dev/null

echo "      rows captured: $TOTAL"

# --- optional in-database snapshot as well --------------------------------
if [ "$DO_LOGICAL" = "1" ]; then
  echo "[5/6] also taking an in-database logical snapshot"
  "$PSQL" "$PGURL" -At -v ON_ERROR_STOP=1 -c \
    "select public.create_backup('$LABEL (logical)', 'scheduled');"
else
  echo "[5/6] skipping logical snapshot (use --logical to include it)"
fi

# --- retention ------------------------------------------------------------
echo "[6/6] keeping the newest $KEEP archives"
ls -1t "$BACKUP_DIR"/medtrack_*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do
  echo "      removing expired archive $(basename "$old")"
  rm -f "$old"
done

echo
echo "backup complete: $FILE"
