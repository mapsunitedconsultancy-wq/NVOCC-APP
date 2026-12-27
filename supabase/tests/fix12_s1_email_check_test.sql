-- Test only. Never run on the real project.
-- Fix 12 S1: a signed-out visitor cannot read login rows; it can only ask "is this email registered?" (yes / no).
\set ON_ERROR_STOP 1
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_anon_claims(), false); end $$;
set role anon;
do $$ begin
  assert (select count(*) from public.users) = 0, 'S1: a signed-out visitor must read no users row';
  assert public.email_is_registered('owner@a.test') = true, 'S1: a registered email answers yes';
  assert public.email_is_registered('  OWNER@A.Test ') = true, 'S1: the check ignores case and spaces';
  assert public.email_is_registered('norow@a.test') = true, 'S1: a login with no users row yet is registered too (auth.users)';
  assert public.email_is_registered('nobody@x.y') = false, 'S1: an unknown email answers no';
  assert public.email_is_registered('') = false, 'S1: an empty email answers no';
end $$;
reset role;
do $$ begin
  assert has_function_privilege('anon', 'public.email_is_registered(text)', 'execute'), 'S1: anon may call it';
  assert has_function_privilege('authenticated', 'public.email_is_registered(text)', 'execute'), 'S1: authenticated may call it';
  assert (select prorettype = 'boolean'::regtype from pg_proc where oid = 'public.email_is_registered(text)'::regprocedure), 'S1: it returns only yes / no';
  assert not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'users' and 'anon' = any (roles)), 'S1: no users rule for anon';
end $$;
\echo ok - S1 signed-out visitor reads 0 users rows; email_is_registered answers yes / no only
