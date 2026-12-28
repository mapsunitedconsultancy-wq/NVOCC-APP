-- ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
-- FIX 14: SYNC. Run this in the Supabase SQL editor AFTER 20261228000001_fix13_impress.sql, as ONE run.
--
-- It is safe to run twice. It changes NO company data and NO login row. The only part that would change a login is
-- at the very bottom, commented out, for Utsav to run only if Aman says yes.
--
-- What it does, in plain words:
--   1. A login that a Super Admin REMOVED, or TURNED OFF, now really loses access. Until today the database ignored
--      both: public.users.deleted_at was never read by anything, and `status` was checked only by the customer portal,
--      so a removed or turned-off person kept working exactly as before and still showed in Settings > Users.
--   2. public.organizations could be read AND written by any signed-in person of ANY company (one policy, "true").
--      The app never uses that table; it is now locked to its own company like every other company table.
--   3. The invoice-number check no longer slows every save (a company with about 2,000 invoices could not save any more).
--   4. Three old functions that run with the owner's rights get a fixed search path (Supabase's security check).
--   5. Read-only checks at the bottom prove all four, with the answer you should see written next to each.
-- ═══════════════════════════════════════════════════════════════════════════════════════════════════════════

-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────
-- 1. Fix 14 S6: ONE answer to "who is this login", in the app, in both Edge Functions and here.
--
--    The order every copy uses: the company users row, then app_metadata, then Customer (least access).
--    A role is never worked out from an email address (the app alone used to do that; it no longer does).
--    New here: a users row with deleted_at set, or a status that is not 'active', gives NO access at all.
-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────

-- True when the signed-in login has a company row that says it was removed or turned off.
-- SECURITY DEFINER, so it reads public.users without row-level security and cannot recurse into the policies.
create or replace function public.current_account_blocked()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
      from public.users u
     where u.id = auth.uid()
       and (u.deleted_at is not null
            or lower(btrim(coalesce(u.status::text, 'active'))) <> 'active')
  )
$$;

comment on function public.current_account_blocked() is
  'Fix 14 S6: true when this login''s company row is removed (deleted_at) or not active. Same rule as the app''s '
  'trustedAccountState() and the Edge Functions'' accountBlockedReason().';

-- The role: removed or turned off = customer. Otherwise the users row, then app_metadata, then customer.
-- `u.role` is text on the live project and an enum on some copies, so it is cast with ::text before coalesce
-- (the fix 10 lesson: coalesce on an enum raises 22P02).
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public, auth
as $$
  select case
    when public.current_account_blocked() then 'customer'
    else coalesce(
      (select nullif(btrim(u.role::text), '')
         from public.users u
        where u.id = auth.uid()
          and u.deleted_at is null
        limit 1),
      nullif(btrim(coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '')), ''),
      'customer'
    )
  end
$$;

-- The company key. Unchanged except for the first line: a removed or turned-off login belongs to no company, so every
-- company policy that compares against it refuses the row. (Falling through to the login's own id would instead give
-- it a brand-new empty company, which is worse.)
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
  -- Fix 14 S6: removed or turned off = no company at all.
  if public.current_account_blocked() then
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
  select pu.tenant_id::text into row_t
    from public.users pu
   where pu.id = auth.uid() and pu.deleted_at is null
   limit 1;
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

-- The companies this login may touch. Unchanged except that a removed row no longer contributes a company.
create or replace function public.current_company_ids()
returns text[]
language sql
stable
security definer
set search_path = public, auth
as $$
  select array_remove(array[
    public.current_workspace_key(),
    (select u.tenant_id::text
       from public.users u
      where u.id = auth.uid()
        and u.deleted_at is null
        and lower(btrim(coalesce(u.status::text, 'active'))) = 'active'
      limit 1),
    case when public.current_workspace_key() = 'INMUN1'
         then (select t.id::text from public.tenants t where t.code = 'INMUN1' limit 1)
    end
  ], null)
$$;

-- These are helper functions for the policies, not something a browser should be able to call directly.
do $$
begin
  revoke all on function public.current_account_blocked() from anon, authenticated;
exception when others then
  raise notice 'current_account_blocked: grants left as they were (%)', sqlerrm;
end $$;


-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────
-- 1b. Fix 14 S6 / X4: "Remove login" stops erasing the row.
--
--     Until today admin-users > delete_user ran a real DELETE on public.users. That is why audit_log shows three
--     users rows erased on 27-Dec (the Director login and the demo logins): they are gone for good, and reports that
--     named them can no longer look the person up. From fix 14 the function marks the row removed (deleted_at) and
--     turns it off instead, and deletes only the sign-in itself, so access ends at once and the record is kept.
--
--     For that to work the "one email per company" rule must apply to LIVE rows only, otherwise a removed email could
--     never be used again. The index below is the same rule, limited to rows that are not removed.
-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.users') is null then
    raise notice 'public.users does not exist here: step 1b skipped';
    return;
  end if;

  alter table public.users add column if not exists deleted_at timestamptz;

  -- On the live project this rule is a UNIQUE CONSTRAINT (not a plain index), so it has to be dropped as a constraint.
  -- Some copies have it as an index instead. Both are handled, and a rule that is already limited to live rows is left
  -- alone, so this file is safe to run twice.
  if exists (select 1 from pg_constraint where conname = 'uq_tenant_user_email' and conrelid = 'public.users'::regclass) then
    execute 'alter table public.users drop constraint uq_tenant_user_email';
    raise notice 'users: the old email rule (every row) was removed';
  elsif exists (
    select 1 from pg_index ix join pg_class i on i.oid = ix.indexrelid join pg_class t on t.oid = ix.indrelid
     where i.relname = 'uq_tenant_user_email' and t.relname = 'users' and ix.indpred is null
  ) then
    execute 'drop index public.uq_tenant_user_email';
    raise notice 'users: the old email rule (every row) was removed';
  end if;

  if not exists (select 1 from pg_class where relname = 'uq_tenant_user_email' and relkind = 'i') then
    execute 'create unique index uq_tenant_user_email on public.users (tenant_id, email) where deleted_at is null';
    raise notice 'users: one email per company now counts only logins that have not been removed';
  else
    raise notice 'users: the live-rows-only email rule is already in place';
  end if;
end $$;

-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────
-- 2. Fix 14 S13: lock public.organizations.
--
--    It had exactly one policy: ALL, for every signed-in person, using (true) with check (true). So anybody signed in
--    to ANY company could read, change and delete every row in it. The app never reads or writes this table
--    (src/lib/dbContract.ts lists it under DB_TABLES_NOT_USED), so locking it changes nothing anyone uses.
-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.organizations') is null then
    raise notice 'public.organizations does not exist here: step 2 skipped';
    return;
  end if;

  execute 'alter table public.organizations enable row level security';
  execute 'revoke all on table public.organizations from anon';

  -- the old wide-open policy
  execute 'drop policy if exists "Allow authenticated read/write organizations" on public.organizations';

  -- nothing in the app uses this table, so nothing is given back: staff of a company may read their own row only.
  execute 'drop policy if exists fix14_organizations_own_company on public.organizations';
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'organizations' and column_name = 'tenant_id'
  ) then
    execute $pol$
      create policy fix14_organizations_own_company on public.organizations
        for select to authenticated
        using (tenant_id::text = any (public.current_company_ids())
               and public.current_user_role() <> 'customer')
    $pol$;
    raise notice 'organizations: locked to the signed-in person''s own company (read only)';
  else
    raise notice 'organizations: no tenant_id column, so no policy was added; the table is now closed to the app';
  end if;
end $$;

-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────
-- 2b. Fix 14 T6: the invoice-number check no longer slows every save.
--
--    The check runs on every save of a company's data. It compared every invoice with every other invoice, so a
--    company with 3,000 invoices waited 15 seconds for ANY edit, and the database refuses a save after 8 seconds:
--    at about 2,000 invoices the company could not save anything any more. It now reads the list once (a fraction of a
--    second). The rules and the messages are exactly the same as in fix 11 B6.
-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.tg_workspace_check_invoice_numbers()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  problem text;
begin
  -- the invoices did not change: nothing to check (most saves)
  if tg_op = 'UPDATE' and (new.payload -> 'invoices') is not distinct from (old.payload -> 'invoices') then
    return new;
  end if;

  with listed as (
    select 'new'::text as side, t.ord, coalesce(t.x ->> 'id', '') as rid, btrim(t.x ->> 'invoiceNumber') as num,
           coalesce(t.x ->> 'invoiceType', '') as inv_type
      from jsonb_array_elements(coalesce(new.payload -> 'invoices', '[]'::jsonb)) with ordinality t(x, ord)
     where coalesce(btrim(t.x ->> 'invoiceNumber'), '') <> ''
    union all
    select 'old', t.ord, coalesce(t.x ->> 'id', ''), btrim(t.x ->> 'invoiceNumber'), ''
      from jsonb_array_elements(case when tg_op = 'UPDATE' then coalesce(old.payload -> 'invoices', '[]'::jsonb) else '[]'::jsonb end)
           with ordinality t(x, ord)
     where coalesce(btrim(t.x ->> 'invoiceNumber'), '') <> ''
  ),
  counted as (
    select l.*,
           count(*) filter (where l.side = 'old') over (partition by upper(l.num), l.rid) as stored_same_record,
           count(*) filter (where l.side = 'old') over (partition by upper(l.num))        as stored_same_number,
           count(*) filter (where l.side = 'new') over (partition by upper(l.num))        as sent_same_number
      from listed l
  ),
  -- fresh = a record that is new, or whose number changed (old records that break the rules never block a save)
  fresh as (select * from counted where side = 'new' and stored_same_record = 0),
  checked as (
    select f.ord,
           case
             when f.stored_same_number > 0
               then format('Invoice number %s is already used by another document.', f.num)
             when f.num !~ '^[A-Za-z0-9]+/[0-9]{2}-[0-9]{2}/((CN|DN|PF)/)?[0-9]{4,}$'
               then format('Invoice number %s is not in the series format PREFIX/26-27/0001.', f.num)
             when (f.inv_type = 'Credit Note') <> (f.num ~ '/CN/[0-9]{4,}$')
               then format('Invoice number %s is in the wrong series (credit notes use /CN/, invoices do not).', f.num)
             when f.num ~ '/DN/[0-9]{4,}$' and f.inv_type <> 'Debit Note'
               then format('Invoice number %s is in the debit-note series but the document is not a debit note.', f.num)
             when f.num ~ '/PF/[0-9]{4,}$' and f.inv_type <> 'Proforma'
               then format('Invoice number %s is in the proforma series but the document is not a proforma.', f.num)
             when f.sent_same_number > 1
               then format('Invoice number %s is used more than once.', f.num)
           end as msg
      from fresh f
  )
  select msg into problem from checked where msg is not null order by ord limit 1;

  if problem is not null then
    raise exception '%', problem using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────
-- 2c. Fix 14 S13: three old functions that run with the owner's rights now always look in the right schemas.
--
--    Supabase's own security check lists them ("function search_path mutable"). Without a fixed search path somebody
--    could, in theory, make them read a look-alike table. Nothing about what they do changes.
-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prosecdef
       and p.proname in ('auth_tenant_id', 'auth_party_id', 'fn_append_audit_log')
  loop
    execute format('alter function %s set search_path = public, auth', f);
  end loop;
end $$;

-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────
-- 3. READ-ONLY CHECKS. Run each one and paste the answer to Aman. Nothing below changes anything.
-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────

-- 3.1 The four identity functions are all present.               Expect: 4 rows.
select p.proname, pg_get_function_result(p.oid) as returns
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('current_account_blocked', 'current_user_role', 'current_workspace_key', 'current_company_ids')
 order by p.proname;

-- 3.2 Every identity function reads public.users.deleted_at now.  Expect: all four say true.
select p.proname,
       position('deleted_at' in pg_get_functiondef(p.oid)) > 0 as reads_deleted_at
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('current_account_blocked', 'current_user_role', 'current_workspace_key', 'current_company_ids')
 order by p.proname;

-- 3.3 No login is locked out by this change.                     Expect: removed = 0 and not_active = 0.
--     (If either is not 0, those people were ALREADY meant to be removed or turned off: they lose access, which is
--      the point of the change. Check the names with Aman before you tell him it is done.)
select count(*) filter (where deleted_at is not null)                                   as removed,
       count(*) filter (where lower(btrim(coalesce(status::text,'active'))) <> 'active') as not_active,
       count(*)                                                                          as total_logins
  from public.users;

-- 3.4 organizations is no longer open to everyone.                Expect: 0 rows (no "true/true" policy left).
select policyname, cmd, qual::text, with_check::text
  from pg_policies
 where schemaname = 'public' and tablename = 'organizations'
   and coalesce(qual::text,'') = 'true' and coalesce(with_check::text,'') = 'true';

-- 3.4b The email rule now counts live logins only.          Expect: 1 row, and applies_to_live_rows_only = true.
select i.relname as index_name, ix.indpred is not null as applies_to_live_rows_only
  from pg_index ix join pg_class i on i.oid = ix.indexrelid join pg_class t on t.oid = ix.indrelid
 where t.relname = 'users' and i.relname = 'uq_tenant_user_email';

-- 3.4c The invoice-number check reads the list once.          Expect: 1 row, true.
select prosrc like '%stored_same_record%' as reads_the_list_once from pg_proc where proname = 'tg_workspace_check_invoice_numbers';

-- 3.4d No function with the owner's rights is left without a fixed search path.      Expect: 0 rows.
select p.oid::regprocedure as owner_rights_function_without_search_path
  from pg_proc p left join pg_depend d on d.objid = p.oid and d.deptype = 'e'
 where p.pronamespace = 'public'::regnamespace and p.prosecdef and d.objid is null
   and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%');

-- 3.5 Every company table still has its own-company rule.         Expect: 0 rows.
select c.relname as table_without_company_rule
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
   and c.relname in ('tenant_workspace_state', 'tenant_audit_events', 'users', 'tenants')
   and not exists (
     select 1 from pg_policies p
      where p.schemaname = 'public' and p.tablename = c.relname and p.permissive = 'RESTRICTIVE'
   );

-- 3.6 The two copies of each login's role, side by side.          Expect: 0 rows once they agree.
--     This is the drift in LIVE FACT F6. It is a READ. It changes nothing.
select u.id,
       u.role::text                                   as role_in_users_row,
       au.raw_app_meta_data ->> 'role'                 as role_in_app_metadata,
       (au.raw_app_meta_data ->> 'tenantId') is not null as app_metadata_has_company
  from public.users u
  join auth.users au on au.id = u.id
 where u.deleted_at is null
   and coalesce(nullif(btrim(u.role::text), ''), '') is distinct from
       coalesce(nullif(btrim(au.raw_app_meta_data ->> 'role'), ''), '');

-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────
-- 4. OPTIONAL, AND ONLY IF AMAN SAYS YES. Nothing above touches a login row; this would.
--
--    Check 3.6 lists logins whose role is stored twice and the two copies disagree. The app, both Edge Functions and
--    the database all read the users row FIRST, so the users row is the one in charge and everybody already agrees on
--    the answer. The second copy is only a leftover, and from fix 14 on the admin-users function writes both copies
--    together so they cannot drift again.
--
--    Running the line below copies the users row's role into app_metadata for those logins, so the two match. It is
--    safe (it lowers nobody's access: the row already decides) but it DOES change auth.users, so it is left commented
--    out. Take a backup first. After running it the person must sign out and in again for their new token.
--
--    To run it: delete the two dashes at the start of each of the five lines, run them, then run check 3.6 again and
--    expect 0 rows.
--
-- update auth.users au
--    set raw_app_meta_data = coalesce(au.raw_app_meta_data, '{}'::jsonb)
--                            || jsonb_build_object('role', nullif(btrim(u.role::text), ''))
--   from public.users u
--  where u.id = au.id and u.deleted_at is null
--    and coalesce(nullif(btrim(u.role::text), ''), '') is distinct from coalesce(nullif(btrim(au.raw_app_meta_data ->> 'role'), ''), '');

do $$ begin raise notice 'Fix 14 SQL finished. Now run the read-only checks in part 3 and send the answers to Aman.'; end $$;
