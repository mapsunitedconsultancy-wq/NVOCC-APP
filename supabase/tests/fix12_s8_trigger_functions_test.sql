-- Test only. Never run on the real project.
-- Fix 12 S8: the four trigger functions cannot be called through the API, and the triggers still work.
-- Fix 12 S9: every function fix10 / fix11 / fix12 create sets its search_path.
\set ON_ERROR_STOP 1
reset role;
do $$ declare f text; begin
  foreach f in array array['public.create_own_tenant_for_new_signup()', 'public.fn_append_audit_log()',
                           'public.rls_auto_enable()', 'public.stamp_new_account_app_metadata()'] loop
    if to_regprocedure(f) is null then continue; end if;
    assert not has_function_privilege('anon', f, 'execute'), format('S8: anon must not execute %s', f);
    assert not has_function_privilege('authenticated', f, 'execute'), format('S8: authenticated must not execute %s', f);
  end loop;
  foreach f in array array['public.current_workspace_key()', 'public.current_company_ids()', 'public.current_user_role()'] loop
    assert has_function_privilege('authenticated', f, 'execute'), format('S8: row rules still need %s', f);
  end loop;
  assert not exists (
    select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
       and p.proname in ('current_user_role', 'fix11_users_insert_guard', 'fix11_customer_users_update_guard',
                         'allocate_doc_number', 'allocate_doc_number_service', 'tg_workspace_check_invoice_numbers',
                         'email_is_registered', 'current_workspace_key', 'stamp_new_account_app_metadata')
       and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
  ), 'S9: a fix10 / fix11 / fix12 function has no search_path';
end $$;
-- the triggers still fire for a browser login: a new sign-up gets its company row, its users row gets an audit row
insert into auth.users (id, email, created_at) values ('88888888-8888-8888-8888-888888888888', 'trig@t.test', '2026-12-26') on conflict (id) do nothing;
do $$ begin
  assert (select raw_app_meta_data ->> 'tenantId' from auth.users where id = '88888888-8888-8888-8888-888888888888') = '88888888-8888-8888-8888-888888888888', 'S8: the stamp trigger still runs';
  assert exists (select 1 from public.tenants where id = '88888888-8888-8888-8888-888888888888'), 'S8: the own-company trigger still runs';
end $$;
do $$ begin perform set_config('request.jwt.claims', public.test_claims('88888888-8888-8888-8888-888888888888','trig@t.test','{"tenantId":"88888888-8888-8888-8888-888888888888","role":"super_admin"}'), false); end $$;
set role authenticated;
insert into public.users (id, tenant_id, email, name, role) values ('88888888-8888-8888-8888-888888888888', '88888888-8888-8888-8888-888888888888', 'trig@t.test', 'T', 'super_admin');
reset role;
do $$ begin
  if to_regclass('public.audit_log') is not null and exists (select 1 from pg_trigger where tgname = 'trg_audit_users') then
    assert exists (select 1 from public.audit_log where entity_table = 'users' and entity_id = '88888888-8888-8888-8888-888888888888'), 'S8: the audit trigger still runs for a browser insert';
  end if;
end $$;
delete from public.users where id = '88888888-8888-8888-8888-888888888888';
\echo ok - S8 trigger functions not callable by anon / authenticated, triggers still run; S9 search_path set
