-- Test only. Never run on the real project.
-- Fix 12 T2: with the live hand-made "true" rules in place, staff of A still read and save A's snapshot, a customer of
-- A gets 0 rows, and nobody reads another company's snapshot.
\set ON_ERROR_STOP 1
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111111','owner@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"super_admin"}'), false); end $$;
set role authenticated;
do $$ declare n int; begin
  assert (select count(*) from public.tenant_workspace_state) = 1, 'T2: staff of A reads exactly its own snapshot';
  update public.tenant_workspace_state set payload = payload || '{"t2":true}'::jsonb, version = version + 1
   where tenant_id = '11111111-1111-1111-1111-111111111111';
  get diagnostics n = row_count;
  assert n = 1, 'T2: staff of A saves its snapshot';
  update public.tenant_workspace_state set payload = '{}'::jsonb, version = version + 1 where tenant_id <> '11111111-1111-1111-1111-111111111111';
  get diagnostics n = row_count;
  assert n = 0, 'T2: staff of A cannot change another company''s snapshot';
end $$;
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111ac1','cust@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"customer"}'), false); end $$;
set role authenticated;
do $$ begin
  assert (select count(*) from public.tenant_workspace_state) = 0, 'T2: a customer of A reads 0 snapshot rows';
end $$;
reset role;
\echo ok - T2 staff of A reads and saves its snapshot; customer of A reads 0 rows
