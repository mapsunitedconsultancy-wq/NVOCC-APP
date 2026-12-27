-- Test stub only. Never run on the real project.
-- Fix 11 B6: the save check refuses a NEW invoice that reuses a stored number; accepts /DN/ and /PF/ series.
\set ON_ERROR_STOP 1
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111a02','ops@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;
update public.tenant_workspace_state
   set payload = jsonb_set(payload, '{invoices}', '[{"id":"u-1","invoiceNumber":"TA/26-27/0001","invoiceType":"Tax Invoice"},
                                                     {"id":"u-2","invoiceNumber":"TA/26-27/DN/0001","invoiceType":"Debit Note"},
                                                     {"id":"u-3","invoiceNumber":"TA/26-27/PF/0001","invoiceType":"Proforma"}]'::jsonb),
       version = version + 1
 where tenant_id = '11111111-1111-1111-1111-111111111111';
do $$ begin
  begin
    update public.tenant_workspace_state
       set payload = jsonb_set(payload, '{invoices}', (payload -> 'invoices') || '[{"id":"u-9","invoiceNumber":"TA/26-27/0001","invoiceType":"Tax Invoice"}]'::jsonb),
           version = version + 1
     where tenant_id = '11111111-1111-1111-1111-111111111111';
    raise exception 'B6: a new invoice reusing a stored number must be refused';
  exception when check_violation then
    if sqlerrm not like '%already used%' then raise; end if;
  end;
  begin
    update public.tenant_workspace_state
       set payload = jsonb_set(payload, '{invoices}', (payload -> 'invoices') || '[{"id":"u-8","invoiceNumber":"MT-1/26-27/0002","invoiceType":"Tax Invoice"}]'::jsonb),
           version = version + 1
     where tenant_id = '11111111-1111-1111-1111-111111111111';
    raise exception 'B6: prefix MT-1 must be refused';
  exception when check_violation then null;
  end;
end $$;
-- an unchanged stored invoice never blocks a save
update public.tenant_workspace_state set payload = payload || '{"note":"x"}'::jsonb, version = version + 1
 where tenant_id = '11111111-1111-1111-1111-111111111111';
reset role;
\echo ok - B6 new invoice reusing TA/26-27/0001 refused; prefix MT-1 refused; DN and PF series accepted; unchanged invoices never block
