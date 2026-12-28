-- Ignore soft-deleted public.users rows when checking if an email is already registered,
-- so removed accounts (Fix 14 soft delete) can be registered again cleanly.
-- Safe to run multiple times.

create or replace function public.email_is_registered(p_email text)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select case
    when coalesce(btrim(p_email), '') = '' then false
    else exists (select 1 from auth.users a where lower(a.email) = lower(btrim(p_email)))
      or exists (select 1 from public.users u where lower(u.email) = lower(btrim(p_email)) and u.deleted_at is null)
  end
$$;

revoke all on function public.email_is_registered(text) from public;
grant execute on function public.email_is_registered(text) to anon, authenticated;
