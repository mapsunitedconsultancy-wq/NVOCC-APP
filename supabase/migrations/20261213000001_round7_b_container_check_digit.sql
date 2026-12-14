-- =====================================================================
-- Round 7 · Group B (S1): server-side container check-digit rule (ISO 6346)
--
-- WHAT IT DOES
--   A wrong container check digit can no longer be SAVED to the workspace
--   (table tenant_workspace_state), even if someone bypasses the app screens.
--
-- SAFE FOR EXISTING DATA
--   * Nothing is updated or deleted by this file.
--   * The rule only looks at container numbers that are NEW or CHANGED in the
--     save compared with what is already stored. Old records (for example the
--     INMUN1 demo data) that break the rule are left alone and never block a save.
-- =====================================================================

create or replace function public.iso6346_is_valid(code text)
returns boolean
language plpgsql
immutable
as $$
declare
  c text := upper(btrim(coalesce(code, '')));
  letters text := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  letter_vals int[] := array[10,12,13,14,15,16,17,18,19,20,21,23,24,25,26,27,28,29,30,31,32,34,35,36,37,38];
  total int := 0;
  i int;
  ch text;
  v int;
begin
  if c !~ '^[A-Z]{4}[0-9]{7}$' then
    return false;
  end if;
  for i in 1..10 loop
    ch := substr(c, i, 1);
    if i <= 4 then
      v := letter_vals[position(ch in letters)];
    else
      v := ch::int;
    end if;
    total := total + v * (1 << (i - 1));
  end loop;
  return ((total % 11) % 10) = substr(c, 11, 1)::int;
end;
$$;

-- Every container number found in a workspace payload (jobs, HBLs, MBLs, VGM, DG, container control)
create or replace function public.workspace_container_numbers(p jsonb)
returns table (n text)
language sql
immutable
as $$
  select upper(btrim(x #>> '{}')) from jsonb_path_query(coalesce(p, '{}'::jsonb), '$.shipments[*].containers[*].containerNumber') x
  union
  select upper(btrim(x #>> '{}')) from jsonb_path_query(coalesce(p, '{}'::jsonb), '$.hbls[*].containers[*].containerNumber') x
  union
  select upper(btrim(x #>> '{}')) from jsonb_path_query(coalesce(p, '{}'::jsonb), '$.mbls[*].containerNumbers[*]') x
  union
  select upper(btrim(x #>> '{}')) from jsonb_path_query(coalesce(p, '{}'::jsonb), '$.vgmDeclarations[*].containerNumber') x
  union
  select upper(btrim(x #>> '{}')) from jsonb_path_query(coalesce(p, '{}'::jsonb), '$.managedContainers[*].containerNumber') x
  union
  select upper(btrim(x #>> '{}')) from jsonb_path_query(coalesce(p, '{}'::jsonb), '$.dgShipments[*].containerNumber') x
$$;

create or replace function public.tg_workspace_check_container_digits()
returns trigger
language plpgsql
as $$
declare
  bad text;
begin
  select cn.n
    into bad
    from public.workspace_container_numbers(new.payload) cn
   where cn.n <> ''
     and not public.iso6346_is_valid(cn.n)
     and (
       tg_op = 'INSERT'
       or cn.n not in (select o.n from public.workspace_container_numbers(old.payload) o)
     )
   limit 1;

  if bad is not null then
    raise exception 'Container number % has a wrong ISO 6346 check digit and cannot be saved.', bad
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

do $$
begin
  if to_regclass('public.tenant_workspace_state') is not null then
    drop trigger if exists trg_workspace_check_container_digits on public.tenant_workspace_state;
    create trigger trg_workspace_check_container_digits
      before insert or update of payload on public.tenant_workspace_state
      for each row execute function public.tg_workspace_check_container_digits();
  end if;
end;
$$;
