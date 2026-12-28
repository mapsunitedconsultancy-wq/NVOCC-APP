-- Test stub only. Never run on the real project.
-- Fix 11 A2: round8c run a THIRD time keeps the own-company rule permissive on users / tenants; staff still read them.
-- Fix 12 S3: parties is one of the 35 tables the app never uses; it stays LOCKED (restrictive rule only) after a re-run.
\set ON_ERROR_STOP 1
reset role;
\set r8c :mig_dir /20261215000001_round8c_company_isolation_rls.sql
\i :r8c
-- Fix 14: re-running an OLD file replaces functions that a NEWER file had improved (here current_company_ids, which
-- fix 14 taught to ignore a removed login). Running the later files again is what a person must do after re-running an
-- older one, so the test does it too; otherwise every test after this one would quietly run on the old function.
\set fix14mig :mig_dir /20261228000002_fix14_sync.sql
\i :fix14mig
do $$ begin
  assert not exists (
    select 1 from pg_policies p where p.schemaname = 'public' and p.tablename in ('users', 'tenants')
       and not exists (select 1 from pg_policies o where o.schemaname = 'public' and o.tablename = p.tablename and o.permissive = 'PERMISSIVE')
  ), 'A2: users / tenants must each keep a permissive rule';
end $$;
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111a02','ops@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;
do $$ begin
  assert (select count(*) from public.users) = 3, 'A2: staff of A must see its 3 users rows';
  assert (select count(*) from public.tenants) = 1, 'A2: staff of A must see its own tenants row';
  assert (select count(*) from public.parties) = 0, 'Fix 12 S3: a re-run of round8c must not open parties again';
  assert not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'parties' and permissive = 'PERMISSIVE'), 'Fix 12 S3: parties keeps no permissive rule';
end $$;
reset role;
\echo ok - A2 round8c run 3 times: staff of A sees 3 users, 1 tenant (nothing of company B); parties stays locked
