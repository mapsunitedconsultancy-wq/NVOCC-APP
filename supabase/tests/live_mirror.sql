-- Test only. Never run on the real project. Shaped like the live project as read on 27-Dec-2026.
--
-- Fix 12 (T1). Applied by `supabase/tests/run_migrations_twice.sh live`, AFTER base_stub.sql and BEFORE the main
-- versions of the migrations up to fix 9. base_stub.sql is a clean, made-up copy of the hand-made tables; the live
-- project is not shaped like it. This file adds what the live project has and base_stub does not (read-only reads of
-- the live catalog on 27-Dec-2026: structure only, never row contents):
--   - users.role NOT NULL, default 'operations'::user_role, the (tenant_id, role, status) index, users.email NOT NULL,
--     the unique (tenant_id, email) and the tenant_id -> tenants(id) foreign key
--   - the audit trigger on users (fn_append_audit_log -> audit_log, SECURITY DEFINER, no search_path)
--   - every hand-made policy on tenant_workspace_state, users and tenants (exactly as pg_policies shows them)
--   - the 35 tables that today carry ONLY the restrictive round8c rule (stubs with a tenant_id)
--   - the old 4-argument allocate_doc_number (returns text, SECURITY DEFINER, EXECUTE for PUBLIC / anon / authenticated)
--   - v_active_shipments: a SECURITY DEFINER view (the default kind) over a shipments stub, anon may select
--   - the firm-branding bucket (public) and its four policies
--   - the event trigger ensure_rls -> rls_auto_enable() (row-level security on for every new public table)
--   - auth_tenant_id() as live, and row-level security ON for every public table (it is on for every one live)
-- The 7-value enum public.user_role is created by run_migrations_twice.sh BEFORE base_stub.sql.

\set ON_ERROR_STOP 1

-- ── users, as live ─────────────────────────────────────────────────────────────────────────────────────────────
alter table public.users add column if not exists branch_id uuid;
alter table public.users add column if not exists deleted_at timestamptz;
alter table public.users alter column role set default 'operations'::public.user_role;
update public.users set role = 'operations' where role is null;
alter table public.users alter column role set not null;
alter table public.users alter column email set not null;
create index if not exists idx_users_tenant_role_status on public.users (tenant_id, role, status);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'uq_tenant_user_email') then
    alter table public.users add constraint uq_tenant_user_email unique (tenant_id, email);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'users_tenant_id_fkey') then
    alter table public.users add constraint users_tenant_id_fkey foreign key (tenant_id) references public.tenants (id) on delete cascade;
  end if;
end $$;
alter table public.tenants add column if not exists logo_url text;
alter table public.tenants add column if not exists letterhead_url text;

-- ── tenant_workspace_state.version (live has it; round11c adds it when missing) ───────────────────────────────
alter table public.tenant_workspace_state add column if not exists version bigint not null default 1;

-- ── the 35 tables that carry ONLY the restrictive round8c rule live (L7) ────────────────────────────────────────
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  entity_table varchar not null,
  entity_id varchar not null,
  action varchar not null,
  before_snapshot jsonb,
  after_snapshot jsonb,
  actor_id uuid,
  actor_role varchar,
  ip_address inet,
  created_at timestamptz not null default clock_timestamp()
);
create table if not exists public.document_counters (
  tenant_id text not null,
  doc_type text not null,
  fy text not null,
  last_seq bigint not null default 0,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, doc_type, fy)
);
create table if not exists public.webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  url text not null default '',
  secret varchar not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default clock_timestamp()
);
create table if not exists public.number_series (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  doc_type varchar not null default '',
  financial_year varchar not null default '',
  prefix varchar not null default '',
  current_seq bigint not null default 0
);
create table if not exists public.outbox (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  event_type varchar not null default '',
  entity_id varchar not null default '',
  payload jsonb not null default '{}'::jsonb,
  status varchar not null default 'pending'
);
do $$
declare t text;
begin
  foreach t in array array[
    'advance_filings', 'agent_ledger_entries', 'agent_settlements', 'ai_insights', 'approval_requests', 'approval_rules',
    'bl_templates', 'branches', 'cha_jobs', 'commission_rules', 'consolidations', 'containers', 'dd_slabs',
    'delivery_orders', 'dg_declarations', 'documents', 'egm_filings', 'igm_records', 'insurance_policies',
    'integration_logs', 'lc_records', 'master_bls', 'message_templates', 'messages', 'quotations', 'rate_cards',
    'shipping_instructions', 'transporter_rate_cards', 'trucking_trips'
  ] loop
    execute format('create table if not exists public.%I (id uuid primary key default gen_random_uuid(), tenant_id uuid not null, created_at timestamptz default now())', t);
  end loop;
end $$;
-- (parties is created by base_stub.sql; it is the 35th table)

-- ── shipments + the SECURITY DEFINER view (L12) ─────────────────────────────────────────────────────────────────
create table if not exists public.shipments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  shipment_no varchar not null default '',
  status text not null default 'booked',
  is_seed boolean not null default false,
  deleted_at timestamptz,
  created_at timestamptz not null default clock_timestamp()
);
create or replace view public.v_active_shipments as
  select id, tenant_id, shipment_no, status, is_seed, deleted_at, created_at
    from public.shipments
   where deleted_at is null and coalesce(is_seed, false) = false
     and upper(status) <> all (array['DELIVERED', 'CLOSED', 'CANCELLED']);

-- Supabase: the API roles have full table privileges on every public table (L6); row-level security narrows them.
grant all on all tables in schema public to anon, authenticated, service_role;

-- ── auth_tenant_id(), as live (SECURITY DEFINER, no search_path) ────────────────────────────────────────────────
create or replace function public.auth_tenant_id()
returns uuid
language plpgsql
stable security definer
as $function$
begin
  return coalesce(
    (current_setting('request.jwt.claims', true)::jsonb -> 'app_metadata' ->> 'tenant_id')::uuid,
    (select tenant_id from users where id = auth.uid())
  );
end;
$function$;

-- ── audit trigger on users, as live ─────────────────────────────────────────────────────────────────────────────
create or replace function public.fn_append_audit_log()
returns trigger
language plpgsql
security definer
as $function$
declare
  v_tenant uuid;
  v_rec_id text;
begin
  v_rec_id := coalesce(to_jsonb(new)->>'id', to_jsonb(old)->>'id', 'unknown');
  begin
    v_tenant := coalesce((to_jsonb(new)->>'tenant_id')::uuid, (to_jsonb(old)->>'tenant_id')::uuid);
  exception when others then
    v_tenant := null;
  end;
  if to_regclass('public.audit_log') is not null and v_tenant is not null then
    insert into audit_log(tenant_id, entity_table, entity_id, action, before_snapshot, after_snapshot, actor_id, created_at)
    values (v_tenant, tg_table_name, v_rec_id, tg_op,
            case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) else null end,
            case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) else null end,
            auth.uid(), clock_timestamp());
  end if;
  return coalesce(new, old);
end;
$function$;
drop trigger if exists trg_audit_users on public.users;
create trigger trg_audit_users after insert or update or delete on public.users
  for each row execute function public.fn_append_audit_log();

-- ── the old numbering function, as live (L8) ────────────────────────────────────────────────────────────────────
create or replace function public.allocate_doc_number(p_tenant_id text, p_doc_type text, p_fy text, p_prefix text default 'MAPS'::text)
returns text
language plpgsql
security definer
as $function$
declare
  v_seq bigint;
  v_clean_prefix text := regexp_replace(coalesce(nullif(trim(p_prefix), ''), 'MAPS'), '/+$', '');
  v_type text := upper(coalesce(p_doc_type, 'INVOICE'));
begin
  insert into document_counters (tenant_id, doc_type, fy, last_seq)
  values (p_tenant_id, v_type, p_fy, 1)
  on conflict (tenant_id, doc_type, fy)
  do update set last_seq = document_counters.last_seq + 1, updated_at = clock_timestamp()
  returning last_seq into v_seq;
  if v_type in ('CREDIT_NOTE', 'CN') then
    return v_clean_prefix || '/' || p_fy || '/CN/' || lpad(v_seq::text, 4, '0');
  end if;
  return v_clean_prefix || '/' || p_fy || '/' || lpad(v_seq::text, 4, '0');
end;
$function$;
grant execute on function public.allocate_doc_number(text, text, text, text) to public, anon, authenticated;

-- ── row-level security is on for every public table live ────────────────────────────────────────────────────────
do $$
declare r record;
begin
  for r in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' loop
    execute format('alter table public.%I enable row level security', r.relname);
  end loop;
end $$;

-- ── hand-made policies (L6), exactly as live ────────────────────────────────────────────────────────────────────
drop policy if exists tenant_workspace_read on public.tenant_workspace_state;
create policy tenant_workspace_read on public.tenant_workspace_state as permissive for select to authenticated using (true);
drop policy if exists tenant_workspace_write on public.tenant_workspace_state;
create policy tenant_workspace_write on public.tenant_workspace_state as permissive for all to authenticated using (true) with check (true);

drop policy if exists users_anon_check_email on public.users;
create policy users_anon_check_email on public.users as permissive for select to anon using (true);
drop policy if exists users_read_all_authenticated on public.users;
create policy users_read_all_authenticated on public.users as permissive for select to authenticated using (true);
drop policy if exists users_manage_own on public.users;
create policy users_manage_own on public.users as permissive for all to authenticated using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists users_insert_own on public.users;
create policy users_insert_own on public.users as permissive for insert to authenticated with check (id = auth.uid());
drop policy if exists users_update_own on public.users;
create policy users_update_own on public.users as permissive for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists tenants_authenticated_all on public.tenants;
create policy tenants_authenticated_all on public.tenants as permissive for all to authenticated using (true) with check (true);
drop policy if exists tenants_manage_authenticated on public.tenants;
create policy tenants_manage_authenticated on public.tenants as permissive for all to authenticated using (true) with check (true);
drop policy if exists tenant_isolation_tenants on public.tenants;
create policy tenant_isolation_tenants on public.tenants as permissive for all to public using (id = public.auth_tenant_id());

-- ── firm-branding bucket and its four policies (L11) ────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public) values ('firm-branding', 'firm-branding', true) on conflict (id) do nothing;
grant select on storage.objects to anon;
drop policy if exists "Public read access for firm branding" on storage.objects;
create policy "Public read access for firm branding" on storage.objects for select to public using (bucket_id = 'firm-branding'::text);
drop policy if exists "Authenticated upload for firm branding" on storage.objects;
create policy "Authenticated upload for firm branding" on storage.objects for insert to authenticated with check (bucket_id = 'firm-branding'::text);
drop policy if exists "Authenticated update for firm branding" on storage.objects;
create policy "Authenticated update for firm branding" on storage.objects for update to authenticated using (bucket_id = 'firm-branding'::text);
drop policy if exists "Authenticated delete for firm branding" on storage.objects;
create policy "Authenticated delete for firm branding" on storage.objects for delete to authenticated using (bucket_id = 'firm-branding'::text);
insert into storage.objects (bucket_id, name) values ('firm-branding', 'old-branding-folder/logo.png');

-- ── event trigger ensure_rls (L9), as live ──────────────────────────────────────────────────────────────────────
create or replace function public.rls_auto_enable()
returns event_trigger
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  cmd record;
  tbl name;
begin
  for cmd in
    select * from pg_event_trigger_ddl_commands()
     where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO') and object_type in ('table', 'partitioned table')
  loop
    if cmd.schema_name is not null and cmd.schema_name in ('public') then
      begin
        select c.relname into tbl from pg_catalog.pg_class c where c.oid = cmd.objid;
        execute format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
      exception when others then
        raise log 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      end;
    end if;
  end loop;
end;
$function$;
do $$ begin
  if not exists (select 1 from pg_event_trigger where evtname = 'ensure_rls') then
    create event trigger ensure_rls on ddl_command_end execute function public.rls_auto_enable();
  end if;
end $$;
