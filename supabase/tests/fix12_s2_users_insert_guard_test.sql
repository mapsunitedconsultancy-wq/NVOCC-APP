-- Test only. Never run on the real project.
-- Fix 12 S2: a browser login cannot create its own users row in another company. It can in its own company (a new
-- sign-up: tenant = its own id) and, for the demo workspace, in the demo company. An existing row's sign-in upsert works.
\set ON_ERROR_STOP 1
reset role;
-- a brand-new sign-up N (no users row yet). The live triggers stamp app_metadata and create its own company row.
insert into auth.users (id, email, created_at) values ('44444444-4444-4444-4444-444444444444', 'new@n.test', '2026-12-26') on conflict (id) do nothing;
insert into auth.users (id, email, created_at) values ('55555555-5555-5555-5555-555555555555', 'admin@mapsfreight.com', '2026-12-26') on conflict (id) do nothing;
do $$ begin
  assert exists (select 1 from public.tenants where id = '44444444-4444-4444-4444-444444444444'), 'S2 setup: own company row made by the sign-up trigger';
end $$;
do $$ begin perform set_config('request.jwt.claims', public.test_claims('44444444-4444-4444-4444-444444444444','new@n.test','{"tenantId":"44444444-4444-4444-4444-444444444444","role":"super_admin"}'), false); end $$;
set role authenticated;
do $$ begin
  begin
    insert into public.users (id, tenant_id, email, name, role) values ('44444444-4444-4444-4444-444444444444', '22222222-2222-2222-2222-222222222222', 'new@n.test', 'N', 'super_admin');
    raise exception 'S2: a new login must NOT attach itself to company B';
  exception when insufficient_privilege then
    if sqlerrm not like 'Your company is set by the company Super Admin.%' then raise; end if;
  end;
  insert into public.users (id, tenant_id, email, name, role, status) values ('44444444-4444-4444-4444-444444444444', '44444444-4444-4444-4444-444444444444', 'new@n.test', 'N', 'super_admin', 'inactive');
  assert (select status from public.users where id = '44444444-4444-4444-4444-444444444444') = 'active', 'S2: status forced to active on a browser insert';
  assert (select count(*) from public.users where tenant_id = '22222222-2222-2222-2222-222222222222') = 0, 'S2: the new login sees nothing of company B';
end $$;
reset role;
-- a demo login (workspace key INMUN1) may only create its row in the demo company
do $$ begin perform set_config('request.jwt.claims', public.test_claims('55555555-5555-5555-5555-555555555555','admin@mapsfreight.com','{}'), false); end $$;
set role authenticated;
do $$ begin
  begin
    insert into public.users (id, tenant_id, email, name, role) values ('55555555-5555-5555-5555-555555555555', '22222222-2222-2222-2222-222222222222', 'admin@mapsfreight.com', 'D', 'super_admin');
    raise exception 'S2: a demo login must NOT attach itself to company B';
  exception when insufficient_privilege then null;
  end;
  insert into public.users (id, tenant_id, email, name, role) values ('55555555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000001', 'admin@mapsfreight.com', 'D', 'super_admin');
end $$;
reset role;
-- an EXISTING login's sign-in upsert (the app leaves tenant_id, role and status out for an existing row) still works
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111a02','ops@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;
insert into public.users (id, email, name, last_login) values ('11111111-1111-1111-1111-111111111a02', 'ops@a.test', 'A Ops', now())
  on conflict (id) do update set last_login = excluded.last_login;
reset role;
-- the Director-like login (row in M, workspace INMUN1 until S10) can still upsert its existing row
do $$ begin perform set_config('request.jwt.claims', public.test_claims('66666666-6666-6666-6666-666666666666','info@mapsai.in','{}'), false); end $$;
set role authenticated;
insert into public.users (id, email, last_login) values ('66666666-6666-6666-6666-666666666666', 'info@mapsai.in', now())
  on conflict (id) do update set last_login = excluded.last_login;
reset role;
do $$ begin
  assert (select tenant_id::text || '|' || role::text from public.users where id = '11111111-1111-1111-1111-111111111a02') = '11111111-1111-1111-1111-111111111111|operations', 'S2: existing row keeps company and role';
  assert (select tenant_id::text from public.users where id = '66666666-6666-6666-6666-666666666666') = '33333333-3333-3333-3333-333333333333', 'S2: Director-like row keeps company M';
end $$;
-- the service role (admin-users) is not touched by the rule
do $$ begin perform set_config('request.jwt.claims', '{"role":"service_role"}', false); end $$;
set role service_role;
insert into public.users (id, tenant_id, email, name, role, status) values ('44444444-4444-4444-4444-4444444444b2', '22222222-2222-2222-2222-222222222222', 'made-by-admin@b.test', 'Made by admin', 'operations', 'active');
reset role;
delete from public.users where id in ('44444444-4444-4444-4444-444444444444', '55555555-5555-5555-5555-555555555555', '44444444-4444-4444-4444-4444444444b2');
\echo ok - S2 new login: other company refused (42501), own company ok, status active; demo login: demo company only; existing upserts ok; service role untouched
