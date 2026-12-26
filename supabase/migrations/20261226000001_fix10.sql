-- Fix 10 — D12: server-scoped Customer Portal.
--
-- >>> RUN IN SUPABASE AFTER MERGING (read it first, run it in the SQL editor). <<<
-- It changes NO existing row and DELETES nothing. It only ADDS access rules and one new table.
-- Safe to run more than once (IF NOT EXISTS / DROP POLICY IF EXISTS everywhere).
-- Fix 11 (A1): it never turns row-level security on without a permissive own-company rule for staff.
--
-- Run the earlier migrations first (they create public.current_workspace_key() and the own-company rules):
--   20261214000001_round8_new_signup_own_tenant.sql
--   20261215000001_round8c_company_isolation_rls.sql
--
-- WHAT THIS DOES
--   1. public.current_user_role(): the signed-in person's role, read ONLY from the company users table
--      (public.users) — never from user_metadata, which a user can edit.
--   2. A RESTRICTIVE rule on public.tenant_workspace_state so a Customer-role login can NEVER read or write the
--      whole-company snapshot. Staff logins (super_admin / operations / finance / sales / custom_*) are UNCHANGED:
--      a RESTRICTIVE policy is AND-ed with the existing own-workspace rule, so it can only make access narrower.
--      A Customer login instead reads only its own party's slice through the `customer-portal` Edge Function
--      (service role, server-side), which applies src/lib/customerPortalScope.ts.
--   3. public.customer_portal_tokens: a per-job random token for the PUBLIC tracking link (B23). It carries no
--      financial data; the Edge Function returns only that job's milestones for a token. Company-scoped RLS like
--      the other company tables; the service role (the Edge Function) reads it for the public, unauthenticated path.
--
-- The Customer-login flow needs BOTH this SQL and the deployed Edge Function (see supabase/functions/customer-portal).
-- Deploy:  supabase functions deploy customer-portal --no-verify-jwt

-- 1) The caller's role, from the company users table only (trusted; user_metadata is never read).
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public, auth
as $$
  -- u.role is the enum public.user_role; cast to text BEFORE the '' fallback so coalesce unifies on text
  -- (coalesce(enum, '') makes Postgres coerce '' to user_role, which fails: 22P02 invalid input value for enum "").
  select coalesce((select u.role::text from public.users u where u.id = auth.uid() limit 1), '')
$$;

-- 2) A Customer login may not touch the whole-company snapshot. Restrictive = AND-ed with the own-workspace rule.
do $$
begin
  if exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'tenant_workspace_state'
  ) then
    -- Fix 11 (A1): never switch row-level security on without a PERMISSIVE rule for staff. If the table had RLS off
    -- (so round 8 added no rule), turning it on with only the restrictive rule below would lock EVERY login out of the
    -- company snapshot. So first make sure staff have a permissive own-company rule (the same one fix11.sql checks for).
    if not exists (
      select 1 from pg_policies
       where schemaname = 'public' and tablename = 'tenant_workspace_state' and permissive = 'PERMISSIVE' and cmd = 'ALL'
         and roles && array['authenticated', 'public']::name[]
    ) then
      drop policy if exists fix11_staff_own_workspace on public.tenant_workspace_state;
      create policy fix11_staff_own_workspace on public.tenant_workspace_state
        as permissive
        for all
        to authenticated
        using (tenant_id::text = public.current_workspace_key())
        with check (tenant_id::text = public.current_workspace_key());
    end if;
    -- make sure row-level security is on (the round 8 file may already have done this)
    execute 'alter table public.tenant_workspace_state enable row level security';
    drop policy if exists fix10_no_customer_snapshot on public.tenant_workspace_state;
    create policy fix10_no_customer_snapshot on public.tenant_workspace_state
      as restrictive
      for all
      to authenticated
      using (public.current_user_role() <> 'customer')
      with check (public.current_user_role() <> 'customer');
    raise notice 'fix10: Customer logins blocked from tenant_workspace_state (staff unchanged).';
  end if;
end $$;

-- 3) Per-job public-tracking tokens (B23). Company-scoped; the Edge Function reads by token with the service role.
create table if not exists public.customer_portal_tokens (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null,
  token text not null unique,
  shipment_id text not null,
  created_at timestamptz not null default now(),
  created_by uuid
);
create index if not exists idx_customer_portal_tokens_tenant on public.customer_portal_tokens (tenant_id);

alter table public.customer_portal_tokens enable row level security;

-- Staff of the company (NOT a customer) manage their own company's tokens.
drop policy if exists fix10_portal_tokens_own_company on public.customer_portal_tokens;
create policy fix10_portal_tokens_own_company on public.customer_portal_tokens
  as permissive
  for all
  to authenticated
  using (tenant_id = public.current_workspace_key() and public.current_user_role() <> 'customer')
  with check (tenant_id = public.current_workspace_key() and public.current_user_role() <> 'customer');

-- NOTE on Storage (bucket workspace-files, fix 9): a Customer login uploads/reads its own files through the portal.
-- Because the fix-9 object path (workspaceKey/module/recordId/file) does not encode the party, precise per-party
-- Storage RLS is not added here; instead the portal reads files through the Edge Function (service role), which scopes
-- them to the customer's jobs. If you later add a per-party path prefix, add a Storage policy to match it. No existing
-- Storage policy is changed by this migration.

-- ---------------------------------------------------------------------------------------------------------------
-- READ-ONLY CHECKS (nothing here changes data)
--   select policyname, permissive from pg_policies where tablename = 'tenant_workspace_state';
--   select count(*) from public.customer_portal_tokens;
-- ---------------------------------------------------------------------------------------------------------------
