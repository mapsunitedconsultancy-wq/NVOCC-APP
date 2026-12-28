-- Test stub only. Never run on the real project.
--
-- Fix 11 (Part 0.2). The base tables of the real Supabase project (tenants, users, the user_role enum,
-- tenant_workspace_state, parties) were created by hand long ago; no migration in this repo creates them.
-- This file builds a minimal, Supabase-shaped copy of them in a THROWAWAY local Postgres so that every migration
-- in supabase/migrations can be run (twice) and the row-level-security rules can be tested as a staff login,
-- a Customer login and a login with no users row.
--
-- It also builds tiny stand-ins for the parts of Supabase the migrations call:
--   auth.users, auth.uid(), auth.jwt(), auth.role()   (read from the request.jwt.claims setting, like Supabase)
--   storage.buckets, storage.objects, storage.foldername()
--   the roles anon, authenticated, service_role
--
-- Columns: every column any migration, the app (src/services) or an edge function (supabase/functions) reads or writes.

-- ── roles ──────────────────────────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;

-- ── auth ───────────────────────────────────────────────────────────────────────────────────────────────────────
create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  created_at timestamptz not null default now(),
  raw_app_meta_data jsonb not null default '{}'::jsonb,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);

create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;
create or replace function auth.role() returns text language sql stable as $$
  select nullif(auth.jwt() ->> 'role', '')
$$;
grant execute on all functions in schema auth to anon, authenticated, service_role;

-- ── storage ────────────────────────────────────────────────────────────────────────────────────────────────────
create schema if not exists storage;
grant usage on schema storage to anon, authenticated, service_role;

create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text not null,
  owner uuid,
  created_at timestamptz default now()
);
alter table storage.objects enable row level security;
create or replace function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:greatest(array_length(string_to_array(name, '/'), 1) - 1, 0)]
$$;
grant all on storage.buckets, storage.objects to authenticated, service_role;
grant execute on all functions in schema storage to anon, authenticated, service_role;

-- ── public base tables (hand-made in the real project) ────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'user_role') then
    -- exactly the five fixed roles the app uses (src/types/index.ts UserRole, src/utils/rbac.ts)
    create type public.user_role as enum ('super_admin', 'operations', 'finance', 'sales', 'customer');
  end if;
end $$;

create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  code text unique,
  legal_name text,
  trade_name text,
  gstin text,
  pan text,
  iec text,
  base_currency text default 'INR',
  is_active boolean default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz default now()
);

create table if not exists public.users (
  id uuid primary key,
  tenant_id uuid,
  email text,
  name text,
  contact_person text,
  firm_name text,
  company_name text,
  phone text,
  gst_number text,
  plan text,
  role public.user_role default 'operations',
  title text,
  department text,
  avatar text,
  status text default 'active',
  -- Fix 14 S6: live has had this column from the start; it is in the stub so the contract test and the identity tests
  -- can prove a removed login is refused everywhere.
  deleted_at timestamptz,
  last_login timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz default now()
);

-- Fix 14 S6: live has this rule as a UNIQUE CONSTRAINT; fix 14 narrows it to logins that have not been removed. The
-- stub starts with the live shape (every row, as a constraint) so the harness proves the change really happens, and so
-- live_mirror.sql's own guard on the same name finds it already there.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'uq_tenant_user_email') then
    alter table public.users add constraint uq_tenant_user_email unique (tenant_id, email);
  end if;
end $$;

create table if not exists public.parties (
  id uuid primary key default gen_random_uuid(),
  tenant_id text,
  name text,
  party_code text,
  legal_name text,
  gstin text,
  pan text,
  iec text,
  is_self boolean default false,
  deleted_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.tenant_workspace_state (
  tenant_id text primary key,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Supabase grants the API roles full table privileges by default; row-level security does the narrowing.
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

-- Fix 14 S2: the two storage buckets live really has. workspace-files is private (fix 9) and is created by the
-- fix 9 migration; firm-branding is the older public bucket (created 4-Dec-2026, before these migrations).
insert into storage.buckets (id, name, public) values ('firm-branding', 'firm-branding', true)
  on conflict (id) do nothing;

-- ── Fix 14 S2: the public REFERENCE tables, exactly as live has them ────────────────────────────────────────────
-- These five are the only public tables live lets a signed-out visitor read, and each has one permissive
-- "public_read_*" SELECT policy. public.ports is the one the app really reads (the connection health check).
create table if not exists public.ports (
  locode char(5) primary key,
  name varchar not null default '',
  country_code char(2) not null default 'IN',
  port_type varchar not null default 'seaport',
  lat numeric,
  lng numeric,
  icegate_port_code varchar,
  created_at timestamptz not null default clock_timestamp()
);
create table if not exists public.container_types (
  code varchar primary key,
  description varchar not null default '',
  teu numeric not null default 1
);
create table if not exists public.currencies (
  code char(3) primary key,
  name varchar not null default ''
);
create table if not exists public.fx_rates (
  id uuid primary key default gen_random_uuid(),
  base_code char(3) not null default 'USD',
  quote_code char(3) not null default 'INR',
  rate numeric not null default 1,
  as_of date not null default current_date
);
create table if not exists public.shipping_lines (
  scac varchar primary key,
  name varchar not null default ''
);
do $ref$
declare t text; pol text;
begin
  foreach t in array array['ports', 'container_types', 'currencies', 'fx_rates', 'shipping_lines'] loop
    execute format('alter table public.%I enable row level security', t);
    pol := 'public_read_' || t;
    execute format('drop policy if exists %I on public.%I', pol, t);
    execute format('create policy %I on public.%I as permissive for select to public using (true)', pol, t);
  end loop;
end $ref$;

