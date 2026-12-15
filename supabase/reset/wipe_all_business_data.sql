-- =====================================================================================================================
-- WIPE ALL BUSINESS DATA FOR ALL COMPANIES                              *** DO NOT RUN BY ACCIDENT ***
-- =====================================================================================================================
-- This file is NOT a migration. It has NOT been run by anyone. It is for the owner/developer to run by hand, once,
-- only when a clean start is wanted.
--
--   >>> RUN IT ONLY AFTER A FULL SUPABASE BACKUP (Dashboard > Database > Backups, or pg_dump). There is no undo. <<<
--
-- What it DELETES (every row, for every company, including the demo company INMUN1):
--   tenant_workspace_state  (the saved workspace of each company: jobs, containers, quotes, HBL, MBL, invoices, IGM,
--                            arrival notices, SI, DO, EGM, VGM, DG, CHA, trucking, rate cards, branches, bank accounts,
--                            charge master, messages, documents, ...)
--   parties                 (shippers, consignees, agents, carriers, transporters ...)
--   audit_log, audit_logs, tenant_audit_events   (audit trail)
--   plus these tables, ONLY if they exist in your database (they are skipped silently if they do not):
--   shipments, jobs, containers, managed_containers, quotes, sales_quotations, hbls, hbl, mbls, mbl, invoices,
--   invoice_lines, credit_notes, vendor_bills, igm_records, igm, arrival_notices, shipping_instructions,
--   delivery_orders, egm_filings, egm, vgm_declarations, vgm, dg_shipments, dg_bookings, cha_jobs, trucking_jobs,
--   transporter_rates, rate_cards, carrier_rates, branches, bank_accounts, approval_requests, documents,
--   communications, sailings
--
-- What it KEEPS (never touched):
--   auth.users (every login), public.users (each login's profile row), public.tenants (each user's own company row),
--   public.ports (shared list of ports), and everything else not listed above.
--
-- Safety built in:
--   * One single transaction: either everything is deleted or nothing is.
--   * It refuses to run until you change 'NO' to 'YES' on the "I HAVE A FULL BACKUP" line below.
--   * If a table with a tenant_id column exists that is not in the lists in this file, it STOPS and rolls back, so
--     nothing is left half-deleted and nothing unknown is silently skipped.
--   * Tables are deleted in whatever order the database accepts (children first); if some cannot be deleted it rolls back.
--
-- HOW TO USE
--   1. Take a full backup.
--   2. Run SECTION 1 alone (read-only). Save the numbers.
--   3. Change 'NO' to 'YES' in SECTION 2, then run SECTION 2 alone.
--   4. Run SECTION 3 alone (read-only, same query as section 1). Business tables should show 0; auth users and tenants
--      should show the same number as before.
-- =====================================================================================================================


-- =====================================================================================================================
-- SECTION 1 / SECTION 3 — READ-ONLY: count rows per table (run before AND after)
-- =====================================================================================================================
select t.table_schema, t.table_name,
       (xpath('/row/c/text()',
              query_to_xml(format('select count(*) as c from %I.%I', t.table_schema, t.table_name), false, true, '')))[1]::text::bigint as row_count
from information_schema.tables t
where t.table_type = 'BASE TABLE'
  and (t.table_schema = 'public' or (t.table_schema = 'auth' and t.table_name = 'users'))
order by t.table_schema, t.table_name;


-- =====================================================================================================================
-- SECTION 2 — THE WIPE (single transaction)
-- =====================================================================================================================
begin;

-- >>> Change 'NO' to 'YES' ONLY after you have a full backup. <<<
set local wipe.i_have_a_full_backup = 'NO';

do $$
declare
  -- tables that are wiped (only those that exist)
  wipe_list text[] := array[
    'tenant_workspace_state','parties','audit_log','audit_logs','tenant_audit_events',
    'shipments','jobs','containers','managed_containers','quotes','sales_quotations','hbls','hbl','mbls','mbl',
    'invoices','invoice_lines','credit_notes','vendor_bills','igm_records','igm','arrival_notices',
    'shipping_instructions','delivery_orders','egm_filings','egm','vgm_declarations','vgm','dg_shipments',
    'dg_bookings','cha_jobs','trucking_jobs','transporter_rates','rate_cards','carrier_rates','branches',
    'bank_accounts','approval_requests','documents','communications','sailings'
  ];
  -- tables that are always kept
  keep_list text[] := array['tenants','users','ports'];
  pending text[] := '{}';
  nxt text[];
  t text;
  pass int := 0;
  extra text;
begin
  if coalesce(current_setting('wipe.i_have_a_full_backup', true), 'NO') <> 'YES' then
    raise exception 'STOPPED: nothing was deleted. Take a full backup, then change ''NO'' to ''YES'' on the "i_have_a_full_backup" line.';
  end if;

  -- Any other table that holds company data must be reviewed first, never skipped silently.
  select string_agg(c.table_name, ', ') into extra
  from information_schema.columns c
  join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
  where c.table_schema = 'public' and c.column_name = 'tenant_id'
    and c.table_name <> all (wipe_list) and c.table_name <> all (keep_list);
  if extra is not null then
    raise exception 'STOPPED: nothing was deleted. These tables have company data but are not in this file: %. Add them to wipe_list (or keep_list) and run again.', extra;
  end if;

  -- Existing tables from the wipe list
  foreach t in array wipe_list loop
    if to_regclass(format('public.%I', t)) is not null then
      pending := pending || t;
    end if;
  end loop;

  -- Delete, retrying tables that are still referenced by others (children are deleted first by trial and error)
  while coalesce(array_length(pending, 1), 0) > 0 and pass < 20 loop
    pass := pass + 1;
    nxt := '{}';
    foreach t in array pending loop
      begin
        execute format('delete from public.%I', t);
        raise notice 'Wiped public.%', t;
      exception when foreign_key_violation then
        nxt := nxt || t;
      end;
    end loop;
    pending := nxt;
  end loop;

  if coalesce(array_length(pending, 1), 0) > 0 then
    raise exception 'STOPPED and rolled back: could not delete from % because other tables still point at them.', pending;
  end if;
end $$;

commit;
-- (If anything above raised an error, the whole transaction is rolled back and NOTHING is deleted.)
-- After it finishes, run SECTION 3 (the same count query as SECTION 1).
