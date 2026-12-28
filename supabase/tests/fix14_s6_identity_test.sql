-- Test only. Never run on the real project.
-- Fix 14 S6: ONE answer to "who is this login". The same nine cases are run on the app copy and the Edge Function copy
-- in src/lib/fix12.test.ts; this file runs them on the database copy (current_user_role, current_workspace_key,
-- current_company_ids, current_account_blocked).
\set ON_ERROR_STOP 1
reset role;
-- a2_round8c_thrice_test.sql re-applies the OLDER round8c file to prove it is safe to re-run, and that replaces
-- current_company_ids() with its older body for every test that runs after it. So this test puts the fix 14 identity
-- functions back first, exactly as a person would have to re-run the later files after re-running an older one.
\set fix14 :mig_dir /20261228000002_fix14_sync.sql
\i :fix14
-- The data changes below run inside one transaction that is rolled back, so the fixtures are left as they were.
begin;
reset role;

-- A second company-A login with no role anywhere, to test the "nothing says anything" case.
insert into public.users (id, tenant_id, email, name, role, status)
values ('11111111-1111-1111-1111-111111111a07', '11111111-1111-1111-1111-111111111111', 'norole@a.test', 'A NoRole', 'operations', 'active')
on conflict (id) do nothing;

-- ── case 1: users row role only (no role in the token) ────────────────────────────────────────────
do $$ begin perform set_config('request.jwt.claims', public.test_claims(
  '11111111-1111-1111-1111-111111111a02','ops@a.test',
  '{"tenantId":"11111111-1111-1111-1111-111111111111"}'), false); end $$;
set role authenticated;
do $$ begin
  assert public.current_user_role() = 'operations', 'S6 case 1: the users row decides when the token says nothing';
  assert public.current_workspace_key() = '11111111-1111-1111-1111-111111111111', 'S6 case 1: company from the token';
  assert not public.current_account_blocked(), 'S6 case 1: an active login is not blocked';
end $$;

-- ── case 2: app_metadata role only (no users row at all) ──────────────────────────────────────────
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_claims(
  '11111111-1111-1111-1111-11111111ff01','nobodysrow@a.test',
  '{"tenantId":"11111111-1111-1111-1111-111111111111","role":"finance"}'), false); end $$;
set role authenticated;
do $$ begin
  assert public.current_user_role() = 'finance', 'S6 case 2: the token decides when there is no users row';
  assert not public.current_account_blocked(), 'S6 case 2: no row means nothing is blocked';
end $$;

-- ── case 3: both the same ─────────────────────────────────────────────────────────────────────────
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_claims(
  '11111111-1111-1111-1111-111111111a02','ops@a.test',
  '{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;
do $$ begin
  assert public.current_user_role() = 'operations', 'S6 case 3: both copies agree';
end $$;

-- ── case 4: both different — THE LIVE CASE (row super_admin, token operations) ─────────────────────
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_claims(
  '11111111-1111-1111-1111-111111111111','owner@a.test',
  '{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;
do $$ begin
  assert public.current_user_role() = 'super_admin',
    'S6 case 4 (live): the users row wins over the token, so the database says Super Admin like the app does';
end $$;

-- ── case 5: a company's own role (custom_<name>) ──────────────────────────────────────────────────
reset role;
do $$ begin perform set_config('request.jwt.claims', null, false); end $$;
update public.users set role = 'custom_docs' where id = '11111111-1111-1111-1111-111111111a07';
do $$ begin perform set_config('request.jwt.claims', public.test_claims(
  '11111111-1111-1111-1111-111111111a07','norole@a.test',
  '{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;
do $$ begin
  assert public.current_user_role() = 'custom_docs', 'S6 case 5: a company''s own role is passed through as it is';
  assert public.current_user_role() <> 'customer', 'S6 case 5: a custom role is not treated as a customer';
end $$;

-- ── case 6: no role anywhere = Customer (least access) ────────────────────────────────────────────
--    An EMPTY role cannot be stored (check constraint fix11_users_role_allowed), so "nothing anywhere" means a login
--    with no users row and no role in its token. That is the real case: somebody signed up and nothing was set.
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_claims(
  '11111111-1111-1111-1111-11111111ff02','norowatall@a.test',
  '{"tenantId":"11111111-1111-1111-1111-111111111111"}'), false); end $$;
set role authenticated;
do $$ begin
  assert public.current_user_role() = 'customer', 'S6 case 6: nothing says anything, so the login is a Customer';
  assert not public.current_account_blocked(), 'S6 case 6: with no row there is nothing to block';
end $$;

-- ── case 7: a demo email with no role stored anywhere ─────────────────────────────────────────────
--    The company IS the demo workspace in all four copies. The ROLE is Customer in all four copies: fix 14 removed the
--    app's own extra step that worked a role out from the email address, so nothing is invented from an email now.
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_claims(
  '11111111-1111-1111-1111-11111111de01','finance@mapsfreight.com', '{}'), false); end $$;
set role authenticated;
do $$ begin
  assert public.current_workspace_key() = 'INMUN1', 'S6 case 7: a demo email belongs to the demo workspace';
  assert public.current_user_role() = 'customer', 'S6 case 7: no role is worked out from an email address';
end $$;

-- ── case 8: an account made before the own-company cut-off ────────────────────────────────────────
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_claims(
  '11111111-1111-1111-1111-11111111ab01','old@a.test', '{}'), false); end $$;
set role authenticated;
do $$
declare k text;
begin
  k := public.current_workspace_key();
  -- the fixture login's creation date decides; both answers are right, so only the shape is checked here
  assert k is not null, 'S6 case 8: an old account still gets a company';
end $$;

-- ── case 9: a users row that was REMOVED (deleted_at set) ─────────────────────────────────────────
--    This is the one the database used to ignore completely.
reset role;
do $$ begin perform set_config('request.jwt.claims', null, false); end $$;
update public.users set role = 'super_admin', status = 'active', deleted_at = now()
 where id = '11111111-1111-1111-1111-111111111a07';
do $$ begin perform set_config('request.jwt.claims', public.test_claims(
  '11111111-1111-1111-1111-111111111a07','norole@a.test',
  '{"tenantId":"11111111-1111-1111-1111-111111111111","role":"super_admin"}'), false); end $$;
set role authenticated;
do $$
declare n int;
begin
  assert public.current_account_blocked(), 'S6 case 9: a removed login is blocked';
  assert public.current_user_role() = 'customer',
    'S6 case 9: a removed login is a Customer even though its row and its token both say Super Admin';
  assert public.current_workspace_key() is null, 'S6 case 9: a removed login belongs to no company';
  assert coalesce(array_length(public.current_company_ids(), 1), 0) = 0, 'S6 case 9: and may touch no company';
  -- so every company policy refuses it
  assert (select count(*) from public.tenant_workspace_state) = 0, 'S6 case 9: a removed login reads no company data';
  update public.tenant_workspace_state set payload = '{"removed":"was here"}'::jsonb, version = 99;
  get diagnostics n = row_count;
  assert n = 0, 'S6 case 9: a removed login changes no company data';
end $$;

-- ── case 10: a users row that was TURNED OFF (status not active) ──────────────────────────────────
reset role;
do $$ begin perform set_config('request.jwt.claims', null, false); end $$;
update public.users set deleted_at = null, status = 'inactive'
 where id = '11111111-1111-1111-1111-111111111a07';
do $$ begin perform set_config('request.jwt.claims', public.test_claims(
  '11111111-1111-1111-1111-111111111a07','norole@a.test',
  '{"tenantId":"11111111-1111-1111-1111-111111111111","role":"super_admin"}'), false); end $$;
set role authenticated;
do $$ begin
  assert public.current_account_blocked(), 'S6 case 10: a turned-off login is blocked';
  assert public.current_user_role() = 'customer', 'S6 case 10: a turned-off login is a Customer';
  assert public.current_workspace_key() is null, 'S6 case 10: a turned-off login belongs to no company';
  assert (select count(*) from public.tenant_workspace_state) = 0, 'S6 case 10: and reads no company data';
end $$;

-- ── and an active login is not affected by any of this ────────────────────────────────────────────
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_claims(
  '11111111-1111-1111-1111-111111111a02','ops@a.test',
  '{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;
do $$ begin
  assert not public.current_account_blocked(), 'S6: an ordinary active login is never blocked';
  assert (select count(*) from public.tenant_workspace_state) = 1, 'S6: an ordinary login still reads its company';
  assert public.current_user_role() = 'operations', 'S6: and still has its role';
end $$;

-- ── the "one email per company" rule now counts live logins only, so a removed email can be used again ──
reset role;
do $$ begin perform set_config('request.jwt.claims', null, false); end $$;
do $$
declare refused boolean := false;
begin
  -- the rule itself must be there, and it must apply to live rows only
  assert exists (
    select 1 from pg_index ix join pg_class i on i.oid = ix.indexrelid join pg_class t on t.oid = ix.indrelid
     where t.relname = 'users' and i.relname = 'uq_tenant_user_email' and ix.indisunique and ix.indpred is not null
  ), 'S6: the email rule applies to logins that have not been removed';

  -- two live logins with the same email in one company are still refused
  begin
    insert into public.users (id, tenant_id, email, name, role, status)
    values ('11111111-1111-1111-1111-1111111109a1', '11111111-1111-1111-1111-111111111111', 'ops@a.test', 'Copy', 'operations', 'active');
  exception when unique_violation then refused := true; end;
  assert refused, 'S6: the same email twice in one company is still refused';

  -- but once a login is removed, the same email can be given to a new one
  update public.users set deleted_at = now(), status = 'inactive' where email = 'ops@a.test';
  insert into public.users (id, tenant_id, email, name, role, status)
  values ('11111111-1111-1111-1111-1111111109a2', '11111111-1111-1111-1111-111111111111', 'ops@a.test', 'New Ops', 'operations', 'active');
  assert (select count(*) from public.users where email = 'ops@a.test') = 2,
    'S6: the removed login is kept next to the new one, so older records can still name the person';
  assert (select count(*) from public.users where email = 'ops@a.test' and deleted_at is null) = 1,
    'S6: and only one of them is live';
end $$;

reset role;
rollback;
\echo 'ok - Fix 14 S6 identity: one role order everywhere; removed and turned-off logins lose access'
