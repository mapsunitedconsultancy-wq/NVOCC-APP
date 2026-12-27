-- Test only. Never run on the real project.
-- Fix 12 S5 / S10: public.current_workspace_key(), case by case. The SAME cases are in src/lib/fix12.test.ts for the
-- app's copy of the rule (trustedWorkspaceKey).
\set ON_ERROR_STOP 1
reset role;
insert into auth.users (id, email, created_at, raw_app_meta_data) values
  ('77777777-7777-7777-7777-777777777701', 'legacy@x.test', '2026-12-01', '{}'),
  ('77777777-7777-7777-7777-777777777702', 'rowtenant@x.test', '2026-12-20', '{}'),
  ('77777777-7777-7777-7777-777777777703', 'rowdemo@x.test', '2026-12-20', '{}'),
  ('77777777-7777-7777-7777-777777777705', 'ownid@x.test', '2026-12-20', '{}')
on conflict (id) do nothing;
insert into public.users (id, tenant_id, email, name, role) values
  ('77777777-7777-7777-7777-777777777702', '33333333-3333-3333-3333-333333333333', 'rowtenant@x.test', 'R', 'operations'),
  ('77777777-7777-7777-7777-777777777703', '00000000-0000-0000-0000-000000000001', 'rowdemo@x.test', 'RD', 'operations'),
  ('77777777-7777-7777-7777-777777777704', '33333333-3333-3333-3333-333333333333', 'nodate@x.test', 'ND', 'operations')
on conflict (id) do nothing;
create temp table s5_cases (label text, sub text, email text, app jsonb, expected text);
grant select on s5_cases to anon, authenticated;
insert into s5_cases values
  ('demo email',             '55555555-5555-5555-5555-5555555555aa', 'ops@mapsfreight.com', '{}', 'INMUN1'),
  ('app tenant',             '11111111-1111-1111-1111-111111111a02', 'ops@a.test', '{"tenantId":"11111111-1111-1111-1111-111111111111"}', '11111111-1111-1111-1111-111111111111'),
  ('legacy',                 '77777777-7777-7777-7777-777777777701', 'legacy@x.test', '{}', 'INMUN1'),
  ('legacy + row tenant (Director before S10)', '66666666-6666-6666-6666-666666666666', 'info@mapsai.in', '{}', 'INMUN1'),
  ('Director after S10',     '66666666-6666-6666-6666-666666666666', 'info@mapsai.in', '{"tenantId":"33333333-3333-3333-3333-333333333333","role":"super_admin"}', '33333333-3333-3333-3333-333333333333'),
  ('row tenant',             '77777777-7777-7777-7777-777777777702', 'rowtenant@x.test', '{}', '33333333-3333-3333-3333-333333333333'),
  ('row = demo uuid',        '77777777-7777-7777-7777-777777777703', 'rowdemo@x.test', '{}', 'INMUN1'),
  ('no date (row tenant)',   '77777777-7777-7777-7777-777777777704', 'nodate@x.test', '{}', '33333333-3333-3333-3333-333333333333'),
  ('no date, no row = own id','77777777-7777-7777-7777-777777777706', 'nodate2@x.test', '{}', '77777777-7777-7777-7777-777777777706'),
  ('own id',                 '77777777-7777-7777-7777-777777777705', 'ownid@x.test', '{}', '77777777-7777-7777-7777-777777777705');
do $$ declare c record; got text; begin
  for c in select * from s5_cases loop
    perform set_config('request.jwt.claims', public.test_claims(c.sub, c.email, c.app), false);
    set local role authenticated;
    got := public.current_workspace_key();
    reset role;
    assert got is not distinct from c.expected, format('S5 %s: expected %s, got %s', c.label, c.expected, got);
  end loop;
end $$;
-- no login at all
do $$ begin perform set_config('request.jwt.claims', public.test_anon_claims(), false); end $$;
set role anon;
do $$ begin
  assert public.current_workspace_key() is null, 'S5: a signed-out caller gets no company (was INMUN1)';
end $$;
reset role;
do $$ begin perform set_config('request.jwt.claims', '', false); end $$;
do $$ begin
  assert public.current_workspace_key() is null, 'S5: no request JWT at all gets no company';
end $$;
delete from public.users where id in ('77777777-7777-7777-7777-777777777702', '77777777-7777-7777-7777-777777777703', '77777777-7777-7777-7777-777777777704');
\echo ok - S5 current_workspace_key: demo email, app tenant, legacy, row tenant, demo uuid, no date, own id, no login = null
