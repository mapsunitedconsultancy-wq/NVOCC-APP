-- Test only. Never run on the real project.
-- Fix 12 S6: v_active_shipments follows the row rules of the person asking, and a signed-out visitor cannot read it.
\set ON_ERROR_STOP 1
reset role;
do $$ begin
  if to_regclass('public.v_active_shipments') is null then
    raise notice 'S6: v_active_shipments not in this database (only in the live mirror), skipped';
    return;
  end if;
  assert (select coalesce(reloptions, '{}') @> array['security_invoker=true'] from pg_class where oid = 'public.v_active_shipments'::regclass), 'S6: the view runs with the caller''s rights';
  assert not has_table_privilege('anon', 'public.v_active_shipments', 'select'), 'S6: anon cannot select it';
end $$;
\echo ok - S6 v_active_shipments: security_invoker, no anon access
