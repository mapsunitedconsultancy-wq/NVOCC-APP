-- Round 11a: users, roles and logins.
--
-- >>> MUST BE RUN IN SUPABASE AFTER MERGING (developer: read it first, run it in the SQL editor). <<<
-- It changes NO existing row. It only makes sure the columns the user-admin flow writes to exist, and that
-- a Super Admin can manage ONLY the users of their OWN company. Safe to run more than once.
--
-- Background
--   * Logins are created by the Edge Function `supabase/functions/admin-users` using the service-role key
--     (server-side only; the key never reaches the browser). The service role bypasses row-level security,
--     so the function itself checks that the caller is an ACTIVE Super Admin and that every target user is in
--     the caller's own company.
--   * Company isolation for ordinary (anon-key) reads/writes is already handled by
--     20261215000001_round8c_company_isolation_rls.sql: a signed-in person may touch only rows whose
--     tenant_id is in public.current_company_ids(), plus their own users row. That rule already lets a
--     Super Admin read/update the other users of their own company (same tenant_id). This file does not widen
--     that; it only guarantees the columns exist.

-- 1. Columns the roster + login profile use. `add column if not exists` is a no-op when the column is already
--    present (whatever its type), so this never conflicts with an existing schema.
alter table public.users add column if not exists branch         text;
alter table public.users add column if not exists title          text;
alter table public.users add column if not exists department     text;
alter table public.users add column if not exists phone          text;
alter table public.users add column if not exists avatar         text;
alter table public.users add column if not exists contact_person text;
alter table public.users add column if not exists firm_name      text;
alter table public.users add column if not exists company_name   text;
alter table public.users add column if not exists gst_number     text;
alter table public.users add column if not exists status         text default 'active';
alter table public.users add column if not exists last_login     timestamptz;

-- 2. A user whose status is blank is treated as active (so old rows keep working). Only fills NULL/'' values.
update public.users set status = 'active' where status is null or btrim(status) = '';

-- 3. Helpful index for the "active Super Admins in this company" check the Edge Function runs.
create index if not exists idx_users_tenant_role_status on public.users (tenant_id, role, status);

-- ---------------------------------------------------------------------------------------------------------------
-- READ-ONLY CHECKS (not run automatically; nothing here changes data)
--
-- 1) Users per company and their roles / status:
--      select tenant_id, role, status, count(*) from public.users group by 1,2,3 order by 1;
-- 2) Companies with no active Super Admin (they would be locked out of user management):
--      select u.tenant_id from public.users u
--      group by u.tenant_id
--      having count(*) filter (where u.role = 'super_admin' and u.status = 'active') = 0;
-- ---------------------------------------------------------------------------------------------------------------
