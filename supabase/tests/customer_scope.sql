-- Test stub only. Never run on the real project.
-- Fix 11 A4: a Customer login reads nothing of the company except its own users row (and its company name).
\set ON_ERROR_STOP 1
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111ac1','cust@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"customer"}'), false); end $$;
set role authenticated;
do $$ declare n int; begin
  assert (select count(*) from public.tenant_workspace_state) = 0, 'A4: customer reads no snapshot';
  assert (select count(*) from public.parties) = 0, 'A4: customer reads no parties';
  assert (select count(*) from public.tenant_audit_events) = 0, 'A4: customer reads no audit rows';
  assert (select count(*) from storage.objects where bucket_id = 'workspace-files') = 0, 'A4: customer lists no company files';
  assert (select count(*) from public.users) = 1, 'A4: customer reads only its own users row';
  assert (select id from public.users) = '11111111-1111-1111-1111-111111111ac1', 'A4: ... and it is its own';
  assert (select count(*) from public.tenants) = 1, 'A4: customer may read its company row';
  update public.users set name = 'x' where id = '11111111-1111-1111-1111-111111111a02';
  get diagnostics n = row_count;
  assert n = 0, 'A4: customer update of another user must affect 0 rows';
  update public.users set name = 'Renamed Cust', phone = '999' where id = '11111111-1111-1111-1111-111111111ac1';
  update public.tenants set legal_name = 'hijack';
  get diagnostics n = row_count;
  assert n = 0, 'A4: customer cannot update the company row';
  begin
    insert into public.parties (tenant_id, name, party_code) values ('11111111-1111-1111-1111-111111111111', 'x', 'X');
    raise exception 'A4: customer insert into parties must be refused';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into storage.objects (bucket_id, name) values ('workspace-files', '11111111-1111-1111-1111-111111111111/docs/x/1.pdf');
    raise exception 'A4: customer upload into workspace-files must be refused';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
do $$ begin
  assert (select name || '|' || coalesce(phone, '') from public.users where id = '11111111-1111-1111-1111-111111111ac1') = 'Renamed Cust|',
    'A4: customer may change only its own name (phone kept)';
  assert (select name from public.users where id = '11111111-1111-1111-1111-111111111a02') = 'A Ops', 'A4: other user unchanged';
  assert (select legal_name from public.tenants where id = '11111111-1111-1111-1111-111111111111') = 'Test Company A', 'A4: company row unchanged';
end $$;
-- staff: unchanged (Fix 12: only company files are counted; the public firm-branding images are readable by everyone;
-- parties is locked for every login, Fix 12 S3)
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111a02','ops@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;
do $$ begin
  assert (select count(*) from public.tenant_workspace_state) = 1, 'A4: staff snapshot unchanged';
  assert (select count(*) from public.parties) = 0, 'A4 / Fix 12 S3: parties stays locked for staff too (unused by the app)';
  assert (select count(*) from public.tenant_audit_events) = 1, 'A4: staff audit unchanged';
  assert (select count(*) from storage.objects where bucket_id = 'workspace-files') = 1, 'A4: staff files unchanged';
  assert (select count(*) from public.users) = 3, 'A4: staff users unchanged';
end $$;
reset role;
\echo ok - A4 customer: 0 snapshot, 0 parties, 0 audit, 0 files, 1 users row (own), name-only update, company read-only; staff unchanged
