-- Test only. Never run on the real project.
-- Fix 16: "Rate approval needed" (flowSettings.rateApprovalNeeded) is checked on save. Made-up ids and names only.
--   switch: only a Super Admin (or a custom role with settings.edit) turns it on or off
--   ON : approving needs super_admin or a custom role with rates.approve, the approver's own login, never your own request
--   OFF: a saved request may be approved by the person saving it
--   an already approved request never blocks a save; the service role / SQL editor is never blocked
\set ON_ERROR_STOP 1
reset role;
create temp table f16_before as select payload from public.tenant_workspace_state where tenant_id = '11111111-1111-1111-1111-111111111111';
grant select on f16_before to authenticated;
set role service_role;
insert into public.users (id, tenant_id, email, name, role, status) values
  ('11111111-1111-1111-1111-1111111116a1', '11111111-1111-1111-1111-111111111111', 'hq@a.test',    'A HQ',    'custom_hq_desk', 'active'),
  ('11111111-1111-1111-1111-1111111116a2', '11111111-1111-1111-1111-111111111111', 'desk@a.test',  'A Desk',  'custom_rate_desk', 'active');
reset role;

-- as the owner (super_admin): the custom roles (hq_desk may approve, rate_desk may not), and the switch ON
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111111','owner@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"super_admin"}'), false); end $$;
set role authenticated;
update public.tenant_workspace_state
   set payload = payload || '{"customRoles":[{"id":"custom_hq_desk","name":"HQ desk","view":["rate_requests"],"edit":["rate_requests"],"actions":["rates.approve"]},{"id":"custom_rate_desk","name":"Rate desk","view":["rate_requests"],"edit":["rate_requests"],"actions":[]}],"srrs":[]}'::jsonb,
       version = version + 1
 where tenant_id = '11111111-1111-1111-1111-111111111111';
reset role;

-- Operations may not turn the switch on
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111a02','ops@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;
do $$ begin
  begin
    update public.tenant_workspace_state set payload = payload || '{"flowSettings":{"rateApprovalNeeded":true}}'::jsonb, version = version + 1
     where tenant_id = '11111111-1111-1111-1111-111111111111';
    raise exception 'F16: Operations must not turn the switch on';
  exception when check_violation then
    if sqlerrm not like '%Only a Super Admin%' then raise; end if;
  end;
end $$;
-- OFF (default): the person saving may approve their own complete request
update public.tenant_workspace_state
   set payload = jsonb_set(payload, '{srrs}', '[{"id":"rr-off","srrNumber":"TA/RR/26-27/0001","status":"Approved","requestedById":"11111111-1111-1111-1111-111111111a02","approvedById":"11111111-1111-1111-1111-111111111a02","autoApproved":true}]'::jsonb),
       version = version + 1
 where tenant_id = '11111111-1111-1111-1111-111111111111';
reset role;

-- the owner turns it ON
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111111','owner@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"super_admin"}'), false); end $$;
set role authenticated;
update public.tenant_workspace_state set payload = payload || '{"flowSettings":{"rateApprovalNeeded":true}}'::jsonb, version = version + 1
 where tenant_id = '11111111-1111-1111-1111-111111111111';
reset role;

-- ON, as Operations: sending is fine; approving is refused (no right); an already approved request never blocks
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111a02','ops@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;
update public.tenant_workspace_state
   set payload = jsonb_set(payload, '{srrs}', (payload -> 'srrs') || '[{"id":"rr-1","srrNumber":"TA/RR/26-27/0002","status":"Submitted","requestedById":"11111111-1111-1111-1111-111111111a02"}]'::jsonb),
       version = version + 1
 where tenant_id = '11111111-1111-1111-1111-111111111111';
do $$ begin
  begin
    update public.tenant_workspace_state
       set payload = jsonb_set(payload, '{srrs}', (select jsonb_agg(case when x ->> 'id' = 'rr-1' then x || '{"status":"Approved","approvedById":"11111111-1111-1111-1111-111111111a02"}'::jsonb else x end) from jsonb_array_elements(payload -> 'srrs') x)),
           version = version + 1
     where tenant_id = '11111111-1111-1111-1111-111111111111';
    raise exception 'F16: Operations must not approve while the switch is on';
  exception when check_violation then
    if sqlerrm not like '%needs the right%' then raise; end if;
  end;
end $$;
reset role;

-- ON, as the owner: approving another person's request with the owner's own login is fine
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111111','owner@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"super_admin"}'), false); end $$;
set role authenticated;
do $$ begin
  -- the approval written with someone else's login id is refused
  begin
    update public.tenant_workspace_state
       set payload = jsonb_set(payload, '{srrs}', (select jsonb_agg(case when x ->> 'id' = 'rr-1' then x || '{"status":"Approved","approvedById":"11111111-1111-1111-1111-1111111116a1"}'::jsonb else x end) from jsonb_array_elements(payload -> 'srrs') x)),
           version = version + 1
     where tenant_id = '11111111-1111-1111-1111-111111111111';
    raise exception 'F16: an approval must carry the saving login';
  exception when check_violation then
    if sqlerrm not like '%only the person approving%' then raise; end if;
  end;
  -- your own request is refused
  begin
    update public.tenant_workspace_state
       set payload = jsonb_set(payload, '{srrs}', (payload -> 'srrs') || '[{"id":"rr-own","status":"Approved","requestedById":"11111111-1111-1111-1111-111111111111","approvedById":"11111111-1111-1111-1111-111111111111"}]'::jsonb),
           version = version + 1
     where tenant_id = '11111111-1111-1111-1111-111111111111';
    raise exception 'F16: nobody approves their own request';
  exception when check_violation then
    if sqlerrm not like '%nobody approves their own%' then raise; end if;
  end;
end $$;
update public.tenant_workspace_state
   set payload = jsonb_set(payload, '{srrs}', (select jsonb_agg(case when x ->> 'id' = 'rr-1' then x || '{"status":"Approved","approvedById":"11111111-1111-1111-1111-111111111111"}'::jsonb else x end) from jsonb_array_elements(payload -> 'srrs') x)),
       version = version + 1
 where tenant_id = '11111111-1111-1111-1111-111111111111';
reset role;

-- ON, Approved -> Utilised by Operations (not a new approval) is fine
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-111111111a02','ops@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"operations"}'), false); end $$;
set role authenticated;
update public.tenant_workspace_state
   set payload = jsonb_set(payload, '{srrs}', (select jsonb_agg(case when x ->> 'id' = 'rr-1' then x || '{"status":"Utilised","usedByJobIds":["job-1"]}'::jsonb else x end) from jsonb_array_elements(payload -> 'srrs') x)),
       version = version + 1
 where tenant_id = '11111111-1111-1111-1111-111111111111';
-- a request from Operations for the custom roles below
update public.tenant_workspace_state
   set payload = jsonb_set(payload, '{srrs}', (payload -> 'srrs') || '[{"id":"rr-2","status":"Submitted","requestedById":"11111111-1111-1111-1111-111111111a02"}]'::jsonb),
       version = version + 1
 where tenant_id = '11111111-1111-1111-1111-111111111111';
reset role;

-- ON, a custom role without the tick is refused; with the tick it may approve
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-1111111116a2','desk@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"custom_rate_desk"}'), false); end $$;
set role authenticated;
do $$ begin
  begin
    update public.tenant_workspace_state
       set payload = jsonb_set(payload, '{srrs}', (select jsonb_agg(case when x ->> 'id' = 'rr-2' then x || '{"status":"Approved","approvedById":"11111111-1111-1111-1111-1111111116a2"}'::jsonb else x end) from jsonb_array_elements(payload -> 'srrs') x)),
           version = version + 1
     where tenant_id = '11111111-1111-1111-1111-111111111111';
    raise exception 'F16: a custom role without "Approve a rate request" must be refused';
  exception when check_violation then
    if sqlerrm not like '%needs the right%' then raise; end if;
  end;
  -- nor may it give itself the tick in the same save
  begin
    update public.tenant_workspace_state
       set payload = jsonb_set(jsonb_set(payload, '{customRoles}', '[{"id":"custom_hq_desk","actions":["rates.approve"]},{"id":"custom_rate_desk","actions":["rates.approve"]}]'::jsonb),
                               '{srrs}', (select jsonb_agg(case when x ->> 'id' = 'rr-2' then x || '{"status":"Approved","approvedById":"11111111-1111-1111-1111-1111111116a2"}'::jsonb else x end) from jsonb_array_elements(payload -> 'srrs') x)),
           version = version + 1
     where tenant_id = '11111111-1111-1111-1111-111111111111';
    raise exception 'F16: a save cannot give itself the right';
  exception when check_violation then
    if sqlerrm not like '%needs the right%' then raise; end if;
  end;
end $$;
reset role;
do $$ begin perform set_config('request.jwt.claims', public.test_claims('11111111-1111-1111-1111-1111111116a1','hq@a.test','{"tenantId":"11111111-1111-1111-1111-111111111111","role":"custom_hq_desk"}'), false); end $$;
set role authenticated;
update public.tenant_workspace_state
   set payload = jsonb_set(payload, '{srrs}', (select jsonb_agg(case when x ->> 'id' = 'rr-2' then x || '{"status":"Approved","approvedById":"11111111-1111-1111-1111-1111111116a1"}'::jsonb else x end) from jsonb_array_elements(payload -> 'srrs') x)),
       version = version + 1
 where tenant_id = '11111111-1111-1111-1111-111111111111';
-- an unrelated save never runs the check (fast path) and never blocks
update public.tenant_workspace_state set payload = payload || '{"note":"f16"}'::jsonb, version = version + 1
 where tenant_id = '11111111-1111-1111-1111-111111111111';
reset role;

-- the SQL editor / service role is never blocked, also with the switch on
reset role;
do $$ begin perform set_config('request.jwt.claims', '', false); end $$;
update public.tenant_workspace_state
   set payload = jsonb_set(payload, '{srrs}', (payload -> 'srrs') || '[{"id":"rr-sql","status":"Approved"}]'::jsonb), version = version + 1
 where tenant_id = '11111111-1111-1111-1111-111111111111';

do $$ begin
  assert (select count(*) from jsonb_array_elements((select payload -> 'srrs' from public.tenant_workspace_state where tenant_id = '11111111-1111-1111-1111-111111111111')) x
           where x ->> 'status' in ('Approved', 'Utilised')) = 4, 'F16: rr-off, rr-1, rr-2 and rr-sql approved; rr-own never saved';
end $$;

-- put company A back as it was (as the SQL editor)
update public.tenant_workspace_state set payload = (select payload from f16_before), version = version + 1
 where tenant_id = '11111111-1111-1111-1111-111111111111';
delete from public.users where id in ('11111111-1111-1111-1111-1111111116a1', '11111111-1111-1111-1111-1111111116a2');
drop table f16_before;
\echo ok - F16 switch only by Super Admin; ON: Operations and an unticked custom role refused, own request refused, other login id refused, Super Admin and a ticked custom role approve; OFF: saved approval allowed; Utilised and unrelated saves never blocked
