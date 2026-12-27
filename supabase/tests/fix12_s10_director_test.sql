-- Test only. Never run on the real project.
-- Fix 12 S10: the Director-like login (info@mapsai.in, created before the cut-off, users row in company M) opens
-- company M after Utsav's one-time change, and the demo snapshot INMUN1 is not changed.
\set ON_ERROR_STOP 1
reset role;
create temp table s10_before as select md5(payload::text) as h, version from public.tenant_workspace_state where tenant_id = 'INMUN1';
-- step 1 of the UTSAV block (check): expect has_company = false, row_company_is_a_snapshot = true
do $$ declare hc boolean; snap boolean; begin
  select (coalesce(a.raw_app_meta_data->>'tenantId','') <> ''),
         exists (select 1 from public.tenant_workspace_state w where w.tenant_id = u.tenant_id::text)
    into hc, snap
    from auth.users a join public.users u on u.id = a.id where lower(a.email) = 'info@mapsai.in';
  assert hc = false and snap = true, 'S10: the check before must show has_company = false, row_company_is_a_snapshot = true';
end $$;
-- before the change: the login is legacy, so it still opens INMUN1 (the email is no longer a demo email)
do $$ begin perform set_config('request.jwt.claims', public.test_claims('66666666-6666-6666-6666-666666666666','info@mapsai.in','{}'), false); end $$;
set role authenticated;
do $$ begin
  assert public.current_workspace_key() = 'INMUN1', 'S10: before the change the Director still opens INMUN1';
end $$;
reset role;
-- step 2 of the UTSAV block, exactly as written in 20261227000002_fix12_align.sql
update auth.users a
   set raw_app_meta_data = coalesce(a.raw_app_meta_data, '{}'::jsonb)
                           || jsonb_build_object('tenantId', u.tenant_id::text, 'role', u.role::text)
  from public.users u
 where u.id = a.id
   and lower(a.email) = 'info@mapsai.in'
   and coalesce(a.raw_app_meta_data->>'tenantId','') = ''
   and exists (select 1 from public.tenant_workspace_state w where w.tenant_id = u.tenant_id::text);
-- step 3 (check after)
do $$ begin
  assert (select a.raw_app_meta_data->>'tenantId' = u.tenant_id::text and a.raw_app_meta_data->>'role' = 'super_admin'
            from auth.users a join public.users u on u.id = a.id where lower(a.email) = 'info@mapsai.in'), 'S10: check after: company = row company, role super_admin';
end $$;
-- after signing in again (the token now carries the app_metadata just written)
do $$ begin perform set_config('request.jwt.claims', public.test_claims('66666666-6666-6666-6666-666666666666','info@mapsai.in',
  (select raw_app_meta_data from auth.users where id = '66666666-6666-6666-6666-666666666666')), false); end $$;
set role authenticated;
do $$ begin
  assert public.current_workspace_key() = '33333333-3333-3333-3333-333333333333', 'S10: after the change the Director opens company M';
  assert (select count(*) from public.tenant_workspace_state) = 1, 'S10: the Director reads exactly one snapshot';
  assert (select tenant_id from public.tenant_workspace_state) = '33333333-3333-3333-3333-333333333333', 'S10: ... and it is company M';
  assert public.current_user_role() = 'super_admin', 'S10: role from its users row';
end $$;
reset role;
do $$ begin
  assert (select md5(payload::text) = (select h from s10_before) and version = (select version from s10_before)
            from public.tenant_workspace_state where tenant_id = 'INMUN1'), 'S10: the INMUN1 snapshot is unchanged';
  -- a second run of the change does nothing (only when tenantId is empty)
  update auth.users a set raw_app_meta_data = raw_app_meta_data || '{"x":1}'::jsonb
   where lower(a.email) = 'info@mapsai.in' and coalesce(a.raw_app_meta_data->>'tenantId','') = '';
end $$;
-- the @mapsfreight.com demo logins stay on INMUN1
do $$ begin perform set_config('request.jwt.claims', public.test_claims('55555555-5555-5555-5555-5555555555aa','ops@mapsfreight.com','{}'), false); end $$;
set role authenticated;
do $$ begin assert public.current_workspace_key() = 'INMUN1', 'S10: @mapsfreight.com stays on INMUN1'; end $$;
reset role;
-- put the fixture back as it was (test database only)
update auth.users set raw_app_meta_data = '{}'::jsonb where id = '66666666-6666-6666-6666-666666666666';
\echo ok - S10 Director-like login: INMUN1 before, company M after the one-time change; INMUN1 snapshot unchanged; demo logins stay
