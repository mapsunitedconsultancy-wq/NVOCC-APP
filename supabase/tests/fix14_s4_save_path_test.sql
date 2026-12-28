-- Test only. Never run on the real project.
-- Fix 14 S4: the SERVER half of the save path, on the real trigger and the real policies.
--   * tenant_workspace_state: the version compare-and-swap (trg_workspace_state_version_guard)
--   * who may save a company's snapshot: own company only, never a customer login, never anon
--   * tenant_audit_events: insert-only, own company only, one row per (tenant_id, event_id)
-- The browser half is proven in src/lib/fix14-s4.test.ts against the same rules.
\set ON_ERROR_STOP 1
-- Everything below runs inside one transaction that is rolled back at the end, so this test leaves the database
-- exactly as it found it (the change history is insert-only, so rows it adds could not be cleaned up otherwise).
begin;
reset role;

-- ───────────────────────────────────────────────────────────────────────────────────────────────
-- 1. The version check: a save is accepted only when it is based on the version now stored.
-- ───────────────────────────────────────────────────────────────────────────────────────────────
do $$ begin perform set_config('request.jwt.claims', public.test_claims(
  '11111111-1111-1111-1111-111111111a02','ops@a.test',
  '{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;

do $$
declare
  v bigint;
  n int;
  stamp_before timestamptz;
  refused boolean;
begin
  select version, updated_at into v, stamp_before
    from public.tenant_workspace_state where tenant_id = '11111111-1111-1111-1111-111111111111';
  assert v is not null, 'S4: company A has a saved copy to start from';

  -- (a) the normal save: version = the stored version + 1, and only for the row at that version
  update public.tenant_workspace_state
     set payload = '{"shipments":[{"id":"MT-260001"}],"invoices":[]}'::jsonb, version = v + 1
   where tenant_id = '11111111-1111-1111-1111-111111111111' and version = v;
  get diagnostics n = row_count;
  assert n = 1, 'S4a: a save based on the stored version is accepted';
  assert (select version from public.tenant_workspace_state where tenant_id = '11111111-1111-1111-1111-111111111111') = v + 1,
    'S4a: the version moved up by exactly one';
  assert (select updated_at from public.tenant_workspace_state where tenant_id = '11111111-1111-1111-1111-111111111111') >= stamp_before,
    'S4a: the server stamps the time itself';
  assert (select payload -> 'shipments' -> 0 ->> 'id' from public.tenant_workspace_state
            where tenant_id = '11111111-1111-1111-1111-111111111111') = 'MT-260001',
    'S4a: reading it back gives exactly what was sent';

  -- (b) a second tab still holding the OLD version: the row at that version is gone, so nothing is written
  update public.tenant_workspace_state
     set payload = '{"shipments":[],"invoices":[{"id":"LOST"}]}'::jsonb, version = v + 1
   where tenant_id = '11111111-1111-1111-1111-111111111111' and version = v;
  get diagnostics n = row_count;
  assert n = 0, 'S4b: a save based on an older version writes nothing (the app then reloads and merges)';
  assert (select payload -> 'invoices' -> 0 ->> 'id' from public.tenant_workspace_state
            where tenant_id = '11111111-1111-1111-1111-111111111111') is null,
    'S4b: the newer work was not overwritten by the older copy';

  -- (c) a version that does not move forward is refused by the trigger, with a sentence written for a person
  refused := false;
  begin
    update public.tenant_workspace_state set payload = '{}'::jsonb, version = v + 1
     where tenant_id = '11111111-1111-1111-1111-111111111111';
  exception when others then
    refused := position('workspace_stale' in sqlerrm) > 0;
  end;
  assert refused, 'S4c: re-sending the same version is refused as workspace_stale';

  refused := false;
  begin
    update public.tenant_workspace_state set payload = '{}'::jsonb, version = v + 9
     where tenant_id = '11111111-1111-1111-1111-111111111111';
  exception when others then
    refused := position('workspace_stale' in sqlerrm) > 0;
  end;
  assert refused, 'S4c: skipping versions is refused too (no silent jump)';

  -- (d) a browser cannot quietly leave the version alone
  refused := false;
  begin
    update public.tenant_workspace_state set payload = '{"sneaky":true}'::jsonb
     where tenant_id = '11111111-1111-1111-1111-111111111111';
  exception when others then
    refused := position('workspace_stale' in sqlerrm) > 0;
  end;
  assert refused, 'S4d: a save that does not raise the version is refused';
end $$;

-- ───────────────────────────────────────────────────────────────────────────────────────────────
-- 2. Whose snapshot a login may save.
-- ───────────────────────────────────────────────────────────────────────────────────────────────
do $$
declare n int; refused boolean := false; vb bigint;
begin
  select version into vb from public.tenant_workspace_state where tenant_id = '22222222-2222-2222-2222-222222222222';
  -- staff of A cannot see or change company B's saved copy
  assert (select count(*) from public.tenant_workspace_state) = 1, 'S4e: staff of A see only their own company''s copy';
  update public.tenant_workspace_state set payload = '{"hack":true}'::jsonb, version = coalesce(vb, 1) + 1
   where tenant_id = '22222222-2222-2222-2222-222222222222';
  get diagnostics n = row_count;
  assert n = 0, 'S4e: staff of A cannot change company B''s saved copy';
  begin
    insert into public.tenant_workspace_state (tenant_id, payload)
    values ('33333333-3333-3333-3333-333333333333', '{"hack":true}'::jsonb);
  exception when others then refused := true; end;
  assert refused, 'S4e: staff of A cannot create a saved copy for another company';
end $$;

reset role;
do $$ begin
  assert (select payload ->> 'hack' from public.tenant_workspace_state
            where tenant_id = '22222222-2222-2222-2222-222222222222') is null,
    'S4e: company B''s copy really is untouched';
end $$;

-- a Customer login may never write a company snapshot (fix 10), and sees nothing of the staff copy
do $$ begin perform set_config('request.jwt.claims', public.test_claims(
  '11111111-1111-1111-1111-111111111ac1','cust@a.test',
  '{"tenantId":"11111111-1111-1111-1111-111111111111","role":"customer"}'), false); end $$;
set role authenticated;
do $$
declare n int; refused boolean := false;
begin
  update public.tenant_workspace_state set payload = '{"customer":"was here"}'::jsonb, version = 99
   where tenant_id = '11111111-1111-1111-1111-111111111111';
  get diagnostics n = row_count;
  assert n = 0, 'S4: a customer login cannot change the company''s saved copy';
  begin
    insert into public.tenant_workspace_state (tenant_id, payload)
    values ('11111111-1111-1111-1111-1111111111c9', '{}'::jsonb);
  exception when others then refused := true; end;
  assert refused, 'S4: a customer login cannot create a saved copy';
end $$;

-- a signed-out visitor can neither read nor write
reset role;
do $$ begin perform set_config('request.jwt.claims', null, false); end $$;
set role anon;
do $$
declare n int; refused boolean := false;
begin
  assert (select count(*) from public.tenant_workspace_state) = 0, 'S4: a signed-out visitor reads no company data';
  begin
    insert into public.tenant_workspace_state (tenant_id, payload)
    values ('11111111-1111-1111-1111-111111111111', '{}'::jsonb);
  exception when others then refused := true; end;
  assert refused, 'S4: a signed-out visitor cannot write company data';
  update public.tenant_workspace_state set payload = '{}'::jsonb where true;
  get diagnostics n = row_count;
  assert n = 0, 'S4: a signed-out visitor changes nothing';
end $$;

-- ───────────────────────────────────────────────────────────────────────────────────────────────
-- 3. The change history: insert-only, own company only, one row per event id.
-- ───────────────────────────────────────────────────────────────────────────────────────────────
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_claims(
  '11111111-1111-1111-1111-111111111a02','ops@a.test',
  '{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;

do $$
declare n int; refused boolean := false;
begin
  insert into public.tenant_audit_events (tenant_id, event_id, action, module, entity_id, details)
  values ('11111111-1111-1111-1111-111111111111', 's4-refused-1', 'Save refused by the server', 'Data Safety',
          '11111111-1111-1111-1111-111111111111', 'The database refused the save: your sign-in is not allowed to save.');
  get diagnostics n = row_count;
  assert n = 1, 'S4d: a "save refused" note can be written to the change history';

  -- the retry of the same note keeps exactly one row
  begin
    insert into public.tenant_audit_events (tenant_id, event_id, action, module)
    values ('11111111-1111-1111-1111-111111111111', 's4-refused-1', 'Save refused by the server', 'Data Safety')
    on conflict (tenant_id, event_id) do nothing;
  exception when others then refused := true; end;
  assert not refused, 'S4d: re-sending a history row is accepted and ignored, never an error the app must handle';
  assert (select count(*) from public.tenant_audit_events where event_id = 's4-refused-1') = 1,
    'S4d: re-sending the same history row keeps exactly one copy';

  -- it cannot be edited or removed afterwards
  refused := false;
  begin
    update public.tenant_audit_events set details = 'changed' where event_id = 's4-refused-1';
  exception when others then refused := true; end;
  assert refused, 'S4d: a history row cannot be changed';
  refused := false;
  begin
    delete from public.tenant_audit_events where event_id = 's4-refused-1';
  exception when others then refused := true; end;
  assert refused, 'S4d: a history row cannot be deleted';

  -- and never written into another company
  refused := false;
  begin
    insert into public.tenant_audit_events (tenant_id, event_id, action)
    values ('22222222-2222-2222-2222-222222222222', 's4-cross-1', 'Save refused by the server');
  exception when others then refused := true; end;
  assert refused, 'S4d: a history row cannot be written into another company';
end $$;

reset role;
rollback;
\echo 'ok - Fix 14 S4 save path: version check, company scope, customer and anon blocked, history insert-only'
