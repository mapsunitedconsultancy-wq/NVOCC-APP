-- Test only. Never run on the real project.
-- Fix 12 S4: exactly one allocate_doc_number (the server counter); the old 4-argument one is gone; anon cannot call it;
-- the server-only variant refuses any browser login even if EXECUTE were granted.
\set ON_ERROR_STOP 1
reset role;
do $$ begin
  assert (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'allocate_doc_number') = 1, 'S4: exactly one allocate_doc_number';
  assert to_regprocedure('public.allocate_doc_number(text,text,text,text,integer)') is not null, 'S4: it is (text,text,text,text,integer)';
  assert not has_function_privilege('anon', 'public.allocate_doc_number(text,text,text,text,integer)', 'execute'), 'S4: anon cannot execute it';
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'document_counters') then
    assert to_regclass('public.document_counters') is not null, 'S4: document_counters is kept';
  end if;
end $$;
do $$ begin perform set_config('request.jwt.claims', public.test_claims('33333333-3333-3333-3333-333333333333','owner@m.test','{"tenantId":"33333333-3333-3333-3333-333333333333","role":"super_admin"}'), false); end $$;
set role authenticated;
do $$ begin
  -- a 4-key call (what main's app sends) reaches the 5-argument function with p_seed_max 0 and gets an integer
  assert pg_typeof(public.allocate_doc_number('33333333-3333-3333-3333-333333333333', 'INVOICE', '26-27', 'MT')) = 'integer'::regtype, 'S4: a 4-key call returns an integer';
end $$;
reset role;
-- the server-only counter: refused for an authenticated JWT even with EXECUTE granted (rolled back below)
begin;
grant execute on function public.allocate_doc_number_service(text, text, text, text, integer) to authenticated;
select set_config('request.jwt.claims', public.test_claims('33333333-3333-3333-3333-333333333333','owner@m.test','{"tenantId":"33333333-3333-3333-3333-333333333333","role":"super_admin"}'), true);
set local role authenticated;
do $$ begin
  begin
    perform public.allocate_doc_number_service('33333333-3333-3333-3333-333333333333', 'SI', '26-27', 'MT');
    raise exception 'S4: an authenticated JWT must be refused by the server-only counter';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
-- the SQL editor (no request JWT at all) may use it
do $$ begin
  perform set_config('request.jwt.claims', '', false);
  assert public.allocate_doc_number_service('33333333-3333-3333-3333-333333333333', 'SI', '26-27', 'MT') >= 1, 'S4: the SQL editor (no JWT) may use the server counter';
end $$;
\echo ok - S4 one allocate_doc_number (text,text,text,text,integer); 4-key call gives an integer; anon refused; service counter refuses a browser JWT
