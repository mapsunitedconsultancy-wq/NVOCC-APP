-- Round 11c, Part A: data safety for a team (version-checked company workspace + insert-only audit log).
--
-- >>> MUST BE RUN IN SUPABASE AFTER MERGING (developer: read it first, run it in the SQL editor). <<<
-- Safe to run more than once. It DELETES NOTHING and edits no business record.
-- Run it AFTER 20261214000001, 20261215000001 and 20261216000001 (it uses public.current_company_ids()).
--
-- Why
--   Before this file every page load saved the whole company snapshot (table tenant_workspace_state, "last write wins").
--   A browser holding an older copy could wipe what a colleague had just saved; the 6:07 PM "Created User Login" audit
--   row disappeared that way, because the audit log lived inside that snapshot.
--
-- What it does
--   1. tenant_workspace_state gets a "version" number. Every UPDATE must carry version = (old version + 1). The app
--      saves with  UPDATE ... WHERE version = <the version it loaded>  so a copy based on an older version changes 0 rows
--      (the app then reloads the latest data and says "Someone else changed this, please re-check and save again").
--      A trigger also REFUSES any browser update that does not move the version by exactly one, so an older cached copy of
--      the app (which still does the old "overwrite" save) is stopped at the database as well.
--      The service role and the SQL editor (owner) are not affected, so admin repairs still work.
--   2. public.tenant_audit_events: the audit log in its own table. App users can read their own company's rows and INSERT
--      rows for their own company. They cannot update or delete: no UPDATE/DELETE privilege, no policy, and a trigger.
--      Each row has a unique (tenant_id, event_id), so a retry never duplicates and nothing is overwritten.
--      The admin-users Edge Function (service role) also writes here (redeploy it, see the PR notes).
--   3. Copies every audit row that is still inside a saved snapshot (payload -> 'auditLogs') into the new table.
--      The snapshot itself is NOT edited: nothing is removed. Rows already copied are skipped.

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Version-checked company workspace
-- ---------------------------------------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.tenant_workspace_state') is null then
    raise notice 'tenant_workspace_state does not exist here: step 1 skipped';
    return;
  end if;

  alter table public.tenant_workspace_state add column if not exists version bigint not null default 1;

  create or replace function public.workspace_state_version_guard()
  returns trigger
  language plpgsql
  as $fn$
  begin
    -- Browser (authenticated / anon) updates must be based on the stored version: version = old version + 1.
    if coalesce(auth.role(), '') in ('authenticated', 'anon') then
      if new.version is distinct from old.version + 1 then
        raise exception 'workspace_stale: this copy is older than the saved company data. Reload and save again.'
          using errcode = 'P0001';
      end if;
    elsif new.version is not distinct from old.version then
      new.version := old.version + 1; -- admin / service-role edits still move the version, so open browsers notice
    end if;
    new.updated_at := now();
    return new;
  end
  $fn$;

  drop trigger if exists trg_workspace_state_version_guard on public.tenant_workspace_state;
  create trigger trg_workspace_state_version_guard
    before update on public.tenant_workspace_state
    for each row execute function public.workspace_state_version_guard();
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Insert-only audit log
-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.tenant_audit_events (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    text not null,                    -- the company key (same value as tenant_workspace_state.tenant_id)
  event_id     text not null,                    -- id made by the app / the Edge Function; makes a retry harmless
  occurred_at  timestamptz not null default now(),
  ts_label     text,                             -- the time as the screen shows it, e.g. "14 Dec 2026 16:05 IST"
  user_name    text,
  user_id      text,
  user_role    text,
  action       text not null default '',
  module       text not null default '',
  entity_id    text,
  details      text,
  old_value    text,
  new_value    text,
  source       text not null default 'app',      -- app | admin-users | migrated
  created_at   timestamptz not null default now(),
  constraint tenant_audit_events_unique_event unique (tenant_id, event_id)
);

create index if not exists tenant_audit_events_tenant_time_idx
  on public.tenant_audit_events (tenant_id, occurred_at desc);

alter table public.tenant_audit_events enable row level security;

drop policy if exists tenant_audit_events_read_own on public.tenant_audit_events;
create policy tenant_audit_events_read_own on public.tenant_audit_events
  for select to authenticated
  using (tenant_id = any (public.current_company_ids()));

drop policy if exists tenant_audit_events_insert_own on public.tenant_audit_events;
create policy tenant_audit_events_insert_own on public.tenant_audit_events
  for insert to authenticated
  with check (tenant_id = any (public.current_company_ids()));

-- No update and no delete for app users: not by privilege, not by policy, not by trigger.
revoke all on table public.tenant_audit_events from anon, authenticated;
grant select, insert on table public.tenant_audit_events to authenticated;

create or replace function public.tenant_audit_events_no_change()
returns trigger
language plpgsql
as $fn$
begin
  if coalesce(auth.role(), '') in ('authenticated', 'anon') then
    raise exception 'The audit log is insert-only: rows cannot be changed or deleted.' using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end
$fn$;

drop trigger if exists trg_tenant_audit_events_no_update on public.tenant_audit_events;
create trigger trg_tenant_audit_events_no_update
  before update on public.tenant_audit_events
  for each row execute function public.tenant_audit_events_no_change();

drop trigger if exists trg_tenant_audit_events_no_delete on public.tenant_audit_events;
create trigger trg_tenant_audit_events_no_delete
  before delete on public.tenant_audit_events
  for each row execute function public.tenant_audit_events_no_change();

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Copy the audit rows that are still inside the saved company snapshots (nothing is removed from the snapshot)
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.round11c_parse_audit_label(label text)
returns timestamptz
language plpgsql
immutable
as $fn$
begin
  -- "14 Dec 2026 16:05 IST"  ->  that moment in India time. Anything else: null (the caller falls back).
  return (to_timestamp(regexp_replace(btrim(label), '\s+IST$', ''), 'DD Mon YYYY HH24:MI') at time zone 'Asia/Kolkata');
exception when others then
  return null;
end
$fn$;

do $$
declare n int := 0;
begin
  if to_regclass('public.tenant_workspace_state') is null then
    return;
  end if;
  insert into public.tenant_audit_events
    (tenant_id, event_id, occurred_at, ts_label, user_name, action, module, entity_id, details, old_value, new_value, source)
  select w.tenant_id::text,
         coalesce(nullif(e ->> 'id', ''), 'legacy-' || md5(e::text)),
         coalesce(public.round11c_parse_audit_label(e ->> 'timestamp'), w.updated_at, now()),
         e ->> 'timestamp',
         e ->> 'user',
         coalesce(e ->> 'action', ''),
         coalesce(e ->> 'module', ''),
         e ->> 'entityId',
         e ->> 'details',
         e ->> 'oldValue',
         e ->> 'newValue',
         'migrated'
  from public.tenant_workspace_state w
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(w.payload -> 'auditLogs') = 'array' then w.payload -> 'auditLogs' else '[]'::jsonb end
  ) as e
  on conflict (tenant_id, event_id) do nothing;
  get diagnostics n = row_count;
  raise notice 'Audit rows copied from saved snapshots into tenant_audit_events: %', n;
end $$;

drop function if exists public.round11c_parse_audit_label(text);

-- ---------------------------------------------------------------------------------------------------------------
-- READ-ONLY CHECKS (not run automatically; nothing here changes data)
--
-- 1) The version column and its trigger:
--      select tenant_id, version, updated_at from public.tenant_workspace_state order by updated_at desc;
-- 2) Audit rows per company, and how many were migrated:
--      select tenant_id, source, count(*) from public.tenant_audit_events group by 1, 2 order by 1, 2;
-- 3) The audit table refuses a change from the app (run as a signed-in user, expect an error):
--      delete from public.tenant_audit_events;
-- ---------------------------------------------------------------------------------------------------------------
