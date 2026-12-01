#!/usr/bin/env bash
# ============================================================================
# MEDTRACK  |  scripts/setup_local.sh
# Builds a local PostgreSQL database that behaves like the Supabase project,
# so the schema, the RLS policies and the whole test suite can be exercised
# without touching production.
#
#   ./scripts/setup_local.sh                 # schema only
#   ./scripts/setup_local.sh --seed          # schema + fictional demo data
#   MEDTRACK_DB=medtrack_ci ./scripts/setup_local.sh --seed --reset
# ============================================================================
set -euo pipefail

DB="${MEDTRACK_DB:-medtrack_dev}"
PSQL="${MEDTRACK_PSQL:-sudo -u postgres psql}"
CREATEDB="${MEDTRACK_CREATEDB:-sudo -u postgres createdb}"
DROPDB="${MEDTRACK_DROPDB:-sudo -u postgres dropdb}"
SEED=0
RESET=0

for arg in "$@"; do
  case "$arg" in
    --seed)  SEED=1 ;;
    --reset) RESET=1 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

cd "$(dirname "$0")/.."

if [ "$RESET" = "1" ]; then
  echo "dropping $DB"
  $DROPDB --if-exists "$DB"
fi

$CREATEDB "$DB" 2>/dev/null || echo "database $DB already exists, reusing"

echo "creating extensions and roles (local auth shim)"
$PSQL -q -v ON_ERROR_STOP=1 -d "$DB" -f sql/00_extensions.sql
$PSQL -q -v ON_ERROR_STOP=1 -d "$DB" -f sql/01_auth_shim.sql

echo "creating tables"
for f in sql/02_schema.sql sql/03_indexes.sql; do
  echo "  $f"
  $PSQL -q -v ON_ERROR_STOP=1 -d "$DB" -f "$f"
done

echo "installing functions, triggers, backup and restore engine"
$PSQL -q -v ON_ERROR_STOP=1 -d "$DB" -f sql/04_functions.sql

echo "enabling row level security"
$PSQL -q -v ON_ERROR_STOP=1 -d "$DB" -f sql/05_rls_policies.sql

echo "applying grants"
$PSQL -q -v ON_ERROR_STOP=1 -d "$DB" -f sql/06_grants.sql

if [ "$SEED" = "1" ]; then
  echo "loading fictional demo data (NOT for production)"
  $PSQL -q -v ON_ERROR_STOP=1 -d "$DB" -f sql/07_seed_fictional.sql
fi

echo
echo "ready: $DB"
echo "  Supabase: run sql/00-07 in the SQL editor, then sql/08 for storage."
echo "  Local:    MEDTRACK_DB=$DB ./tests/run_security_tests.sh"
