-- =====================================================================
-- Round 7 · Group D (I5): one invoice-number series per financial year per tenant
--
-- WHAT IT DOES
--   When a workspace is saved (table tenant_workspace_state), every NEW invoice number must
--     1. look like  PREFIX/26-27/0001   (credit notes: PREFIX/26-27/CN/0001), and
--     2. be a credit-note number if and only if the document is a Credit Note, and
--     3. not be used twice.
--
-- SAFE FOR EXISTING DATA
--   * Nothing is updated or deleted by this file.
--   * Only invoice numbers that are NEW in the save (not already stored) are checked.
--     Old invoices (for example the INMUN1 demo invoices) that break the rules never block a save.
--   * Independent of the Group B migration; safe to run before or after it.
-- =====================================================================

create or replace function public.tg_workspace_check_invoice_numbers()
returns trigger
language plpgsql
as $$
declare
  problem text;
begin
  with new_inv as (
    select x ->> 'invoiceNumber' as num,
           coalesce(x ->> 'invoiceType', '') as inv_type
      from jsonb_array_elements(coalesce(new.payload -> 'invoices', '[]'::jsonb)) x
     where coalesce(x ->> 'invoiceNumber', '') <> ''
  ),
  old_nums as (
    select upper(btrim(x ->> 'invoiceNumber')) as num
      from jsonb_array_elements(
             case when tg_op = 'UPDATE' then coalesce(old.payload -> 'invoices', '[]'::jsonb) else '[]'::jsonb end
           ) x
  ),
  fresh as (
    select n.num, n.inv_type
      from new_inv n
     where upper(btrim(n.num)) not in (select num from old_nums where num is not null)
  ),
  checked as (
    select f.num,
           case
             when f.num !~ '^[A-Za-z0-9]+/[0-9]{2}-[0-9]{2}/(CN/)?[0-9]{4,}$'
               then format('Invoice number %s is not in the series format PREFIX/26-27/0001.', f.num)
             when (f.inv_type = 'Credit Note') <> (f.num ~ '/CN/[0-9]{4,}$')
               then format('Invoice number %s is in the wrong series (credit notes use /CN/, invoices do not).', f.num)
             when (select count(*) from new_inv d where upper(btrim(d.num)) = upper(btrim(f.num))) > 1
               then format('Invoice number %s is used more than once.', f.num)
           end as msg
      from fresh f
  )
  select msg into problem from checked where msg is not null limit 1;

  if problem is not null then
    raise exception '%', problem using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

do $$
begin
  if to_regclass('public.tenant_workspace_state') is not null then
    drop trigger if exists trg_workspace_check_invoice_numbers on public.tenant_workspace_state;
    create trigger trg_workspace_check_invoice_numbers
      before insert or update of payload on public.tenant_workspace_state
      for each row execute function public.tg_workspace_check_invoice_numbers();
  end if;
end;
$$;
