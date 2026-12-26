-- Round 8c: one company must never see or change another company's rows (database side).
--
-- >>> MUST BE RUN IN SUPABASE AFTER MERGING (developer: read it first, run it in the SQL editor). <<<
-- It changes NO existing row. It only adds access rules. It is safe to run more than once
-- (Fix 11 A2: a second run no longer turns the only permissive rule into a restrictive one).
--
-- Run 20261214000001_round8_new_signup_own_tenant.sql first (it creates public.current_workspace_key()).
--
-- What it does
--   1. public.current_company_ids(): the list of company ids the signed-in person is allowed to touch:
--        - their workspace key (public.current_workspace_key(): 'INMUN1' for the demo logins, their own id for a new sign-up)
--        - the company id saved on their row in public.users
--        - for the demo workspace only: the id of the tenant whose code is 'INMUN1'
--   2. For EVERY table in the "public" schema that has a tenant_id column (and for public.tenants by id):
--        - if row-level security is already ON  -> add one extra RESTRICTIVE rule "round8c_own_company_only"
--          (it is AND-ed with the rules that already exist, so it can only make access narrower)
--        - if row-level security is OFF         -> switch it ON and add one rule "round8c_own_company_only" that lets a
--          signed-in person read/write only rows of their own company.
--      Tables skipped on purpose: tenant_workspace_state (already handled in the round 8 file), ports (shared list of ports).
--      The server "service role" key is never affected by row-level security.
--   3. Prints (RAISE NOTICE) the name of every table it touched, so the developer can check the list.
--
-- Existing records, including everything in the demo company INMUN1, are NOT deleted, moved or edited.
-- Demo logins (@mapsfreight.com, info@mapsai.in) still see all demo data because their workspace key is 'INMUN1'.

create or replace function public.current_company_ids()
returns text[]
language sql
stable
security definer
set search_path = public, auth
as $$
  select array_remove(array[
    public.current_workspace_key(),
    (select u.tenant_id::text from public.users u where u.id = auth.uid() limit 1),
    case when public.current_workspace_key() = 'INMUN1'
         then (select t.id::text from public.tenants t where t.code = 'INMUN1' limit 1)
    end
  ], null)
$$;

do $$
declare
  r record;
  col text;
  expr text;
  as_permissive boolean;
begin
  for r in
    select c.relname as tbl, c.relrowsecurity as rls_on,
           exists (select 1 from information_schema.columns k
                   where k.table_schema = 'public' and k.table_name = c.relname and k.column_name = 'tenant_id') as has_tenant_id,
           (c.relname = 'tenants') as is_tenants
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
      and c.relname not in ('tenant_workspace_state', 'ports')
  loop
    if not (r.has_tenant_id or r.is_tenants) then
      continue;
    end if;

    col := case when r.is_tenants then 'id' else 'tenant_id' end;
    expr := format('%I::text = any (public.current_company_ids())', col);
    -- A signed-in person must always be able to read and write their OWN login row.
    if r.tbl = 'users' then
      expr := format('(%s) or id = auth.uid()', expr);
    end if;

    -- Fix 11 (A2): safe to run twice. A first run on a table with RLS off makes this rule PERMISSIVE (the only rule
    -- that lets staff in). A second run used to see "RLS already on" and replace it with a RESTRICTIVE one, leaving no
    -- permissive rule at all (staff then read 0 rows of users / tenants / parties). Now the rule stays permissive when
    -- it already is, or when no other permissive rule exists on the table; it is restrictive only beside other rules.
    as_permissive := (not r.rls_on)
      or exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = r.tbl
                  and p.policyname = 'round8c_own_company_only' and p.permissive = 'PERMISSIVE')
      or not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = r.tbl
                      and p.policyname <> 'round8c_own_company_only' and p.permissive = 'PERMISSIVE');

    execute format('drop policy if exists round8c_own_company_only on public.%I', r.tbl);

    if not r.rls_on then
      execute format('alter table public.%I enable row level security', r.tbl);
    end if;
    execute format(
      'create policy round8c_own_company_only on public.%I as %s for all to authenticated using (%s) with check (%s)',
      r.tbl, case when as_permissive then 'permissive' else 'restrictive' end, expr, expr);
    raise notice 'Own-company rule added on public.% (row-level security was %)', r.tbl, case when r.rls_on then 'already on' else 'off, now on' end;
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- READ-ONLY CHECKS (not run automatically; nothing here changes data)
--
-- 1) Which tables now carry the own-company rule:
--      select schemaname, tablename, policyname, permissive from pg_policies where policyname = 'round8c_own_company_only' order by 2;
-- 2) Any rows whose tenant_id is empty (these become invisible to everyone except the service role):
--      select 'parties' as t, count(*) from public.parties where tenant_id is null;
-- ---------------------------------------------------------------------------------------------------------------
