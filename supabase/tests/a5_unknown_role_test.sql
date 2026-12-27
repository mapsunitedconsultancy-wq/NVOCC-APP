-- Test stub only. Never run on the real project.
-- Fix 11 A5: a login with no users row and no app_metadata role is treated as a Customer (refused on the snapshot).
\set ON_ERROR_STOP 1
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111a99','norow@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111"}'), false); end $$;
set role authenticated;
do $$ begin
  assert public.current_user_role() = 'customer', 'A5: unknown role must be customer';
  assert (select count(*) from public.tenant_workspace_state) = 0, 'A5: unknown-role login must not read the snapshot';
end $$;
reset role;
-- the trusted app_metadata role is used when there is no users row
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111a99','norow@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;
do $$ begin
  assert public.current_user_role() = 'operations', 'A5: app_metadata role must be used when no users row exists';
  assert (select count(*) from public.tenant_workspace_state) = 1, 'A5: staff (app_metadata) reads its snapshot';
end $$;
-- the first sign-in insert of its own users row cannot raise its role above app_metadata
insert into public.users (id, tenant_id, email, name, role) values
  ('11111111-1111-1111-1111-111111111a99', '11111111-1111-1111-1111-111111111111', 'norow@a.test', 'No Row', 'super_admin');
do $$ begin
  assert (select role::text from public.users where id = '11111111-1111-1111-1111-111111111a99') = 'operations', 'A5: own-row insert must take the trusted role';
end $$;
reset role;
delete from public.users where id = '11111111-1111-1111-1111-111111111a99';
\echo ok - A5 no users row + no role = customer (0 snapshot rows); app_metadata role used; own-row insert cannot self-promote
