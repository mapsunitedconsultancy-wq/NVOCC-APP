-- Test only. Never run on the real project.
-- Fix 13 S5: tenant_rate_rows. Staff of A add, read and change A's rows only; no DELETE; a customer and anon see nothing.
\set ON_ERROR_STOP 1
reset role;
insert into public.tenant_rate_rows (tenant_id, upload_id, carrier_name, pol_code, pod_code, equipment, base_freight, all_in, valid_from, valid_to)
values ('22222222-2222-2222-2222-222222222222', gen_random_uuid(), 'Sample Line B', 'INMUN', 'AEJEA', '40''HC', 900, 950, '2026-12-01', '2026-12-31');

do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111a02','ops@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;
do $$ declare n int; refused boolean := false; begin
  insert into public.tenant_rate_rows (tenant_id, upload_id, carrier_name, pol_code, pod_code, equipment, base_freight, surcharges, all_in, valid_from, valid_to)
  values ('11111111-1111-1111-1111-111111111111', '0a000000-0000-4000-8000-000000000001', 'Sample Line', 'INMUN', 'AEJEA', '40''HC', 800, '[{"code":"BAF","amount":100,"currency":"USD"}]', 900, '2026-12-01', '2026-12-31');
  assert (select count(*) from public.tenant_rate_rows) = 1, 'S1: staff of A sees only A''s rows';
  update public.tenant_rate_rows set deleted_at = now() where upload_id = '0a000000-0000-4000-8000-000000000001';
  get diagnostics n = row_count;
  assert n = 1, 'S1: staff of A can undo its own upload (mark it)';
  update public.tenant_rate_rows set remarks = 'x' where tenant_id = '22222222-2222-2222-2222-222222222222';
  get diagnostics n = row_count;
  assert n = 0, 'S1: staff of A cannot change B''s rows';
  begin
    insert into public.tenant_rate_rows (tenant_id, upload_id, carrier_name, pol_code, pod_code, equipment, base_freight, all_in, valid_from, valid_to)
    values ('22222222-2222-2222-2222-222222222222', gen_random_uuid(), 'X', 'INMUN', 'AEJEA', '40''HC', 1, 1, '2026-12-01', '2026-12-31');
  exception when others then refused := true; end;
  assert refused, 'S1: staff of A cannot add a row to B';
  refused := false;
  begin update public.tenant_rate_rows set tenant_id = '22222222-2222-2222-2222-222222222222'; exception when others then refused := true; end;
  assert refused, 'S1: staff of A cannot move a row to B';
  refused := false;
  begin delete from public.tenant_rate_rows; exception when insufficient_privilege then refused := true; end;
  assert refused, 'S1: DELETE is refused';
  refused := false;
  begin
    insert into public.tenant_rate_rows (tenant_id, upload_id, carrier_name, pol_code, pod_code, equipment, base_freight, all_in, valid_from, valid_to)
    values ('11111111-1111-1111-1111-111111111111', gen_random_uuid(), 'X', 'INMUN', 'AEJEA', '40''HC', 100, 50, '2026-12-01', '2026-12-31');
  exception when check_violation then refused := true; end;
  assert refused, 'S1: an all-in below the base freight is refused';
  refused := false;
  begin
    insert into public.tenant_rate_rows (tenant_id, upload_id, carrier_name, pol_code, pod_code, equipment, base_freight, all_in, valid_from, valid_to)
    values ('11111111-1111-1111-1111-111111111111', gen_random_uuid(), 'X', 'INMUN', 'AEJEA', '40''HC', 1, 1, '2026-12-31', '2026-12-01');
  exception when check_violation then refused := true; end;
  assert refused, 'S1: valid-till before valid-from is refused';
end $$;
-- the two summaries count only A's own live rows; a renewed lane is not "ending soon"
do $$ declare up uuid := '0a000000-0000-4000-8000-000000000002'; today date := (now() at time zone 'Asia/Kolkata')::date; begin
  insert into public.tenant_rate_rows (tenant_id, upload_id, carrier_name, pol_code, pod_code, equipment, base_freight, all_in, valid_from, valid_to)
  values ('11111111-1111-1111-1111-111111111111', up, 'Sample Line', 'INMUN', 'AEJEA', '40''HC', 1, 1, today - 5, today + 3),
         ('11111111-1111-1111-1111-111111111111', up, 'Sample Line', 'INMUN', 'SGSIN', '40''HC', 1, 1, today - 5, today + 3),
         ('11111111-1111-1111-1111-111111111111', up, 'SAMPLE LINE', 'INMUN', 'SGSIN', '40''HC', 1, 1, today - 5, today + 60);
  assert (select count(*) from public.tenant_rate_uploads()) = 1, 'S3b: the undone upload and B''s upload are not listed';
  assert (select row_count from public.tenant_rate_uploads()) = 3, 'S3b: rows of the upload are counted';
  assert (select row_count from public.tenant_rates_expiring(7)) = 1, 'S3b: only the lane that was not renewed';
  update public.tenant_rate_rows set deleted_at = now() where upload_id = up;
end $$;
reset role;
do $$ begin
  assert (select updated_at > created_at or updated_at = created_at from public.tenant_rate_rows where upload_id = '0a000000-0000-4000-8000-000000000001'), 'S1: updated_at is kept';
end $$;

do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111ac1','cust@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"customer"}'), false); end $$;
set role authenticated;
do $$ declare refused boolean := false; begin
  assert (select count(*) from public.tenant_rate_rows) = 0, 'S1: a customer of A sees no rates';
  assert (select count(*) from public.tenant_rate_uploads()) = 0, 'S3b: a customer sees no uploads';
  begin
    insert into public.tenant_rate_rows (tenant_id, upload_id, carrier_name, pol_code, pod_code, equipment, base_freight, all_in, valid_from, valid_to)
    values ('11111111-1111-1111-1111-111111111111', gen_random_uuid(), 'X', 'INMUN', 'AEJEA', '40''HC', 1, 1, '2026-12-01', '2026-12-31');
  exception when others then refused := true; end;
  assert refused, 'S1: a customer cannot add a rate';
end $$;
reset role;

do $$ begin perform set_config('request.jwt.claims', public.test_anon_claims(), false); end $$;
set role anon;
do $$ declare refused boolean := false; begin
  begin perform count(*) from public.tenant_rate_rows; exception when insufficient_privilege then refused := true; end;
  assert refused, 'S1: anon cannot read rates';
  refused := false;
  begin perform public.tenant_rate_uploads(); exception when insufficient_privilege then refused := true; end;
  assert refused, 'S3b: anon cannot run the summaries';
  refused := false;
  begin
    insert into public.tenant_rate_rows (tenant_id, upload_id, carrier_name, pol_code, pod_code, equipment, base_freight, all_in, valid_from, valid_to)
    values ('11111111-1111-1111-1111-111111111111', gen_random_uuid(), 'X', 'INMUN', 'AEJEA', '40''HC', 1, 1, '2026-12-01', '2026-12-31');
  exception when insufficient_privilege then refused := true; end;
  assert refused, 'S1: anon cannot add a rate';
end $$;
reset role;
\echo ok - Fix 13 S1 tenant_rate_rows: own company only, staff only, no delete
