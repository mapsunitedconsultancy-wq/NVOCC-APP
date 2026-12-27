-- Fix 12: the database matches the app (shaped by the LIVE project as read, read-only, on 27-Dec-2026).
--
-- >>> RUN IN THE SUPABASE SQL EDITOR AFTER 20261226000001_fix10.sql AND 20261227000001_fix11.sql, ONE RUN FOR THIS FILE. <<<
-- Order: 1. 20261226000001_fix10.sql   2. 20261227000001_fix11.sql   3. this file.
-- It DELETES NO DATA, DROPS NO TABLE and changes no saved row. It only adds, replaces or drops access rules (policies),
-- functions and grants. Safe to run twice, and safe whether or not fix10 / fix11 ran (every step checks first).
-- The SQL editor runs the whole file as one transaction: a block that could fail on its own is wrapped so the rest still
-- applies, and its NOTICE line says what to check.
--
-- WHAT THIS DOES (plain English)
--   S1  Signed-out visitors could read every login row (the hand-made rule "users_anon_check_email"). It is removed.
--       The sign-up screen now asks a yes/no question instead: public.email_is_registered(email).
--   S3  The 35 tables the app never uses stay LOCKED (only the own-company restrictive rule, no permissive rule). If an
--       older copy of fix11 opened them, they are locked again here (same condition, nothing else changes).
--   S4  The old numbering function allocate_doc_number(text,text,text,text) is dropped once the new 5-argument one
--       (fix11) exists, so there is exactly one. The app still live before this merge (main) calls it with 4 names; it
--       then reaches the new one with p_seed_max 0, gets a whole number where it expects text, and its own fallback
--       (supabaseSyncService.ts on main: typeof data !== 'string' -> null) numbers the document as it does today.
--       The old table document_counters is kept (locked, like today).
--   S5  public.current_workspace_key(): a signed-out caller gets NO company (it got the demo company 'INMUN1'), and a
--       login whose creation date can't be read is not put in the demo company (same rule as the app and the functions).
--   S6  The view v_active_shipments now follows the row rules of the person asking; signed-out visitors can't read it.
--   S7  The old firm-branding images bucket is read-only: signed-in logins can no longer add, replace or delete files
--       there (the app stopped using it in fix 11). Old image links still load.
--   S8  Four trigger functions can no longer be called directly through the API (triggers don't need that right).
--   S10 info@mapsai.in is no longer a "demo email". Until Utsav runs the one-time block at the bottom, that login is
--       still opened in the old demo company (it is an old account); after it, it opens its own company (Mapstesting).
--       The @mapsfreight.com demo logins are unchanged.

-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- S1. No users rows for signed-out visitors; a yes/no email check instead
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
drop policy if exists users_anon_check_email on public.users;

create or replace function public.email_is_registered(p_email text)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select case
    when coalesce(btrim(p_email), '') = '' then false
    else exists (select 1 from auth.users a where lower(a.email) = lower(btrim(p_email)))
      or exists (select 1 from public.users u where lower(u.email) = lower(btrim(p_email)))
  end
$$;
revoke all on function public.email_is_registered(text) from public;
grant execute on function public.email_is_registered(text) to anon, authenticated;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- S3. The 35 unused tables stay locked (restrictive own-company rule only)
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  r record;
begin
  for r in
    select p.tablename, p.qual, p.with_check
      from pg_policies p
     where p.schemaname = 'public' and p.policyname = 'round8c_own_company_only' and p.permissive = 'PERMISSIVE'
       and p.tablename = any (array[
         'advance_filings', 'agent_ledger_entries', 'agent_settlements', 'ai_insights', 'approval_requests',
         'approval_rules', 'audit_log', 'bl_templates', 'branches', 'cha_jobs', 'commission_rules', 'consolidations',
         'containers', 'dd_slabs', 'delivery_orders', 'dg_declarations', 'document_counters', 'documents',
         'egm_filings', 'igm_records', 'insurance_policies', 'integration_logs', 'lc_records', 'master_bls',
         'message_templates', 'messages', 'number_series', 'outbox', 'parties', 'quotations', 'rate_cards',
         'shipping_instructions', 'transporter_rate_cards', 'trucking_trips', 'webhook_endpoints'])
       and not exists (select 1 from pg_policies o
                        where o.schemaname = 'public' and o.tablename = p.tablename and o.permissive = 'PERMISSIVE'
                          and o.policyname <> 'round8c_own_company_only')
  loop
    execute format('drop policy if exists round8c_own_company_only on public.%I', r.tablename);
    execute format('create policy round8c_own_company_only on public.%I as restrictive for all to authenticated using (%s) with check (%s)',
                   r.tablename, r.qual, coalesce(r.with_check, r.qual));
    raise notice 'fix12 S3: public.% locked again (round8c_own_company_only restrictive, same condition)', r.tablename;
  end loop;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- S4. Exactly one allocate_doc_number
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
do $$
begin
  if to_regprocedure('public.allocate_doc_number(text,text,text,text,integer)') is not null
     and to_regprocedure('public.allocate_doc_number(text,text,text,text)') is not null then
    drop function public.allocate_doc_number(text, text, text, text);
    raise notice 'fix12 S4: old allocate_doc_number(text,text,text,text) dropped; the 5-argument one (fix11) stays';
  elsif to_regprocedure('public.allocate_doc_number(text,text,text,text,integer)') is null then
    raise notice 'fix12 S4: the 5-argument allocate_doc_number is missing (fix11 not run?): the old one is KEPT. Run fix11, then this file again.';
  end if;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- S5 + S10. Which company is the signed-in person in? (the live version, with three changes)
--   - no login: no company (was 'INMUN1')
--   - a creation date that can't be read is NOT "old account" (falls through to the users row, then the own id)
--   - the demo email rule is '@mapsfreight.com' only (info@mapsai.in is a real company login)
-- Order (the app, admin-users and customer-portal use the same): demo email -> app_metadata.tenantId -> account
-- created before 2026-12-14 19:08 IST = 'INMUN1' -> users row company (demo company id = 'INMUN1') -> own id.
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
create or replace function public.current_workspace_key()
returns text
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  em      text := lower(coalesce(auth.jwt() ->> 'email', ''));
  app_t   text := nullif(btrim(coalesce(auth.jwt() -> 'app_metadata' ->> 'tenantId', '')), '');
  created timestamptz;
  row_t   text;
  demo_id text;
begin
  if auth.uid() is null then
    return null;
  end if;
  if em like '%@mapsfreight.com' then
    return 'INMUN1';
  end if;
  if app_t is not null then
    return app_t;
  end if;
  select u.created_at into created from auth.users u where u.id = auth.uid();
  if created is not null and created < timestamptz '2026-12-14 19:08:29+05:30' then
    return 'INMUN1';
  end if;
  select pu.tenant_id::text into row_t from public.users pu where pu.id = auth.uid() limit 1;
  if row_t is not null then
    select t.id::text into demo_id from public.tenants t where t.code = 'INMUN1' limit 1;
    if row_t = '00000000-0000-0000-0000-000000000001' or (demo_id is not null and row_t = demo_id) then
      return 'INMUN1';
    end if;
    return row_t;
  end if;
  return auth.uid()::text;
end
$$;

-- S10: a NEW sign-up with info@mapsai.in is stamped like every other new company owner (live body minus that email).
create or replace function public.stamp_new_account_app_metadata()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare em text := lower(coalesce(new.email, ''));
begin
  if em like '%@mapsfreight.com' then
    return new; -- demo logins resolve by email
  end if;
  new.raw_app_meta_data := coalesce(new.raw_app_meta_data, '{}'::jsonb);
  if coalesce(new.raw_app_meta_data ->> 'tenantId', '') = '' then
    new.raw_app_meta_data := new.raw_app_meta_data || jsonb_build_object('tenantId', new.id::text);
  end if;
  if coalesce(new.raw_app_meta_data ->> 'role', '') = '' then
    new.raw_app_meta_data := new.raw_app_meta_data || jsonb_build_object('role', 'super_admin');
  end if;
  return new;
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- S6. v_active_shipments: the caller's row rules; no signed-out access
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
do $$
begin
  if to_regclass('public.v_active_shipments') is not null then
    begin
      execute 'alter view public.v_active_shipments set (security_invoker = true)';
      execute 'revoke all on public.v_active_shipments from anon';
    exception when others then
      raise notice 'fix12 S6: could not change v_active_shipments (%). Utsav: check the view still exists and who owns it.', sqlerrm;
    end;
  end if;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- S7. firm-branding: read-only (public read kept)
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
do $$
begin
  if to_regclass('storage.objects') is not null then
    begin
      execute 'drop policy if exists "Authenticated upload for firm branding" on storage.objects';
      execute 'drop policy if exists "Authenticated update for firm branding" on storage.objects';
      execute 'drop policy if exists "Authenticated delete for firm branding" on storage.objects';
    exception when others then
      raise notice 'fix12 S7: could not drop the firm-branding write rules (%). Utsav: drop them in Storage > Policies.', sqlerrm;
    end;
  end if;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- S8. Trigger functions are not callable through the API (a trigger runs without the caller's EXECUTE right).
--     NOT revoked: current_workspace_key, current_company_ids, auth_tenant_id, current_user_role (row rules call them
--     as the signed-in person).
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
do $$
declare f text;
begin
  foreach f in array array[
    'public.create_own_tenant_for_new_signup()', 'public.fn_append_audit_log()',
    'public.rls_auto_enable()', 'public.stamp_new_account_app_metadata()'] loop
    if to_regprocedure(f) is not null then
      execute format('revoke execute on function %s from public, anon, authenticated', f);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- READ-ONLY CHECKS (run after this file and after the deploy; nothing here changes data). Paste the results in the PR.
--  1) No rule for signed-out visitors on users (expect 0 rows):
--       select policyname from pg_policies where schemaname = 'public' and tablename = 'users' and 'anon' = any (roles);
--  2) The 35 unused tables have no permissive rule (expect 0 rows):
--       select tablename, policyname from pg_policies where schemaname = 'public' and permissive = 'PERMISSIVE'
--        and tablename in ('advance_filings','agent_ledger_entries','agent_settlements','ai_insights','approval_requests',
--          'approval_rules','audit_log','bl_templates','branches','cha_jobs','commission_rules','consolidations','containers',
--          'dd_slabs','delivery_orders','dg_declarations','document_counters','documents','egm_filings','igm_records',
--          'insurance_policies','integration_logs','lc_records','master_bls','message_templates','messages','number_series',
--          'outbox','parties','quotations','rate_cards','shipping_instructions','transporter_rate_cards','trucking_trips',
--          'webhook_endpoints');
--  3) Exactly one numbering function (expect 1 row: allocate_doc_number(text,text,text,text,integer)):
--       select oid::regprocedure from pg_proc where proname = 'allocate_doc_number';
--  4) The view and the firm-branding rules (expect security_invoker=true, and only "Public read access for firm branding"):
--       select reloptions from pg_class where oid = 'public.v_active_shipments'::regclass;
--       select policyname from pg_policies where schemaname = 'storage' and policyname ilike '%firm branding%';
--  5) Who may call the functions (expect false, false, true):
--       select has_function_privilege('anon', 'public.fn_append_audit_log()', 'execute'),
--              has_function_privilege('anon', 'public.allocate_doc_number(text,text,text,text,integer)', 'execute'),
--              has_function_privilege('anon', 'public.email_is_registered(text)', 'execute');
--  6) Every login still has its users row, and no login's company differs from its row (expect 0 and 0):
--       select count(*) from auth.users a left join public.users u on u.id = a.id where u.id is null;
--       select count(*) from auth.users a join public.users u on u.id = a.id
--        where coalesce(a.raw_app_meta_data ->> 'tenantId', '') ~* '^[0-9a-f-]{36}$' and a.raw_app_meta_data ->> 'tenantId' <> u.tenant_id::text;
-- ---------------------------------------------------------------------------------------------------------------

-- ---------------------------------------------------------------------------------------------------------------
-- UTSAV: one-time Director login move (run by hand once, after reading)
--   Aman approved this on 27-Dec-2026 ("ADD IT"). Run it ONLY after: the backup, the three SQL files, the two function
--   deploys AND the Vercel deploy of this PR (see the PR notes for why the app must be live first).
--   It changes ONE login (info@mapsai.in), and only while the facts still hold: no company in its app_metadata yet, and
--   the company its own users row names has a saved snapshot. It gives that login the company and role its users row
--   already has. No company data, snapshot or users row is changed.
--   Then ask Aman to sign out of info@mapsai.in and sign in again (the company is read from the sign-in token).
--   Undo: update auth.users set raw_app_meta_data = raw_app_meta_data - 'tenantId' - 'role' where lower(email) = 'info@mapsai.in';
--
-- -- 1) check first (read only): expect 1 row, has_company = false, row_company_is_a_snapshot = true
-- select (coalesce(a.raw_app_meta_data->>'tenantId','') <> '') as has_company,
--        exists (select 1 from public.tenant_workspace_state w where w.tenant_id = u.tenant_id::text) as row_company_is_a_snapshot
--   from auth.users a join public.users u on u.id = a.id
--  where lower(a.email) = 'info@mapsai.in';
-- -- 2) the change: give the Director login the company its own users row already names, and its row role
-- update auth.users a
--    set raw_app_meta_data = coalesce(a.raw_app_meta_data, '{}'::jsonb)
--                            || jsonb_build_object('tenantId', u.tenant_id::text, 'role', u.role::text)
--   from public.users u
--  where u.id = a.id
--    and lower(a.email) = 'info@mapsai.in'
--    and coalesce(a.raw_app_meta_data->>'tenantId','') = ''
--    and exists (select 1 from public.tenant_workspace_state w where w.tenant_id = u.tenant_id::text);
-- -- 3) check after (read only): expect tenantId = the users row company, role = super_admin
-- select a.raw_app_meta_data->>'tenantId' = u.tenant_id::text as company_matches_row, a.raw_app_meta_data->>'role' as role
--   from auth.users a join public.users u on u.id = a.id where lower(a.email) = 'info@mapsai.in';
-- ---------------------------------------------------------------------------------------------------------------
