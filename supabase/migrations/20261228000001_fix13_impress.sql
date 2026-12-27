-- ═══════════════════════════════════════════════════════════════════════════════════════════════════
-- Fix 13: two new company tables for the seven new features.
--
-- WHAT IT ADDS
--   1. public.tenant_rate_rows          the shipping lines' rates (Quotations > Rates). Staff of the company read, add and
--                                       change their own rows; "undo an upload" only marks rows, nothing is ever deleted.
--   2. public.ai_usage                  one row per AI reading / question: who, when, how many tokens. NEVER the document,
--                                       the question or the answer. Only the server function writes it.
--   3. public.ai_usage_this_month(text) how many of this month's AI limit the caller's company has used (India time).
--   4. public.tenant_rate_uploads() and public.tenant_rates_expiring(int): the uploads list and "rates ending soon",
--      counted in the database so the browser never downloads thousands of rows. Both read only what the caller may read.
--
-- HOW TO RUN (Utsav)
--   Backup first (supabase db dump). Then paste this WHOLE file in the SQL editor and press Run once: it runs as one
--   transaction. It is safe to run twice. Read the notices: each one says what to check. Then run the read-only checks
--   at the bottom (lines that start with "-- CHECK:") and send the results to Aman.
--
-- It changes no existing table, deletes no row and rewrites no data.
-- ═══════════════════════════════════════════════════════════════════════════════════════════════════

-- ── S1. the lines' rates ───────────────────────────────────────────────────────────────────────────
create table if not exists public.tenant_rate_rows (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null,
  upload_id uuid not null,
  carrier_name text not null,
  carrier_scac text,
  pol_code text not null,
  pod_code text not null,
  via_code text,
  equipment text not null,
  currency text not null default 'USD',
  base_freight numeric(12,2) not null,
  surcharges jsonb not null default '[]'::jsonb,
  all_in numeric(12,2) not null,
  valid_from date not null,
  valid_to date not null,
  transit_days int,
  free_days_pol int,
  free_days_pod int,
  service text,
  contract_ref text,
  remarks text,
  source_file text,
  created_by uuid default auth.uid(),
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  deleted_at timestamptz,
  constraint tenant_rate_rows_all_in_check check (all_in >= base_freight),
  constraint tenant_rate_rows_valid_check check (valid_to >= valid_from)
);

create index if not exists tenant_rate_rows_lane_idx
  on public.tenant_rate_rows (tenant_id, pol_code, pod_code, equipment, valid_to) where deleted_at is null;
create index if not exists tenant_rate_rows_upload_idx
  on public.tenant_rate_rows (tenant_id, upload_id);

alter table public.tenant_rate_rows enable row level security;

-- This project gives anon and authenticated every right on a new table by default: take them back, then give only what is needed.
revoke all on public.tenant_rate_rows from anon, authenticated, public;
grant select, insert, update on public.tenant_rate_rows to authenticated;   -- no DELETE: rows are only marked deleted

create or replace function public.tenant_rate_rows_touch() returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end
$$;
revoke all on function public.tenant_rate_rows_touch() from public, anon, authenticated;

drop trigger if exists tenant_rate_rows_touch on public.tenant_rate_rows;
create trigger tenant_rate_rows_touch before update on public.tenant_rate_rows
  for each row execute function public.tenant_rate_rows_touch();

-- ── S2. AI use (numbers only) ──────────────────────────────────────────────────────────────────────
create table if not exists public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null,
  user_id uuid,
  action text not null,
  doc_kind text,
  model text,
  input_tokens int,
  output_tokens int,
  ok boolean not null,
  question_start boolean not null default false,
  created_at timestamptz default now(),
  constraint ai_usage_action_check check (action in ('read_document', 'ask'))
);

create index if not exists ai_usage_month_idx on public.ai_usage (tenant_id, created_at);

alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated, public;
grant select on public.ai_usage to authenticated;                           -- the browser can only read it

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert on public.ai_usage to service_role;                -- the ai-assist function writes it
  else
    raise notice 'Fix 13: the role service_role was not found, so the ai-assist function may not be able to log AI use. Check the project.';
  end if;
end
$$;

-- ── Policies: the same pattern as the fix 10 / fix 11 company tables (customer_portal_tokens) ──────
do $$
begin
  if to_regprocedure('public.current_workspace_key()') is null
     or to_regprocedure('public.current_user_role()') is null
     or to_regprocedure('public.current_company_ids()') is null then
    raise notice 'Fix 13: current_workspace_key() / current_user_role() / current_company_ids() are missing, so no policy was made and both new tables stay closed to everyone. Run fix10.sql and fix11.sql first, then run this file again.';
    return;
  end if;

  execute 'drop policy if exists fix13_staff_rate_rows on public.tenant_rate_rows';
  execute $p$create policy fix13_staff_rate_rows on public.tenant_rate_rows as permissive for all to authenticated
    using ((tenant_id = public.current_workspace_key()) and (public.current_user_role() <> 'customer'::text))
    with check ((tenant_id = public.current_workspace_key()) and (public.current_user_role() <> 'customer'::text))$p$;
  execute 'drop policy if exists round8c_own_company_only on public.tenant_rate_rows';
  execute $p$create policy round8c_own_company_only on public.tenant_rate_rows as restrictive for all to authenticated
    using (tenant_id = any (public.current_company_ids())) with check (tenant_id = any (public.current_company_ids()))$p$;

  execute 'drop policy if exists fix13_staff_ai_usage on public.ai_usage';
  execute $p$create policy fix13_staff_ai_usage on public.ai_usage as permissive for select to authenticated
    using ((tenant_id = public.current_workspace_key()) and (public.current_user_role() <> 'customer'::text))$p$;
  execute 'drop policy if exists round8c_own_company_only on public.ai_usage';
  execute $p$create policy round8c_own_company_only on public.ai_usage as restrictive for all to authenticated
    using (tenant_id = any (public.current_company_ids())) with check (tenant_id = any (public.current_company_ids()))$p$;
exception when others then
  raise notice 'Fix 13: the policies were not made (%). Both new tables stay closed until this is solved. Send this line to Claude.', sqlerrm;
end
$$;

-- ── S3. this month's use (India time) ──────────────────────────────────────────────────────────────
-- SECURITY INVOKER: it counts only the rows the caller may read. A question can take several rounds; it counts once.
create or replace function public.ai_usage_this_month(p_action text) returns integer
language sql
stable
security invoker
set search_path = public
as $$
  select count(*)::int
    from public.ai_usage u
   where u.action = p_action
     and u.created_at >= (date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')
     and (u.ok or u.input_tokens is not null)
     and (p_action <> 'ask' or u.question_start)
$$;
revoke all on function public.ai_usage_this_month(text) from public, anon, authenticated;
grant execute on function public.ai_usage_this_month(text) to authenticated;

-- ── S3b. two read-only summaries of the caller's own rates ─────────────────────────────────────────
create or replace function public.tenant_rate_uploads()
returns table (upload_id uuid, carrier_name text, source_file text, row_count bigint, valid_from date, valid_to date, created_at timestamptz)
language sql
stable
security invoker
set search_path = public
as $$
  select r.upload_id, min(r.carrier_name), min(r.source_file), count(*), min(r.valid_from), max(r.valid_to), min(r.created_at)
    from public.tenant_rate_rows r
   where r.deleted_at is null
   group by r.upload_id
   order by min(r.created_at) desc
   limit 200
$$;
revoke all on function public.tenant_rate_uploads() from public, anon, authenticated;
grant execute on function public.tenant_rate_uploads() to authenticated;

-- a lane the same line already renewed is left out
create or replace function public.tenant_rates_expiring(p_days int)
returns table (carrier_name text, row_count bigint, first_valid_to date)
language sql
stable
security invoker
set search_path = public
as $$
  with t as (select (now() at time zone 'Asia/Kolkata')::date as today)
  select r.carrier_name, count(*), min(r.valid_to)
    from public.tenant_rate_rows r cross join t
   where r.deleted_at is null
     and r.valid_to between t.today and t.today + p_days
     and not exists (
       select 1 from public.tenant_rate_rows n
        where n.deleted_at is null and n.tenant_id = r.tenant_id and n.pol_code = r.pol_code and n.pod_code = r.pod_code
          and n.equipment = r.equipment and upper(n.carrier_name) = upper(r.carrier_name) and n.valid_to > t.today + p_days)
   group by r.carrier_name
   order by min(r.valid_to)
$$;
revoke all on function public.tenant_rates_expiring(int) from public, anon, authenticated;
grant execute on function public.tenant_rates_expiring(int) to authenticated;

-- ── S4. READ-ONLY CHECKS (run them after the file: copy each select line WITHOUT its two dashes) ──
-- CHECK: both tables are there with row-level security on (expect 2 rows, both true)
-- select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relname in ('tenant_rate_rows','ai_usage') order by 1;
-- CHECK: the policies (expect 2 per table: one fix13_ PERMISSIVE and round8c_own_company_only RESTRICTIVE)
-- select tablename, policyname, permissive, cmd, roles from pg_policies where schemaname = 'public' and tablename in ('tenant_rate_rows','ai_usage') order by 1, 2;
-- CHECK: anon can do nothing (expect every column false)
-- select t, has_table_privilege('anon', t, 'select') as sel, has_table_privilege('anon', t, 'insert') as ins, has_table_privilege('anon', t, 'update') as upd, has_table_privilege('anon', t, 'delete') as del from unnest(array['public.tenant_rate_rows','public.ai_usage']) t;
-- CHECK: a signed-in login cannot write ai_usage and cannot delete rates (expect false, false)
-- select has_table_privilege('authenticated', 'public.ai_usage', 'insert') as ai_insert, has_table_privilege('authenticated', 'public.tenant_rate_rows', 'delete') as rate_delete;
-- CHECK: anon can run none of the three functions (expect false, false, false)
-- select has_function_privilege('anon', 'public.ai_usage_this_month(text)', 'execute') as f1, has_function_privilege('anon', 'public.tenant_rate_uploads()', 'execute') as f2, has_function_privilege('anon', 'public.tenant_rates_expiring(int)', 'execute') as f3;
-- CHECK: both are empty on the first run (expect 0, 0)
-- select (select count(*) from public.tenant_rate_rows) as rate_rows, (select count(*) from public.ai_usage) as ai_rows;
