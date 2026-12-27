-- Fix 11 — Part A: the database agrees with the app.
--
-- >>> RUN IN SUPABASE AFTER 20261226000001_fix10.sql (read it first, run it in the SQL editor). <<<
-- Safe to run more than once, and safe whether or not fix10.sql already ran.
-- It DELETES NO DATA and DROPS NO TABLE. Every change checks pg_policies / pg_type / information_schema first.
-- Enums are always cast with ::text before any comparison (no 22P02).
--
-- WHAT THIS DOES (plain English)
--   A5  The signed-in person's role: the company users row first, then the trusted app_metadata role, and when NEITHER
--       says anything the login is treated as a CUSTOMER (least access), never as staff.
--   A6  users.role becomes text (it was the enum user_role) so a company's own roles ("custom_docs_team") can be saved;
--       a CHECK keeps it to the 5 fixed roles or custom_<letters/digits/_>. Old rows are not rewritten or re-checked.
--   A1  Staff can always read and save their own company snapshot: if tenant_workspace_state has no permissive rule for
--       select/insert/update, one is added (own company only). The own-company restrictive rule is made sure of too.
--   A2  If an older run left "round8c_own_company_only" RESTRICTIVE with no permissive rule beside it on users or tenants
--       (which locks staff out of them), it is made PERMISSIVE again, with the very same condition. No other table
--       (Fix 12 S3: the unused tables stay locked).
--   A4  A Customer login can no longer read or change the company through the API:
--         users: only its own row, and it may change only its own name;  tenants: read only;
--         parties, the audit log, and the company files bucket (workspace-files): nothing at all.
--       A Customer reads its own data only through the customer-portal Edge Function (service role, server-side).
--   A9  Document number counters on the server: table tenant_doc_counters + function allocate_doc_number(). Two people
--       issuing at the same moment always get different numbers; the first call starts after the highest number
--       already used in the company snapshot (the app passes it), so nothing is ever reused.
--   B6  The invoice-number check on save also refuses a NEW invoice that reuses a number already stored, and accepts the
--       separate debit-note (/DN/) and proforma (/PF/) series. The prefix rule is ^[A-Za-z0-9]+  (the app uses the same
--       pattern: src/lib/docNumbers.ts SERIES_PREFIX_PATTERN).

-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- A6. users.role: enum -> text (custom roles), with a CHECK for new writes
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  col_type text;
  col_default text;
  default_value text;
begin
  select c.udt_name, c.column_default into col_type, col_default
    from information_schema.columns c
   where c.table_schema = 'public' and c.table_name = 'users' and c.column_name = 'role';
  if col_type is null then
    raise notice 'fix11 A6: public.users.role not found, skipped';
    return;
  end if;
  if col_type = 'user_role' then
    begin
      default_value := substring(coalesce(col_default, '') from '''([^'']*)''');
      if col_default is not null then
        execute 'alter table public.users alter column role drop default';
      end if;
      execute 'alter table public.users alter column role type text using role::text';
      if default_value is not null then
        execute format('alter table public.users alter column role set default %L', default_value);
      end if;
      raise notice 'fix11 A6: public.users.role changed from user_role to text (values kept as they were)';
    exception when others then
      raise notice 'fix11 A6: could NOT change public.users.role to text (%). Custom-role logins stay limited until this is fixed.', sqlerrm;
    end;
  end if;
end $$;

do $$
begin
  if exists (select 1 from information_schema.columns c
              where c.table_schema = 'public' and c.table_name = 'users' and c.column_name = 'role' and c.udt_name = 'text')
     and not exists (select 1 from pg_constraint where conname = 'fix11_users_role_allowed' and conrelid = 'public.users'::regclass) then
    -- NOT VALID: existing rows are never re-checked or rewritten (R3); every new or changed row must pass.
    alter table public.users add constraint fix11_users_role_allowed
      check (role is null or role in ('super_admin', 'operations', 'finance', 'sales', 'customer') or role ~ '^custom_[a-z0-9_]{1,40}$')
      not valid;
  end if;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- A5. current_user_role(): unknown = customer (least access)
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public, auth
as $$
  select coalesce(
    (select nullif(btrim(u.role::text), '') from public.users u where u.id = auth.uid() limit 1),
    nullif(btrim(coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '')), ''),
    'customer'
  )
$$;

-- A login that has no users row yet (its first sign-in creates it from the browser) must not be able to write its own
-- row with a higher role than the one the Super Admin gave it: the trusted app_metadata role wins on that insert.
-- Fix 12 S2: nor may it put that row in ANOTHER company. A browser insert of a NEW own row must carry the login's own
-- workspace key as its company (a new sign-up: its own id), or, for the demo workspace (key 'INMUN1'), the demo company
-- (00000000-0000-0000-0000-000000000001 or the tenant whose code is 'INMUN1'). Otherwise it is refused (42501).
-- Its status is always 'active'. The service role (admin-users Edge Function) and the SQL editor are not touched.
-- The app's sign-in "upsert" of an EXISTING row also fires this INSERT trigger (with tenant_id left out); that one turns
-- into an update of the existing row, which protect_user_identity_columns() already guards, so it is let through here.
create or replace function public.fix11_users_insert_guard()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  app_role text := nullif(btrim(coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '')), '');
  ws_key   text;
  demo_id  text;
begin
  if coalesce(auth.role(), '') in ('authenticated', 'anon') and new.id = auth.uid() then
    if app_role is not null then
      new.role := app_role;
    end if;
    if exists (select 1 from public.users u where u.id = new.id) then
      return new; -- an upsert of the existing row: the update rules apply, not this one
    end if;
    ws_key := public.current_workspace_key();
    select t.id::text into demo_id from public.tenants t where t.code = 'INMUN1' limit 1;
    if new.tenant_id is null
       or not (new.tenant_id::text = ws_key
               or (ws_key = 'INMUN1'
                   and (new.tenant_id::text = '00000000-0000-0000-0000-000000000001'
                        or (demo_id is not null and new.tenant_id::text = demo_id)))) then
      raise exception 'Your company is set by the company Super Admin.' using errcode = '42501';
    end if;
    new.status := 'active';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_fix11_users_insert_guard on public.users;
create trigger trg_fix11_users_insert_guard
  before insert on public.users
  for each row execute function public.fix11_users_insert_guard();

-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- A1. tenant_workspace_state: staff always have a permissive own-company rule
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  has_select boolean;
  has_insert boolean;
  has_update boolean;
begin
  if to_regclass('public.tenant_workspace_state') is null then
    raise notice 'fix11 A1: tenant_workspace_state not found, skipped';
    return;
  end if;
  select bool_or(cmd in ('ALL', 'SELECT')), bool_or(cmd in ('ALL', 'INSERT')), bool_or(cmd in ('ALL', 'UPDATE'))
    into has_select, has_insert, has_update
    from pg_policies
   where schemaname = 'public' and tablename = 'tenant_workspace_state' and permissive = 'PERMISSIVE'
     and roles && array['authenticated', 'public']::name[];
  if not (coalesce(has_select, false) and coalesce(has_insert, false) and coalesce(has_update, false)) then
    drop policy if exists fix11_staff_own_workspace on public.tenant_workspace_state;
    create policy fix11_staff_own_workspace on public.tenant_workspace_state
      as permissive
      for all
      to authenticated
      using (tenant_id::text = public.current_workspace_key())
      with check (tenant_id::text = public.current_workspace_key());
    raise notice 'fix11 A1: permissive own-company rule added on tenant_workspace_state';
  end if;
  -- Own-company isolation is always AND-ed in, whatever permissive rule exists (a hand-made "true" rule included).
  -- (A3: the same name and rule as round8, so re-running round8 later recreates it identically — one run = two runs)
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'tenant_workspace_state'
                  and permissive = 'RESTRICTIVE' and policyname in ('round8_own_workspace_only', 'fix11_own_workspace_only')) then
    create policy round8_own_workspace_only on public.tenant_workspace_state
      as restrictive
      for all
      to authenticated
      using (tenant_id::text = public.current_workspace_key())
      with check (tenant_id::text = public.current_workspace_key());
  end if;
  execute 'alter table public.tenant_workspace_state enable row level security';
end $$;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- A2. round8c_own_company_only must not be the only (restrictive) rule on a table THE APP USES
--     Fix 12 S3: only on users and tenants (an allow-list), never on any other table. A table that has only the
--     restrictive own-company rule and no permissive rule is LOCKED: no login can read, change or delete it through the
--     API. That is the safe state for the tables the app does not use (audit_log, webhook_endpoints, outbox, parties
--     and the rest; the app keeps its records in the company snapshot). Opening them would let any login of a company,
--     a Customer included, read and delete them.
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  r record;
begin
  for r in
    select p.tablename, p.qual, p.with_check
      from pg_policies p
     where p.schemaname = 'public' and p.policyname = 'round8c_own_company_only' and p.permissive = 'RESTRICTIVE'
       and p.tablename = any (array['users', 'tenants'])
       and not exists (select 1 from pg_policies o
                        where o.schemaname = 'public' and o.tablename = p.tablename and o.permissive = 'PERMISSIVE')
  loop
    execute format('drop policy if exists round8c_own_company_only on public.%I', r.tablename);
    execute format('create policy round8c_own_company_only on public.%I as permissive for all to authenticated using (%s) with check (%s)',
                   r.tablename, r.qual, coalesce(r.with_check, r.qual));
    raise notice 'fix11 A2: round8c_own_company_only on public.% made permissive again (same condition)', r.tablename;
  end loop;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- A4. A Customer login: own users row only (name only), tenants read only, no parties / audit / company files.
--     RESTRICTIVE = AND-ed with the existing company rules, so staff access is unchanged.
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
do $$
begin
  if to_regclass('public.users') is not null then
    drop policy if exists fix11_customer_own_user_row on public.users;
    create policy fix11_customer_own_user_row on public.users
      as restrictive for all to authenticated
      using (public.current_user_role() <> 'customer' or id = auth.uid())
      with check (public.current_user_role() <> 'customer' or id = auth.uid());
    drop policy if exists fix11_customer_no_user_delete on public.users;
    create policy fix11_customer_no_user_delete on public.users
      as restrictive for delete to authenticated
      using (public.current_user_role() <> 'customer');
  end if;

  if to_regclass('public.tenants') is not null then
    drop policy if exists fix11_customer_tenants_no_insert on public.tenants;
    create policy fix11_customer_tenants_no_insert on public.tenants
      as restrictive for insert to authenticated
      with check (public.current_user_role() <> 'customer');
    drop policy if exists fix11_customer_tenants_no_update on public.tenants;
    create policy fix11_customer_tenants_no_update on public.tenants
      as restrictive for update to authenticated
      using (public.current_user_role() <> 'customer')
      with check (public.current_user_role() <> 'customer');
    drop policy if exists fix11_customer_tenants_no_delete on public.tenants;
    create policy fix11_customer_tenants_no_delete on public.tenants
      as restrictive for delete to authenticated
      using (public.current_user_role() <> 'customer');
  end if;

  if to_regclass('public.parties') is not null then
    drop policy if exists fix11_no_customer_parties on public.parties;
    create policy fix11_no_customer_parties on public.parties
      as restrictive for all to authenticated
      using (public.current_user_role() <> 'customer')
      with check (public.current_user_role() <> 'customer');
  end if;

  if to_regclass('public.tenant_audit_events') is not null then
    drop policy if exists fix11_no_customer_audit on public.tenant_audit_events;
    create policy fix11_no_customer_audit on public.tenant_audit_events
      as restrictive for all to authenticated
      using (public.current_user_role() <> 'customer')
      with check (public.current_user_role() <> 'customer');
  end if;

  if to_regclass('storage.objects') is not null then
    drop policy if exists fix11_no_customer_workspace_files on storage.objects;
    create policy fix11_no_customer_workspace_files on storage.objects
      as restrictive for all to authenticated
      using (bucket_id <> 'workspace-files' or public.current_user_role() <> 'customer')
      with check (bucket_id <> 'workspace-files' or public.current_user_role() <> 'customer');
  end if;
end $$;

-- A Customer may change only its own NAME on its users row. Every other column keeps its stored value (the sign-in
-- profile upsert therefore never fails, it just cannot change anything else).
create or replace function public.fix11_customer_users_update_guard()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare new_name text;
begin
  if coalesce(auth.role(), '') in ('authenticated', 'anon') and public.current_user_role() = 'customer' then
    new_name := new.name;
    new := old;
    new.name := new_name;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_fix11_customer_users_update_guard on public.users;
create trigger trg_fix11_customer_users_update_guard
  before update on public.users
  for each row execute function public.fix11_customer_users_update_guard();

-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- A9. Document number counters on the server
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
create table if not exists public.tenant_doc_counters (
  tenant_id text not null,
  doc_type text not null,
  fy text not null,
  prefix text not null,
  next_no integer not null,
  updated_at timestamptz default now(),
  primary key (tenant_id, doc_type, fy, prefix)
);

alter table public.tenant_doc_counters enable row level security;

drop policy if exists fix11_doc_counters_own_company on public.tenant_doc_counters;
create policy fix11_doc_counters_own_company on public.tenant_doc_counters
  as permissive for all to authenticated
  using (tenant_id = public.current_workspace_key() and public.current_user_role() <> 'customer')
  with check (tenant_id = public.current_workspace_key() and public.current_user_role() <> 'customer');

-- Returns the number to use (1, 2, 3 ...). p_seed_max = the highest number of this series already in the company
-- snapshot, so the first call on a new server series starts after the existing documents. Never reuses a number.
create or replace function public.allocate_doc_number(
  p_tenant_id text,
  p_doc_type text,
  p_fy text,
  p_prefix text,
  p_seed_max integer default 0
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  if auth.uid() is null then
    raise exception 'allocate_doc_number: sign in first.' using errcode = '42501';
  end if;
  if coalesce(p_tenant_id, '') = '' or p_tenant_id <> public.current_workspace_key() then
    raise exception 'allocate_doc_number: you can only number documents of your own company.' using errcode = '42501';
  end if;
  if public.current_user_role() = 'customer' then
    raise exception 'allocate_doc_number: a customer login cannot issue document numbers.' using errcode = '42501';
  end if;
  if coalesce(btrim(p_doc_type), '') = '' then
    raise exception 'allocate_doc_number: document type missing.' using errcode = '22023';
  end if;
  insert into public.tenant_doc_counters as c (tenant_id, doc_type, fy, prefix, next_no, updated_at)
  values (p_tenant_id, upper(btrim(p_doc_type)), coalesce(p_fy, ''), coalesce(p_prefix, ''), greatest(coalesce(p_seed_max, 0), 0) + 1, now())
  on conflict (tenant_id, doc_type, fy, prefix)
  do update set next_no = greatest(c.next_no, coalesce(p_seed_max, 0)) + 1, updated_at = now()
  returning next_no into n;
  return n;
end;
$$;

revoke all on function public.allocate_doc_number(text, text, text, text, integer) from public, anon;
grant execute on function public.allocate_doc_number(text, text, text, text, integer) to authenticated;

-- A8: the customer-portal Edge Function (service role, no user session) numbers a shipping instruction a customer
-- sends. Same counter, same rule; only the service role may call this one (never a browser login).
create or replace function public.allocate_doc_number_service(
  p_tenant_id text,
  p_doc_type text,
  p_fy text,
  p_prefix text,
  p_seed_max integer default 0
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  -- Fix 12 S4: inside a SECURITY DEFINER function current_user is always the owner, so it cannot tell who called.
  -- Allowed: the service role (its JWT says so), or no request JWT at all (the SQL editor). Every browser login is refused.
  if not (coalesce(auth.role(), '') = 'service_role'
          or nullif(current_setting('request.jwt.claims', true), '') is null) then
    raise exception 'allocate_doc_number_service: server only.' using errcode = '42501';
  end if;
  if coalesce(btrim(p_tenant_id), '') = '' or coalesce(btrim(p_doc_type), '') = '' then
    raise exception 'allocate_doc_number_service: company or document type missing.' using errcode = '22023';
  end if;
  insert into public.tenant_doc_counters as c (tenant_id, doc_type, fy, prefix, next_no, updated_at)
  values (p_tenant_id, upper(btrim(p_doc_type)), coalesce(p_fy, ''), coalesce(p_prefix, ''), greatest(coalesce(p_seed_max, 0), 0) + 1, now())
  on conflict (tenant_id, doc_type, fy, prefix)
  do update set next_no = greatest(c.next_no, coalesce(p_seed_max, 0)) + 1, updated_at = now()
  returning next_no into n;
  return n;
end;
$$;

revoke all on function public.allocate_doc_number_service(text, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.allocate_doc_number_service(text, text, text, text, integer) to service_role;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- A3. One run = two runs. round8c adds its own-company rule to EVERY table with a tenant_id when it runs. Tables made
--     after it (tracking links, audit log, number counters) only got that rule if round8c was run again later. Add the
--     same restrictive rule here once, so the database is the same whether or not older files are re-run.
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  t text;
begin
  if to_regprocedure('public.current_company_ids()') is null then
    raise notice 'fix11 A3: current_company_ids() missing (round8c not run); skipped';
    return;
  end if;
  foreach t in array array['customer_portal_tokens', 'tenant_audit_events', 'tenant_doc_counters'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    if exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'round8c_own_company_only') then
      continue;
    end if;
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy round8c_own_company_only on public.%I as %s for all to authenticated using (tenant_id::text = any (public.current_company_ids())) with check (tenant_id::text = any (public.current_company_ids()))',
      t,
      case when exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t and p.permissive = 'PERMISSIVE')
           then 'restrictive' else 'permissive' end);
  end loop;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
-- B6. Invoice numbers on save: a NEW invoice may not reuse a stored number; /DN/ and /PF/ series accepted.
--     Same function name as round7_d (create or replace); the trigger is unchanged.
--     Prefix pattern ^[A-Za-z0-9]+ (src/lib/docNumbers.ts SERIES_PREFIX_PATTERN uses the same one).
-- ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
create or replace function public.tg_workspace_check_invoice_numbers()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  problem text;
begin
  with new_inv as (
    select coalesce(x ->> 'id', '') as rid,
           btrim(x ->> 'invoiceNumber') as num,
           coalesce(x ->> 'invoiceType', '') as inv_type
      from jsonb_array_elements(coalesce(new.payload -> 'invoices', '[]'::jsonb)) x
     where coalesce(btrim(x ->> 'invoiceNumber'), '') <> ''
  ),
  old_inv as (
    select coalesce(x ->> 'id', '') as rid, upper(btrim(x ->> 'invoiceNumber')) as num
      from jsonb_array_elements(
             case when tg_op = 'UPDATE' then coalesce(old.payload -> 'invoices', '[]'::jsonb) else '[]'::jsonb end
           ) x
     where coalesce(btrim(x ->> 'invoiceNumber'), '') <> ''
  ),
  -- fresh = a record that is new, or whose number changed (old records that break the rules never block a save)
  fresh as (
    select n.rid, n.num, n.inv_type
      from new_inv n
     where not exists (select 1 from old_inv o where o.rid = n.rid and o.num = upper(n.num))
  ),
  checked as (
    select f.num,
           case
             when exists (select 1 from old_inv o where o.num = upper(f.num) and o.rid <> f.rid)
               then format('Invoice number %s is already used by another document.', f.num)
             when f.num !~ '^[A-Za-z0-9]+/[0-9]{2}-[0-9]{2}/((CN|DN|PF)/)?[0-9]{4,}$'
               then format('Invoice number %s is not in the series format PREFIX/26-27/0001.', f.num)
             when (f.inv_type = 'Credit Note') <> (f.num ~ '/CN/[0-9]{4,}$')
               then format('Invoice number %s is in the wrong series (credit notes use /CN/, invoices do not).', f.num)
             when f.num ~ '/DN/[0-9]{4,}$' and f.inv_type <> 'Debit Note'
               then format('Invoice number %s is in the debit-note series but the document is not a debit note.', f.num)
             when f.num ~ '/PF/[0-9]{4,}$' and f.inv_type <> 'Proforma'
               then format('Invoice number %s is in the proforma series but the document is not a proforma.', f.num)
             when (select count(*) from new_inv d where upper(d.num) = upper(f.num)) > 1
               then format('Invoice number %s is used more than once.', f.num)
           end as msg
      from fresh f
  )
  select msg into problem from checked where msg is not null limit 1;

  if problem is not null then
    raise exception '%', problem using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

do $$
begin
  if to_regclass('public.tenant_workspace_state') is not null then
    drop trigger if exists trg_workspace_check_invoice_numbers on public.tenant_workspace_state;
    create trigger trg_workspace_check_invoice_numbers
      before insert or update of payload on public.tenant_workspace_state
      for each row execute function public.tg_workspace_check_invoice_numbers();
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- READ-ONLY CHECKS (not run automatically; nothing here changes data)
--   select tablename, policyname, permissive, cmd from pg_policies where schemaname in ('public','storage') order by 1, 2;
--   select data_type, udt_name from information_schema.columns where table_schema='public' and table_name='users' and column_name='role';
--   select * from public.tenant_doc_counters order by tenant_id, doc_type, fy;
-- ---------------------------------------------------------------------------------------------------------------
