-- Test only. Never run on the real project.
-- Fix 12 S3: the 35 tables the app never uses stay LOCKED (only the restrictive own-company rule, no permissive rule),
-- so no login (staff or customer) can read, change or delete them through the API. users / tenants stay usable.
\set ON_ERROR_STOP 1
reset role;
do $$ declare bad text; begin
  select string_agg(tablename, ', ') into bad from pg_policies
   where schemaname = 'public' and permissive = 'PERMISSIVE' and tablename in (
     'advance_filings', 'agent_ledger_entries', 'agent_settlements', 'ai_insights', 'approval_requests', 'approval_rules',
     'audit_log', 'bl_templates', 'branches', 'cha_jobs', 'commission_rules', 'consolidations', 'containers', 'dd_slabs',
     'delivery_orders', 'dg_declarations', 'document_counters', 'documents', 'egm_filings', 'igm_records',
     'insurance_policies', 'integration_logs', 'lc_records', 'master_bls', 'message_templates', 'messages',
     'number_series', 'outbox', 'parties', 'quotations', 'rate_cards', 'shipping_instructions', 'transporter_rate_cards',
     'trucking_trips', 'webhook_endpoints');
  assert bad is null, format('S3: these locked tables got a permissive rule: %s', bad);
  assert exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'users' and permissive = 'PERMISSIVE'), 'S3: users keeps a permissive rule';
  assert exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'tenants' and permissive = 'PERMISSIVE'), 'S3: tenants keeps a permissive rule';
end $$;
do $$ begin
  if to_regclass('public.audit_log') is not null then
    insert into public.audit_log (tenant_id, entity_table, entity_id, action) values ('11111111-1111-1111-1111-111111111111', 'test', 't-1', 'INSERT');
  end if;
end $$;
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111111','owner@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"super_admin"}'), false); end $$;
set role authenticated;
do $$ declare n int; begin
  if to_regclass('public.audit_log') is not null then
    assert (select count(*) from public.audit_log) = 0, 'S3: a staff login (even Super Admin) cannot read audit_log';
    delete from public.audit_log;
    get diagnostics n = row_count;
    assert n = 0, 'S3: a staff login cannot delete audit_log rows';
  end if;
  if to_regclass('public.webhook_endpoints') is not null then
    begin
      insert into public.webhook_endpoints (tenant_id, url, secret) values ('11111111-1111-1111-1111-111111111111', 'https://x', 's');
      raise exception 'S3: a staff login must not add a webhook';
    exception when insufficient_privilege then null;
    end;
  end if;
  assert (select count(*) from public.parties) = 0, 'S3: parties is locked (the app keeps parties in the company snapshot)';
  assert (select count(*) from public.users) = 3, 'S3: staff of A still reads its 3 users rows';
  assert (select count(*) from public.tenants) = 1, 'S3: staff of A still reads its company row';
end $$;
reset role;
do $$ begin
  if to_regclass('public.audit_log') is not null then
    assert (select count(*) from public.audit_log where entity_id = 't-1') = 1, 'S3: the audit row is still there';
  end if;
end $$;
\echo ok - S3 the 35 unused tables stay locked (audit_log: staff read 0, delete 0); users / tenants usable
