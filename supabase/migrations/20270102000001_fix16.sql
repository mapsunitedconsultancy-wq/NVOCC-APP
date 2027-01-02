-- ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
-- FIX 16: RATE APPROVAL SWITCH, CHECKED BY THE SERVER. Run this in the Supabase SQL editor as ONE run. If the Fix 13 /
-- Fix 14 SQL files (20261228000001..3) are still waiting to be run, run those first; this file does not need them
-- (tested both ways on a live-shaped copy).
--
-- It is safe to run twice. It changes NO company data and NO login row. It adds one check to the save of a company's
-- data (public.tenant_workspace_state), the same way Fix 11 checks invoice numbers on save.
--
-- What it does, in plain words:
--   Each company has a switch "Rate approval needed" (Settings > Approvals), saved with the company's data under
--   flowSettings.rateApprovalNeeded. It is OFF unless the company turns it on.
--   1. Only a Super Admin (or a custom role given "Change company settings") can turn the switch on or off.
--   2. While it is ON, a save that APPROVES a rate request is refused unless it comes from the login that approved it,
--      that login is a Super Admin or has a custom role with "Approve a rate request", and it is not the person who
--      asked for the rate. (The app already refuses all three; this stops a changed browser from skipping them.)
--   3. While it is OFF nothing is checked: a complete rate request is approved when it is saved (the app writes who).
--   The service role and the SQL editor (no signed-in login) are never blocked. Requests that were already approved
--   before a save never block it.
--   4. Read-only checks at the bottom.
-- ═══════════════════════════════════════════════════════════════════════════════════════════════════════════

create or replace function public.tg_workspace_check_rate_requests()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  uid text := coalesce(auth.uid()::text, '');
  role_now text;
  was_on boolean := false;
  is_on boolean := coalesce(new.payload -> 'flowSettings' ->> 'rateApprovalNeeded', '') = 'true';
  old_roles jsonb := '[]'::jsonb;
  old_srrs jsonb := '[]'::jsonb;
  new_srrs jsonb := case when jsonb_typeof(new.payload -> 'srrs') = 'array' then new.payload -> 'srrs' else '[]'::jsonb end;
  may_rates boolean;
  problem text;
begin
  -- the service role, the SQL editor and migrations are not a signed-in login
  if uid = '' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    -- fast path: most saves do not touch rate requests or the switch
    if (new.payload -> 'srrs') is not distinct from (old.payload -> 'srrs')
       and (new.payload -> 'flowSettings') is not distinct from (old.payload -> 'flowSettings') then
      return new;
    end if;
    was_on := coalesce(old.payload -> 'flowSettings' ->> 'rateApprovalNeeded', '') = 'true';
    -- a custom role's ticks as they were BEFORE this save: a save cannot give itself a right
    old_roles := case when jsonb_typeof(old.payload -> 'customRoles') = 'array' then old.payload -> 'customRoles' else '[]'::jsonb end;
    old_srrs := case when jsonb_typeof(old.payload -> 'srrs') = 'array' then old.payload -> 'srrs' else '[]'::jsonb end;
  end if;

  role_now := public.current_user_role();

  -- 1. the switch itself
  if was_on is distinct from is_on then
    if not (role_now = 'super_admin'
            or exists (select 1 from jsonb_array_elements(old_roles) r
                        where r ->> 'id' = role_now and jsonb_typeof(r -> 'actions') = 'array' and (r -> 'actions') ? 'settings.edit')) then
      raise exception 'Only a Super Admin can turn "Rate approval needed" on or off.' using errcode = 'check_violation';
    end if;
  end if;

  -- 3. switch OFF: nothing more to check
  if not is_on then
    return new;
  end if;

  -- 2. switch ON: every rate request that this save makes Approved (or Utilised) for the first time
  may_rates := role_now = 'super_admin'
    or exists (select 1 from jsonb_array_elements(old_roles) r
                where r ->> 'id' = role_now and jsonb_typeof(r -> 'actions') = 'array' and (r -> 'actions') ? 'rates.approve');

  with fresh as (
    select n.x
      from jsonb_array_elements(new_srrs) n(x)
     where coalesce(n.x ->> 'status', '') in ('Approved', 'Utilised')
       and coalesce(n.x ->> 'deletedAt', '') = ''
       and not exists (select 1 from jsonb_array_elements(old_srrs) o(x)
                        where o.x ->> 'id' = n.x ->> 'id'
                          and coalesce(o.x ->> 'status', '') in ('Approved', 'Utilised'))
  )
  select case
           when not may_rates
             then format('Rate request %s: approving it needs the right "Approve a rate request" (rate approval is on for this company).', coalesce(nullif(x ->> 'srrNumber', ''), x ->> 'id'))
           when coalesce(x ->> 'approvedById', '') <> uid
             then format('Rate request %s: only the person approving it can save the approval.', coalesce(nullif(x ->> 'srrNumber', ''), x ->> 'id'))
           when coalesce(x ->> 'requestedById', '') = uid
             then format('Rate request %s: nobody approves their own rate request.', coalesce(nullif(x ->> 'srrNumber', ''), x ->> 'id'))
         end
    into problem
    from fresh
   where not may_rates
      or coalesce(x ->> 'approvedById', '') <> uid
      or coalesce(x ->> 'requestedById', '') = uid
   limit 1;

  if problem is not null then
    raise exception '%', problem using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

do $$
begin
  if to_regclass('public.tenant_workspace_state') is not null then
    drop trigger if exists trg_workspace_check_rate_requests on public.tenant_workspace_state;
    create trigger trg_workspace_check_rate_requests
      before insert or update of payload on public.tenant_workspace_state
      for each row execute function public.tg_workspace_check_rate_requests();
  end if;
end $$;

do $$ begin raise notice 'Fix 16 SQL finished. Now run the read-only checks below and send the answers to Aman.'; end $$;

-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────
-- READ-ONLY CHECKS (nothing here changes data). Copy each one into the SQL editor; the answer to expect is next to it.
--
-- F16.1 the check is in place (expect 1 row: trg_workspace_check_rate_requests, enabled O):
--   select tgname, tgenabled from pg_trigger where tgrelid = 'public.tenant_workspace_state'::regclass and tgname = 'trg_workspace_check_rate_requests';
--
-- F16.2 the function has a fixed search path (expect 1 row with search_path=public):
--   select proname, proconfig from pg_proc where proname = 'tg_workspace_check_rate_requests';
--
-- F16.3 which companies have the switch ON (expect 0 until a company turns it on; company keys and counts only):
--   select count(*) filter (where payload -> 'flowSettings' ->> 'rateApprovalNeeded' = 'true') as switch_on,
--          count(*) as companies
--     from public.tenant_workspace_state;
-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────
