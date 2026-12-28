-- Test stub only. Never run on the real project.
-- Fix 14 T6: a company with 3,000 invoices can still save (it took 15 seconds, and a save is stopped after 8).
\set ON_ERROR_STOP 1
reset role;
do $$
declare t0 timestamptz; big jsonb; took interval; k text := '11111111-1111-1111-1111-111111111111'; keep jsonb;
begin
  perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111a02','ops@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), true);
  select payload into keep from public.tenant_workspace_state where tenant_id = k;
  select jsonb_agg(jsonb_build_object('id', 'big-' || g, 'invoiceNumber', 'BG/26-27/' || lpad(g::text, 4, '0'), 'invoiceType', 'Tax Invoice')) into big from generate_series(1, 3000) g;
  t0 := clock_timestamp();
  update public.tenant_workspace_state set payload = jsonb_set(payload, '{invoices}', big), version = version + 1 where tenant_id = k;
  update public.tenant_workspace_state set payload = payload || '{"note":"y"}'::jsonb, version = version + 1 where tenant_id = k;
  update public.tenant_workspace_state set payload = jsonb_set(payload, '{invoices}', (payload -> 'invoices') || '[{"id":"big-x","invoiceNumber":"BG/26-27/9001","invoiceType":"Tax Invoice"}]'::jsonb), version = version + 1 where tenant_id = k;
  took := clock_timestamp() - t0;
  if took > interval '6 seconds' then raise exception 'T6: three saves with 3,000 invoices took %', took; end if;
  begin
    update public.tenant_workspace_state set payload = jsonb_set(payload, '{invoices}', (payload -> 'invoices') || '[{"id":"big-y","invoiceNumber":"bg/26-27/0007","invoiceType":"Tax Invoice"}]'::jsonb), version = version + 1 where tenant_id = k;
    raise exception 'T6: a repeated number must still be refused';
  exception when check_violation then if sqlerrm not like '%already used%' then raise; end if;
  end;
  update public.tenant_workspace_state set payload = keep, version = version + 1 where tenant_id = k;
end $$;
\echo ok - T6 three saves of a company with 3,000 invoices finish well inside the time limit; a repeated number is still refused
