#!/bin/bash
# Test only. Never run on the real project.
# Fix 11 A3: applies base_stub.sql + every migration once and dumps policies, RLS flags, functions, triggers, columns
# and constraints; applies every migration again and dumps again; the two must be identical.
# Usage: supabase/tests/check_one_run_equals_two.sh off|on
set -e
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PGBIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"
WORK=$(mktemp -d); chmod 0777 $WORK
runuser -u postgres -- $PGBIN/initdb -D $WORK/data -U postgres -A trust >/dev/null
PORT=$(( 56000 + RANDOM % 900 ))
runuser -u postgres -- $PGBIN/pg_ctl -D $WORK/data -l $WORK/log -o "-k $WORK -p $PORT -c listen_addresses=''" -w start >/dev/null
trap "runuser -u postgres -- $PGBIN/pg_ctl -D $WORK/data -m immediate stop >/dev/null 2>&1; rm -rf $WORK" EXIT
URL="postgresql://postgres@/postgres?host=$WORK&port=$PORT"
export PGOPTIONS="-c client_min_messages=warning"
P="psql $URL -X -q -v ON_ERROR_STOP=1"
$P -f $ROOT/supabase/tests/base_stub.sql >/dev/null
[ "$1" = on ] && $P -c "alter table public.tenant_workspace_state enable row level security; create policy handmade_all on public.tenant_workspace_state as permissive for all to authenticated using (true) with check (true);" >/dev/null
dump() {
  $P -At -c "select 'POL', schemaname, tablename, policyname, permissive, cmd, roles::text, coalesce(qual,''), coalesce(with_check,'') from pg_policies order by 2,3,4;
             select 'RLS', relname, relrowsecurity from pg_class where relnamespace in ('public'::regnamespace,'storage'::regnamespace) and relkind='r' order by 2;
             select 'FN', p.proname, md5(pg_get_functiondef(p.oid)) from pg_proc p where p.pronamespace='public'::regnamespace order by 2,3;
             select 'TRG', tgrelid::regclass::text, tgname from pg_trigger where not tgisinternal order by 2,3;
             select 'COL', table_name, column_name, data_type, coalesce(column_default,'') from information_schema.columns where table_schema='public' order by 2,3;
             select 'CON', conrelid::regclass::text, conname, convalidated from pg_constraint where connamespace='public'::regnamespace order by 2,3;"
}
for f in $(ls $ROOT/supabase/migrations/*.sql | sort); do $P -v mig_dir=$ROOT/supabase/migrations -f $f >/dev/null; done
dump > $WORK/once.txt
for f in $(ls $ROOT/supabase/migrations/*.sql | sort); do $P -v mig_dir=$ROOT/supabase/migrations -f $f >/dev/null; done
dump > $WORK/twice.txt
if diff $WORK/once.txt $WORK/twice.txt > $WORK/d.txt; then echo "IDEMPOTENT ($1): state after 1 run == after 2 runs ($(wc -l < $WORK/once.txt) facts)"; else echo "DIFF ($1):"; cat $WORK/d.txt; exit 1; fi
