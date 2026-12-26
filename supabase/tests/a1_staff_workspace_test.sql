-- Test stub only. Never run on the real project.
-- Fix 11 A1: staff can read and save their own company snapshot, whatever RLS state the table started in.
\set ON_ERROR_STOP 1
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111a02','ops@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;
do $$ begin
  assert (select count(*) from public.tenant_workspace_state) = 1, 'A1: staff must read exactly its own company snapshot';
  assert (select count(*) from public.tenant_workspace_state where tenant_id = '22222222-2222-2222-2222-222222222222') = 0, 'A1: staff must not read another company';
end $$;
-- save (compare-and-swap: version must move by exactly one)
update public.tenant_workspace_state
   set payload = payload || '{"shipments":[{"id":"job-1"}]}'::jsonb, version = version + 1
 where tenant_id = '11111111-1111-1111-1111-111111111111';
do $$ begin
  assert (select payload -> 'shipments' -> 0 ->> 'id' from public.tenant_workspace_state) = 'job-1', 'A1: staff save must be stored';
end $$;
-- a stale save (old version) is refused
do $$ begin
  begin
    update public.tenant_workspace_state set payload = '{}'::jsonb, version = version where tenant_id = '11111111-1111-1111-1111-111111111111';
    raise exception 'A1: a stale save must be refused';
  exception when others then
    if sqlerrm not like 'workspace_stale%' then raise; end if;
  end;
end $$;
reset role;
\echo ok - A1 staff reads its own snapshot (1 row) and saves it; stale save refused
