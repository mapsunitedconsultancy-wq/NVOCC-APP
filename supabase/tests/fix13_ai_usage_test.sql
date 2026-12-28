-- Test only. Never run on the real project.
-- Fix 13 S5: ai_usage. Only the server writes it; staff read their own company's numbers; this month's count is India time.
\set ON_ERROR_STOP 1
reset role;
insert into public.ai_usage (tenant_id, action, doc_kind, model, input_tokens, output_tokens, ok, question_start, created_at) values
  ('11111111-1111-1111-1111-111111111111', 'read_document', 'booking_confirmation', 'm', 100, 50, true, false, now()),
  ('11111111-1111-1111-1111-111111111111', 'read_document', 'booking_confirmation', 'm', null, null, false, false, now()),
  ('11111111-1111-1111-1111-111111111111', 'read_document', 'booking_confirmation', 'm', 100, 50, true, false, (date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata') - interval '1 minute'),
  ('11111111-1111-1111-1111-111111111111', 'ask', null, 'm', 10, 5, true, true, now()),
  ('11111111-1111-1111-1111-111111111111', 'ask', null, 'm', 10, 5, true, false, now()),
  ('22222222-2222-2222-2222-222222222222', 'read_document', 'carrier_mbl', 'm', 100, 50, true, false, now());

do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111a02','ops@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;
do $$ declare refused boolean := false; begin
  assert (select count(*) from public.ai_usage) = 5, 'S2: staff of A sees only A''s rows';
  assert public.ai_usage_this_month('read_document') = 1, 'S3: only this month''s answered readings count';
  assert public.ai_usage_this_month('ask') = 1, 'S3: a question with two rounds counts once';
  begin insert into public.ai_usage (tenant_id, action, ok) values ('11111111-1111-1111-1111-111111111111', 'ask', true); exception when insufficient_privilege then refused := true; end;
  assert refused, 'S2: the browser cannot write ai_usage';
  refused := false;
  begin update public.ai_usage set ok = false; exception when insufficient_privilege then refused := true; end;
  assert refused, 'S2: the browser cannot change ai_usage';
  refused := false;
  begin delete from public.ai_usage; exception when insufficient_privilege then refused := true; end;
  assert refused, 'S2: the browser cannot delete ai_usage';
end $$;
reset role;

do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111ac1','cust@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"customer"}'), false); end $$;
set role authenticated;
do $$ begin
  assert (select count(*) from public.ai_usage) = 0, 'S2: a customer sees nothing';
  assert public.ai_usage_this_month('ask') = 0, 'S3: a customer counts nothing';
end $$;
reset role;

do $$ begin perform set_config('request.jwt.claims', public.test_anon_claims(), false); end $$;
set role anon;
do $$ declare refused boolean := false; begin
  begin perform count(*) from public.ai_usage; exception when insufficient_privilege then refused := true; end;
  assert refused, 'S2: anon cannot read ai_usage';
  refused := false;
  begin perform public.ai_usage_this_month('ask'); exception when insufficient_privilege then refused := true; end;
  assert refused, 'S3: anon cannot call the count';
end $$;
reset role;
\echo ok - Fix 13 S2 / S3 ai_usage: server writes, staff read their own numbers, a question counts once
