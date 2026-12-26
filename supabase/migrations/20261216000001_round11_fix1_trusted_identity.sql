-- Round 11 fix 1, item 2: company and role are trusted ONLY from app_metadata or the company users table.
--
-- >>> MUST BE RUN IN SUPABASE AFTER MERGING (developer: read it first, run it in the SQL editor). <<<
-- Safe to run more than once. It deletes nothing. Run it AFTER 20261214000001 and 20261215000001.
--
-- Why
--   A signed-in person can edit their OWN user_metadata from the browser (supabase.auth.updateUser({ data })).
--   Before this file, public.current_workspace_key() (the function EVERY company row-level-security rule uses, through
--   public.current_company_ids()) read the company from user_metadata. So a person could write another company's id
--   into their own user_metadata and read/write that company's rows. app_metadata can only be written with the
--   service-role key (the admin-users Edge Function), so it is safe to trust.
--
-- What it does
--   1. public.current_workspace_key(): no longer reads user_metadata. Order:
--        demo login email -> app_metadata.tenantId -> legacy account (created before 2026-12-14 19:08 IST = demo workspace)
--        -> the company users row (public.users.tenant_id) -> the account's own id (its own empty company).
--      Everything that was resolved from app_metadata / legacy age / own id before resolves the same way now.
--   2. One-time backfill: copies role and (for accounts created after the cutoff) the company from the company users
--      table into app_metadata, only where app_metadata does not already have a value. It never copies user_metadata.
--   3. A BEFORE INSERT trigger stamps app_metadata (tenantId = own id, role = super_admin) on every NEW sign-up, so a
--      new company owner is trusted from their first sign-in. Logins created by the admin-users Edge Function already
--      carry their own app_metadata (their Super Admin's company and the chosen role) and are left alone.
--   4. A BEFORE UPDATE trigger on public.users: a signed-in person (browser) can no longer change role, company,
--      status or email on a users row. Only the service role (Edge Function) and the database owner can.
--
-- After running: people already signed in keep working; the next token refresh carries app_metadata.
-- Re-run the READ-ONLY CHECKS at the bottom to confirm nothing reads user_metadata any more.

-- 1. Which company is the signed-in person in? (trusted sources only)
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
  if em like '%@mapsfreight.com' or em = 'info@mapsai.in' then
    return 'INMUN1';
  end if;
  if app_t is not null then
    return app_t;
  end if;
  select u.created_at into created from auth.users u where u.id = auth.uid();
  if coalesce(created, '-infinity'::timestamptz) < timestamptz '2026-12-14 19:08:29+05:30' then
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

-- 2. One-time backfill of app_metadata from the company users table (existing values are never replaced).
do $$
declare n_role int; n_tenant int;
begin
  update auth.users au
     set raw_app_meta_data = jsonb_build_object('role', pu.role::text) || coalesce(au.raw_app_meta_data, '{}'::jsonb)
    from public.users pu
   where pu.id = au.id
     and pu.role::text in ('super_admin', 'operations', 'finance', 'sales', 'customer')
     and coalesce(au.raw_app_meta_data ->> 'role', '') = ''
     and lower(coalesce(au.email, '')) not like '%@mapsfreight.com'
     and lower(coalesce(au.email, '')) <> 'info@mapsai.in';
  get diagnostics n_role = row_count;

  update auth.users au
     set raw_app_meta_data = jsonb_build_object(
           'tenantId',
           case when pu.tenant_id::text = '00000000-0000-0000-0000-000000000001'
                  or pu.tenant_id::text = coalesce((select t.id::text from public.tenants t where t.code = 'INMUN1' limit 1), '-')
                then 'INMUN1' else pu.tenant_id::text end
         ) || coalesce(au.raw_app_meta_data, '{}'::jsonb)
    from public.users pu
   where pu.id = au.id
     and pu.tenant_id is not null
     and au.created_at >= timestamptz '2026-12-14 19:08:29+05:30'
     and coalesce(au.raw_app_meta_data ->> 'tenantId', '') = ''
     and lower(coalesce(au.email, '')) not like '%@mapsfreight.com'
     and lower(coalesce(au.email, '')) <> 'info@mapsai.in';
  get diagnostics n_tenant = row_count;
  raise notice 'app_metadata backfill: % role value(s), % company value(s) copied from public.users', n_role, n_tenant;
end $$;

-- 3. Every NEW sign-up is trusted from its first sign-in: own company, Super Admin of it.
create or replace function public.stamp_new_account_app_metadata()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare em text := lower(coalesce(new.email, ''));
begin
  if em like '%@mapsfreight.com' or em = 'info@mapsai.in' then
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

drop trigger if exists trg_stamp_new_account_app_metadata on auth.users;
create trigger trg_stamp_new_account_app_metadata
  before insert on auth.users
  for each row execute function public.stamp_new_account_app_metadata();

-- 4. A signed-in person cannot change their own (or anyone's) role, company, status or email on a users row.
--    The service role (admin-users Edge Function) and the database owner (this SQL editor) still can.
create or replace function public.protect_user_identity_columns()
returns trigger
language plpgsql
as $$
declare caller_role text := coalesce(auth.jwt() ->> 'role', '');
begin
  if caller_role in ('authenticated', 'anon') then
    if new.role      is distinct from old.role
    or new.tenant_id is distinct from old.tenant_id
    or new.status    is distinct from old.status
    or new.email     is distinct from old.email then
      raise exception 'Role, company, status and email are managed by a Super Admin (admin-users function).'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_user_identity_columns on public.users;
create trigger trg_protect_user_identity_columns
  before update on public.users
  for each row execute function public.protect_user_identity_columns();

-- ---------------------------------------------------------------------------------------------------------------
-- READ-ONLY CHECKS (not run automatically; nothing here changes data)
--
-- 1) Nothing in a policy or function reads user_metadata any more (both queries should return no rows):
--      select schemaname, tablename, policyname from pg_policies
--       where coalesce(qual, '') ilike '%user_metadata%' or coalesce(with_check, '') ilike '%user_metadata%';
--      select n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--       where n.nspname in ('public', 'auth') and p.prosrc ilike '%user_metadata%';
-- 2) Accounts whose OLD user_metadata company differs from the trusted company now in app_metadata. A difference may mean
--    the person edited their own user_metadata before this fix; look at each one:
--      select au.email, au.raw_user_meta_data ->> 'tenantId' as user_meta_tenant, au.raw_app_meta_data ->> 'tenantId' as trusted_tenant
--        from auth.users au
--       where coalesce(au.raw_user_meta_data ->> 'tenantId', '') <> ''
--         and coalesce(au.raw_user_meta_data ->> 'tenantId', '') <> coalesce(au.raw_app_meta_data ->> 'tenantId', '');
-- 3) Same for role:
--      select au.email, au.raw_user_meta_data ->> 'role' as user_meta_role, pu.role as trusted_role
--        from auth.users au join public.users pu on pu.id = au.id
--       where coalesce(au.raw_user_meta_data ->> 'role', '') <> '' and au.raw_user_meta_data ->> 'role' <> pu.role::text;
-- 4) Accounts that could not be backfilled (no users row yet): they resolve by account age / their own id until their
--    first sign-in creates the row:
--      select au.email from auth.users au left join public.users pu on pu.id = au.id where pu.id is null;
-- ---------------------------------------------------------------------------------------------------------------
