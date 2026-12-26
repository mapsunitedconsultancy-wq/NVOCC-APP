#!/usr/bin/env bash
# Test only. Never run on the real project.
#
# Fix 11 (Part 0.2). Applies supabase/tests/base_stub.sql, then EVERY migration in supabase/migrations in name order,
# then every migration AGAIN in name order, then the SQL test files in supabase/tests (*_test.sql and customer_scope.sql).
# Exits non-zero on the first error.
#
# Usage:
#   supabase/tests/run_migrations_twice.sh off   # tenant_workspace_state starts with row-level security OFF (no policies)
#   supabase/tests/run_migrations_twice.sh on    # ... starts with RLS ON plus one permissive policy (like a hand-made project)
#
# With DATABASE_URL set, it uses that (throwaway!) database. Without it, it starts its own temporary Postgres cluster
# (needs the postgres server binaries, e.g. /usr/lib/postgresql/16/bin) and removes it afterwards.
set -euo pipefail

MODE="${1:-off}"
case "$MODE" in off|on) ;; *) echo "usage: $0 off|on" >&2; exit 2;; esac

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
MIG_DIR="${MIG_DIR:-$ROOT/supabase/migrations}"

CLEANUP=""
if [ -z "${DATABASE_URL:-}" ]; then
  PGBIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)"
  if [ -z "$PGBIN" ] || [ ! -x "$PGBIN/initdb" ]; then
    echo "No DATABASE_URL and no local Postgres server binaries found." >&2
    exit 3
  fi
  WORK="$(mktemp -d)"
  chmod 0777 "$WORK"
  AS=""
  if [ "$(id -u)" = "0" ]; then AS="runuser -u postgres --"; fi
  $AS "$PGBIN/initdb" -D "$WORK/data" -U postgres -A trust >/dev/null
  PORT=$(( 55000 + RANDOM % 1000 ))
  $AS "$PGBIN/pg_ctl" -D "$WORK/data" -l "$WORK/log" -o "-k $WORK -p $PORT -c listen_addresses=''" -w start >/dev/null
  CLEANUP="$AS $PGBIN/pg_ctl -D $WORK/data -m immediate stop"
  trap 'eval "$CLEANUP" >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT
  DATABASE_URL="postgresql://postgres@/postgres?host=$WORK&port=$PORT"
fi

export PGOPTIONS="-c client_min_messages=warning"
PSQL=(psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -v mig_dir="$MIG_DIR")

run_file() {
  local f="$1"
  echo "  apply $(basename "$f")"
  "${PSQL[@]}" -f "$f" >/dev/null
}

echo "== base stub"
run_file "$HERE/base_stub.sql"

if [ "$MODE" = "on" ]; then
  echo "== tenant_workspace_state: RLS ON + one permissive policy (before migrations)"
  "${PSQL[@]}" -c "alter table public.tenant_workspace_state enable row level security;
    drop policy if exists handmade_all on public.tenant_workspace_state;
    create policy handmade_all on public.tenant_workspace_state as permissive for all to authenticated using (true) with check (true);" >/dev/null
else
  echo "== tenant_workspace_state: RLS OFF, no policies (before migrations)"
fi

for pass in 1 2; do
  echo "== migrations, pass $pass"
  for f in $(ls "$MIG_DIR"/*.sql | sort); do
    run_file "$f"
  done
done

echo "== fixtures"
run_file "$HERE/fixtures.sql"

FAILED_TESTS=0
for t in $(ls "$HERE"/*_test.sql 2>/dev/null | sort) "$HERE/customer_scope.sql"; do
  [ -f "$t" ] || continue
  echo "== test $(basename "$t")"
  if [ -n "${KEEP_GOING:-}" ]; then
    # KEEP_GOING=1: run every test even after a failure (used to show which tests fail on the old SQL)
    "${PSQL[@]}" -f "$t" || { FAILED_TESTS=$((FAILED_TESTS + 1)); echo "not ok - $(basename "$t")"; }
  else
    "${PSQL[@]}" -f "$t"
  fi
done
if [ "$FAILED_TESTS" -gt 0 ]; then
  echo "$FAILED_TESTS test file(s) failed (mode: RLS $MODE at start)"
  exit 1
fi

if [ -n "${EXTRA_SQL:-}" ]; then
  echo "== extra $(basename "$EXTRA_SQL")"
  "${PSQL[@]}" -f "$EXTRA_SQL"
fi

echo "ALL OK (mode: RLS $MODE at start)"
