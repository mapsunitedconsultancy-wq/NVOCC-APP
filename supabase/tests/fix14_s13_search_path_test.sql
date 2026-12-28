-- Test stub only. Never run on the real project.
-- Fix 14 S13: every owner-rights function has a fixed search path, and the old company function still answers.
\set ON_ERROR_STOP 1
reset role;
do $$
declare n int;
begin
  select count(*) into n from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef
     and p.proname in ('auth_tenant_id', 'auth_party_id', 'fn_append_audit_log', 'current_user_role', 'current_workspace_key', 'current_company_ids', 'current_account_blocked')
     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%');
  if n > 0 then raise exception 'S13: % owner-rights functions without a fixed search path', n; end if;
  if to_regprocedure('public.auth_tenant_id()') is not null then
    perform set_config('request.jwt.claims', '{"app_metadata":{"tenant_id":"11111111-1111-1111-1111-111111111111"}}', true);
    execute 'select case when public.auth_tenant_id()::text = ''11111111-1111-1111-1111-111111111111'' then 0 else 1 end' into n;
    if n <> 0 then raise exception 'S13: auth_tenant_id() no longer answers with the company'; end if;
  end if;
end $$;
\echo ok - S13 owner-rights functions have a fixed search path and auth_tenant_id() answers as before
