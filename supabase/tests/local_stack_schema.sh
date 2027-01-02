#!/usr/bin/env bash
# Test only. Never run on the real project.
#
# Fix 14 (T2-T6, S14). Puts a live-shaped copy of the database on a THROWAWAY local Supabase (`supabase start`), so the
# whole app can be clicked through against the real Auth, API, Storage and Edge runtime with made-up data.
# It runs as `postgres`, the same role as the SQL editor, so it also proves Utsav's files run there.
#
# Usage:
#   supabase/tests/local_stack_schema.sh live    # what is live today (up to fix 12): shows what works BEFORE Utsav's SQL
#   supabase/tests/local_stack_schema.sh all     # then fix 13, fix 14 and fix 16 on top, each as one transaction, twice
# LOCAL_DB_URL defaults to the Supabase CLI address. Anything that is not on this computer is refused.
set -euo pipefail
WHAT="${1:-all}"
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
URL="${LOCAL_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$URL" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "Refused: this script only runs on a database on this computer." >&2; exit 2;; esac
export PGOPTIONS="-c client_min_messages=warning"
P=(psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mig_dir="$ROOT/supabase/migrations")
has_live="$("${P[@]}" -At -c "select to_regclass('public.tenant_workspace_state') is not null")"
if [ "$has_live" = "f" ]; then
  "${P[@]}" -c "create type public.user_role as enum ('super_admin','operations','finance','sales','documentation','customer','agent')"
  # the stand-ins for auth and storage are left out: the local Supabase has the real ones
  sed '/^-- ── roles ─/,/^-- ── public base tables/d' "$HERE/base_stub.sql" | "${P[@]}" -f - >/dev/null; echo "base tables"
  "${P[@]}" -f "$HERE/live_mirror.sql" >/dev/null; echo "live mirror"
  for f in "$ROOT"/supabase/migrations/*.sql; do
    [[ "$(basename "$f")" > "20261228000000" ]] && continue
    "${P[@]}" -1 -f "$f" >/dev/null; echo "applied $(basename "$f")"
  done
fi
if [ "$WHAT" = "all" ]; then
  # Fix 16: and every later migration (20270102000001_fix16.sql)
  for pass in 1 2; do for f in "$ROOT"/supabase/migrations/20261228*.sql "$ROOT"/supabase/migrations/2027*.sql; do
    "${P[@]}" -1 -f "$f" >/dev/null; echo "applied $(basename "$f") (pass $pass)"
  done; done
fi
"${P[@]}" -c "notify pgrst, 'reload schema'"
echo "OK ($WHAT)"
