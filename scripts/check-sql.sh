#!/usr/bin/env bash
#
# Runs every SQL example under examples/sql/ against a real PostgreSQL server:
#   * each file gets a fresh, empty database, which is dropped afterwards
#   * examples/sql/_checks.sql is loaded first; it defines check_that(),
#     check_fails() and plan_uses(), which the examples use to prove their claims
#   * psql stops at the first error (ON_ERROR_STOP), so any failed claim fails the check
#
# Connection comes from the usual libpq variables (PGHOST, PGPORT, PGUSER,
# PGPASSWORD). To run it locally:
#
#   docker run -d --rm --name pg -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:18
#   PGHOST=localhost PGUSER=postgres PGPASSWORD=postgres npm run check:sql
#
# Without psql or a reachable server the check is skipped, like shellcheck;
# CI sets REQUIRE_ALL_TOOLS=1, so there it fails instead.
#
set -euo pipefail

cd "$(dirname -- "$0")/.."

readonly ROOT=examples/sql
# Only warnings and errors: NOTICEs ("does not exist, skipping") are noise here.
export PGOPTIONS='-c client_min_messages=warning'

skip_or_fail() {
  if [[ "${REQUIRE_ALL_TOOLS:-}" == 1 ]]; then
    echo "  MISSING    $1" >&2
    exit 1
  fi
  echo "  skipped    $1"
  exit 0
}

command -v psql >/dev/null 2>&1 || skip_or_fail "psql not installed"
psql -X -q -d postgres -c 'select 1' >/dev/null 2>&1 ||
  skip_or_fail "no PostgreSQL server reachable (set PGHOST/PGPORT/PGUSER/PGPASSWORD)"

mapfile -t examples < <(find "$ROOT" -name '*.sql' ! -name '_*' | sort)
if (( ${#examples[@]} == 0 )); then
  echo "no SQL examples found under $ROOT" >&2
  exit 1
fi

failed=0
for file in "${examples[@]}"; do
  db="check_$(basename "$file" .sql | tr -c 'a-z0-9\n' '_')"
  psql -X -q -d postgres -c "drop database if exists $db" -c "create database $db" >/dev/null
  if output=$(psql -X -q -v ON_ERROR_STOP=1 -d "$db" -o /dev/null -f "$ROOT/_checks.sql" -f "$file" 2>&1); then
    echo "  ok         $file"
  else
    echo "  FAILED     $file" >&2
    printf '%s\n' "$output" | sed 's/^/    | /' >&2
    failed=1
  fi
  psql -X -q -d postgres -c "drop database if exists $db with (force)" >/dev/null
done

if (( failed )); then
  echo "SQL checks FAILED" >&2
  exit 1
fi
echo "SQL checks passed"
