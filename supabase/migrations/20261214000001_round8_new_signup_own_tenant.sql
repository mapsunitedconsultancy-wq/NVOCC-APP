-- Round 8 / Bug 1: every NEW sign-up must get its own, empty company. Never the demo company.
--
-- >>> MUST BE RUN IN SUPABASE AFTER MERGING (developer: read it first). It changes NO existing row. <<<
--
-- What it does
--   1. current_workspace_key(): one function that says which workspace the signed-in person belongs to.
--        - demo logins (@mapsfreight.com, info@mapsai.in)            -> 'INMUN1' (the demo workspace)
--        - a tenant id saved on the account                          -> that id
--        - an account created BEFORE 2026-12-14 19:08 IST (legacy)   -> 'INMUN1' (unchanged, nothing moves)
--        - any account created after that                            -> its own sign-in id (its own empty workspace)
--      This is the same rule as src/lib/tenantWorkspace.ts, so the app and the database agree.
--   2. A trigger so that, the moment a new sign-in account is created, it also gets its own empty row in "tenants"
--      (id = the account id). It can never fail a sign-up: any problem is ignored and the app creates the row later.
--   3. If the old shared default "demo tenant" id is set as a column DEFAULT on public.users.tenant_id, remove that
--      default (existing rows are not touched; the app always sends tenant_id explicitly).
--   4. If row-level security is ALREADY switched on for tenant_workspace_state, add one extra (restrictive) rule so a
--      person can only read or write the workspace that belongs to them. If RLS is off, nothing is changed.
-- Existing records, including everything in INMUN1, are untouched.

-- Fix 11 (A3): safe to run twice. 20261216000001_round11_fix1_trusted_identity.sql REPLACES this function with one that no
-- longer trusts user_metadata. Re-running this file after it used to bring the old, user_metadata-trusting version back.
-- So the function is created here ONLY when it does not exist yet.
do $outer$
begin
  if to_regprocedure('public.current_workspace_key()') is null then
    execute $create$
create function public.current_workspace_key()
returns text
language sql
stable
security definer
set search_path = public, auth
as $body$
  select case
    when lower(coalesce(auth.jwt() ->> 'email', '')) like '%@mapsfreight.com'
      or lower(coalesce(auth.jwt() ->> 'email', '')) = 'info@mapsai.in'
      then 'INMUN1'
    when coalesce(auth.jwt() -> 'user_metadata' ->> 'tenantId', auth.jwt() -> 'user_metadata' -> 'firm' ->> 'tenantId') is not null
      then coalesce(auth.jwt() -> 'user_metadata' ->> 'tenantId', auth.jwt() -> 'user_metadata' -> 'firm' ->> 'tenantId')
    when coalesce((select u.created_at from auth.users u where u.id = auth.uid()), '-infinity'::timestamptz)
         < timestamptz '2026-12-14 19:08:29+05:30'
      then 'INMUN1'
    else auth.uid()::text
  end
$body$
    $create$;
  end if;
end $outer$;

-- 2. Own empty company row for every new sign-in account
create or replace function public.create_own_tenant_for_new_signup()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  begin
    insert into public.tenants (id, code, legal_name, trade_name, base_currency, is_active)
    values (
      new.id,
      'NEW-' || upper(substr(replace(new.id::text, '-', ''), 1, 8)),
      'New Company',
      'New Company',
      'INR',
      true
    )
    on conflict (id) do nothing;
  exception when others then
    null; -- never block a sign-up; the app creates the row at onboarding
  end;
  return new;
end;
$$;

drop trigger if exists trg_create_own_tenant_for_new_signup on auth.users;
create trigger trg_create_own_tenant_for_new_signup
  after insert on auth.users
  for each row execute function public.create_own_tenant_for_new_signup();

-- 3. Remove a "demo tenant" column default, if one exists (schema only, no row changes)
do $$
declare d text;
begin
  select column_default into d
  from information_schema.columns
  where table_schema = 'public' and table_name = 'users' and column_name = 'tenant_id';
  if d is not null and d like '%00000000-0000-0000-0000-000000000001%' then
    execute 'alter table public.users alter column tenant_id drop default';
  end if;
end $$;

-- 4. Each person sees only their own workspace snapshot (only if RLS is already on for the table)
do $$
begin
  if exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'tenant_workspace_state' and c.relrowsecurity
  ) then
    drop policy if exists round8_own_workspace_only on public.tenant_workspace_state;
    create policy round8_own_workspace_only on public.tenant_workspace_state
      as restrictive
      for all
      to authenticated
      using (tenant_id::text = public.current_workspace_key())
      with check (tenant_id::text = public.current_workspace_key());
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- READ-ONLY CHECK (not run automatically). Lists the accounts that are still attached to the demo tenant, so the
-- owner can decide about each one. Nothing here changes data:
--
--   select u.email, u.created_at, p.tenant_id
--   from public.users p
--   join auth.users u on u.id = p.id
--   where p.tenant_id = (select id from public.tenants order by created_at limit 1)
--      or p.tenant_id = '00000000-0000-0000-0000-000000000001'
--   order by u.created_at;
-- ---------------------------------------------------------------------------------------------------------------
