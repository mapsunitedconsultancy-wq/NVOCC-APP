-- Test stub only. Never run on the real project.
-- Fix 11 A6: users.role holds custom roles; the admin-users flow (service role) can create, change and deactivate one.
\set ON_ERROR_STOP 1
reset role;
do $$ begin
  assert (select udt_name from information_schema.columns where table_schema = 'public' and table_name = 'users' and column_name = 'role') = 'text',
    'A6: users.role must be text';
end $$;
set role service_role;
insert into public.users (id, tenant_id, email, name, role, status)
values ('11111111-1111-1111-1111-1111111110d0', '11111111-1111-1111-1111-111111111111', 'docs@a.test', 'Docs Team', 'custom_docs_team', 'active');
update public.users set role = 'custom_docs_lead' where id = '11111111-1111-1111-1111-1111111110d0';
update public.users set status = 'inactive' where id = '11111111-1111-1111-1111-1111111110d0';
do $$ begin
  assert (select role || '/' || status from public.users where id = '11111111-1111-1111-1111-1111111110d0') = 'custom_docs_lead/inactive', 'A6: custom role row stored and changed';
  begin
    update public.users set role = 'hacker' where id = '11111111-1111-1111-1111-1111111110d0';
    raise exception 'A6: a role outside the 5 fixed + custom_ pattern must be refused';
  exception when check_violation then null;
  end;
end $$;
reset role;
delete from public.users where id = '11111111-1111-1111-1111-1111111110d0';
\echo ok - A6 custom_docs_team created, changed to custom_docs_lead, deactivated; role "hacker" refused
