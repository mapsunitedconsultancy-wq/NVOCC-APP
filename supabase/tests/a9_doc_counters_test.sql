-- Test stub only. Never run on the real project.
-- Fix 11 A9: server document numbers.
\set ON_ERROR_STOP 1
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111a02','ops@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;
do $$ begin
  assert public.allocate_doc_number('11111111-1111-1111-1111-111111111111', 'INVOICE', '26-27', 'TA') = 1, 'A9: first number is 1';
  assert public.allocate_doc_number('11111111-1111-1111-1111-111111111111', 'INVOICE', '26-27', 'TA') = 2, 'A9: second number is 2';
  assert public.allocate_doc_number('11111111-1111-1111-1111-111111111111', 'HBL', '26-27', 'TA', 7) = 8, 'A9: a fresh series with 7 already used starts at 8';
  assert public.allocate_doc_number('11111111-1111-1111-1111-111111111111', 'INVOICE', '26-27', 'TA', 1) = 3, 'A9: seed lower than the counter never goes back';
  begin
    perform public.allocate_doc_number('22222222-2222-2222-2222-222222222222', 'INVOICE', '26-27', 'TB');
    raise exception 'A9: another company must be refused';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111ac1','cust@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"customer"}'), false); end $$;
set role authenticated;
do $$ begin
  begin
    perform public.allocate_doc_number('11111111-1111-1111-1111-111111111111', 'INVOICE', '26-27', 'TA');
    raise exception 'A9: a customer must be refused';
  exception when insufficient_privilege then null;
  end;
  assert (select count(*) from public.tenant_doc_counters) = 0, 'A9: a customer cannot read the counters';
end $$;
reset role;
\echo ok - A9 numbers 1, 2; fresh series after 7 = 8; never goes back; other company and customer refused
-- A8: the portal function's server-only counter
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111a02','ops@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;
do $$ begin
  begin
    perform public.allocate_doc_number_service('11111111-1111-1111-1111-111111111111', 'SI', '26-27', 'TA');
    raise exception 'A8: a browser login must not call the server-only counter';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
do $$ begin perform set_config('request.jwt.claims', '{"role":"service_role"}', false); end $$;
set role service_role;
do $$ begin
  assert public.allocate_doc_number_service('11111111-1111-1111-1111-111111111111', 'SI', '26-27', 'TA', 4) = 5, 'A8: server counter starts after the snapshot''s highest SI';
  assert public.allocate_doc_number_service('11111111-1111-1111-1111-111111111111', 'SI', '26-27', 'TA', 0) = 6, 'A8: server counter goes on';
end $$;
reset role;
\echo ok - A8 server-only SI counter: refused for a browser login, 5 then 6 for the service role
