-- Test stub only. Never run on the real project.
--
-- Fix 11: test companies and logins for the SQL tests (run by run_migrations_twice.sh after the migrations).
--   Company A  key 11111111-1111-1111-1111-111111111111  (a new sign-up: workspace key = owner id)
--     a_owner  ...111  super_admin
--     a_ops    ...a02  operations
--     a_cust   ...ac1  customer (linked to party P-A1 in the snapshot)
--     a_norow  ...a99  a login with NO users row and NO role in app_metadata
--   Company B  key 22222222-2222-2222-2222-222222222222
--     b_owner  ...222  super_admin
-- Accounts are created after the 14-Dec-2026 legacy cut-off, so none of them falls into the demo workspace.

insert into public.tenants (id, code, legal_name, trade_name)
values ('11111111-1111-1111-1111-111111111111', 'TESTA', 'Test Company A', 'Test A'),
       ('22222222-2222-2222-2222-222222222222', 'TESTB', 'Test Company B', 'Test B')
on conflict (id) do nothing;

insert into auth.users (id, email, created_at, raw_app_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'owner@a.test', '2026-12-20', '{"tenantId":"11111111-1111-1111-1111-111111111111","role":"super_admin"}'),
  ('11111111-1111-1111-1111-111111111a02', 'ops@a.test',   '2026-12-20', '{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'),
  ('11111111-1111-1111-1111-111111111ac1', 'cust@a.test',  '2026-12-20', '{"tenantId":"11111111-1111-1111-1111-111111111111","role":"customer"}'),
  ('11111111-1111-1111-1111-111111111a99', 'norow@a.test', '2026-12-20', '{"tenantId":"11111111-1111-1111-1111-111111111111"}'),
  ('22222222-2222-2222-2222-222222222222', 'owner@b.test', '2026-12-20', '{"tenantId":"22222222-2222-2222-2222-222222222222","role":"super_admin"}')
on conflict (id) do nothing;

insert into public.users (id, tenant_id, email, name, role, status) values
  ('11111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'owner@a.test', 'A Owner', 'super_admin', 'active'),
  ('11111111-1111-1111-1111-111111111a02', '11111111-1111-1111-1111-111111111111', 'ops@a.test',   'A Ops',   'operations',  'active'),
  ('11111111-1111-1111-1111-111111111ac1', '11111111-1111-1111-1111-111111111111', 'cust@a.test',  'A Cust',  'customer',    'active'),
  ('22222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', 'owner@b.test', 'B Owner', 'super_admin', 'active')
on conflict (id) do nothing;

insert into public.tenant_workspace_state (tenant_id, payload) values
  ('11111111-1111-1111-1111-111111111111', '{"shipments":[],"invoices":[],"customerPartyLinks":{"cust@a.test":"P-A1"}}'),
  ('22222222-2222-2222-2222-222222222222', '{"shipments":[],"invoices":[]}')
on conflict (tenant_id) do nothing;

insert into public.parties (tenant_id, name, party_code) values
  ('11111111-1111-1111-1111-111111111111', 'Party A1', 'P-A1'),
  ('22222222-2222-2222-2222-222222222222', 'Party B1', 'P-B1');

insert into public.tenant_audit_events (tenant_id, event_id, action, module, details) values
  ('11111111-1111-1111-1111-111111111111', 'fixture-a-1', 'Issued Invoice', 'Invoicing', 'INV A/26-27/0001 Rs 1,00,000'),
  ('22222222-2222-2222-2222-222222222222', 'fixture-b-1', 'Issued Invoice', 'Invoicing', 'INV B/26-27/0001')
on conflict (tenant_id, event_id) do nothing;

insert into storage.objects (bucket_id, name) values
  ('workspace-files', '11111111-1111-1111-1111-111111111111/documents/job-1/1-bl.pdf'),
  ('workspace-files', '22222222-2222-2222-2222-222222222222/documents/job-9/1-bl.pdf');

-- Helpers for the tests: act as a login (sets the JWT claims and switches to the authenticated role).
create or replace function public.test_claims(p_sub text, p_email text, p_app jsonb) returns text
language sql immutable as $$
  select jsonb_build_object('sub', p_sub, 'email', p_email, 'role', 'authenticated', 'app_metadata', p_app)::text
$$;

-- Fix 12 (T2): more test companies and logins (made-up ids, no real data).
--   the demo company row 00000000-0000-0000-0000-000000000001 and the demo snapshot 'INMUN1'
--   Company M  key 33333333-3333-3333-3333-333333333333 (like Mapstesting: the key is its owner's login id)
--   a Director-like login 66666666-...: email info@mapsai.in, created BEFORE the 14-Dec cut-off, no app_metadata,
--     users row in company M with role super_admin (as the live Director login was read on 27-Dec-2026)
insert into public.tenants (id, code, legal_name, trade_name)
values ('00000000-0000-0000-0000-000000000001', 'DEMO', 'Demo Company', 'Demo'),
       ('33333333-3333-3333-3333-333333333333', 'TESTM', 'Test Company M', 'Test M')
on conflict (id) do nothing;
insert into auth.users (id, email, created_at, raw_app_meta_data) values
  ('33333333-3333-3333-3333-333333333333', 'owner@m.test', '2026-12-20', '{"tenantId":"33333333-3333-3333-3333-333333333333","role":"super_admin"}'),
  ('66666666-6666-6666-6666-666666666666', 'info@mapsai.in', '2026-12-01', '{}')
on conflict (id) do nothing;
-- the Director-like login existed before the stamp trigger: it has NO app_metadata (as live)
update auth.users set raw_app_meta_data = '{}'::jsonb where id = '66666666-6666-6666-6666-666666666666';
insert into public.users (id, tenant_id, email, name, role, status) values
  ('33333333-3333-3333-3333-333333333333', '33333333-3333-3333-3333-333333333333', 'owner@m.test',   'M Owner',  'super_admin', 'active'),
  ('66666666-6666-6666-6666-666666666666', '33333333-3333-3333-3333-333333333333', 'info@mapsai.in', 'Director', 'super_admin', 'active')
on conflict (id) do nothing;
insert into public.tenant_workspace_state (tenant_id, payload) values
  ('33333333-3333-3333-3333-333333333333', '{"shipments":[],"invoices":[{"id":"m-1","invoiceNumber":"MT/26-27/0001"}]}'),
  ('INMUN1', '{"shipments":[],"invoices":[],"demoMarker":"old demo data"}')
on conflict (tenant_id) do nothing;

-- act as a signed-out visitor
create or replace function public.test_anon_claims() returns text language sql immutable as $$ select '{"role":"anon"}'::text $$;
