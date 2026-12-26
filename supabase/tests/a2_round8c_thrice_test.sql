-- Test stub only. Never run on the real project.
-- Fix 11 A2: round8c run a THIRD time keeps the own-company rule permissive; staff still read users / tenants / parties.
\set ON_ERROR_STOP 1
reset role;
\set r8c :mig_dir /20261215000001_round8c_company_isolation_rls.sql
\i :r8c
do $$ begin
  assert not exists (
    select 1 from pg_policies p where p.schemaname = 'public' and p.tablename in ('users', 'tenants', 'parties')
       and not exists (select 1 from pg_policies o where o.schemaname = 'public' and o.tablename = p.tablename and o.permissive = 'PERMISSIVE')
  ), 'A2: users / tenants / parties must each keep a permissive rule';
end $$;
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111a02','ops@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;
do $$ begin
  assert (select count(*) from public.users) = 3, 'A2: staff of A must see its 3 users rows';
  assert (select count(*) from public.tenants) = 1, 'A2: staff of A must see its own tenants row';
  assert (select count(*) from public.parties) = 1, 'A2: staff of A must see its own party';
end $$;
reset role;
\echo ok - A2 round8c run 3 times: staff of A sees 3 users, 1 tenant, 1 party (nothing of company B)
