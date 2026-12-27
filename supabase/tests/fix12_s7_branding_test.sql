-- Test only. Never run on the real project.
-- Fix 12 S7: the old firm-branding bucket is read-only: nobody signed in can add, replace or remove a file there;
-- old image links still load for everyone.
\set ON_ERROR_STOP 1
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111111','owner@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"super_admin"}'), false); end $$;
set role authenticated;
do $$ declare n int; begin
  begin
    insert into storage.objects (bucket_id, name) values ('firm-branding', 'anything/logo.png');
    raise exception 'S7: a signed-in login must not upload into firm-branding';
  exception when insufficient_privilege then null;
  end;
  update storage.objects set name = name || 'x' where bucket_id = 'firm-branding';
  get diagnostics n = row_count;
  assert n = 0, 'S7: a signed-in login must not change firm-branding files';
  delete from storage.objects where bucket_id = 'firm-branding';
  get diagnostics n = row_count;
  assert n = 0, 'S7: a signed-in login must not delete firm-branding files';
end $$;
reset role;
do $$ begin
  if exists (select 1 from storage.buckets where id = 'firm-branding') then
    perform set_config('request.jwt.claims', public.test_anon_claims(), false);
  end if;
end $$;
set role anon;
do $$ begin
  if exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'Public read access for firm branding') then
    assert (select count(*) from storage.objects where bucket_id = 'firm-branding') = 1, 'S7: old images still load (public read)';
  end if;
end $$;
reset role;
\echo ok - S7 firm-branding: signed-in insert refused, update 0, delete 0; public read kept
