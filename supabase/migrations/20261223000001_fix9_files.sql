-- Fix 9 (B1): company files in Supabase Storage.
--
-- >>> RUN IN SUPABASE BEFORE MERGING. Safe to run twice. It deletes nothing and changes no existing row. <<<
--
-- What it does
--   1. Creates a PRIVATE bucket "workspace-files" (20 MB per file) if it is not there yet.
--   2. Lets a signed-in user read, add, replace and remove files ONLY inside their own company's folder.
--      Every file is saved as  <company workspace key>/<module>/<record id>/<timestamp>-<file name>
--      and the first folder must equal public.current_workspace_key() (the same function the other company tables use).
--      A user of another company cannot list, open or change these files.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'workspace-files',
  'workspace-files',
  false,
  20971520,
  array[
    'application/pdf', 'image/png', 'image/jpeg', 'image/webp',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel',
    'text/csv', 'text/plain', 'message/rfc822',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/octet-stream'
  ]
)
on conflict (id) do nothing;

drop policy if exists "workspace_files_select_own_company" on storage.objects;
create policy "workspace_files_select_own_company"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'workspace-files' and (storage.foldername(name))[1] = public.current_workspace_key());

drop policy if exists "workspace_files_insert_own_company" on storage.objects;
create policy "workspace_files_insert_own_company"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'workspace-files' and (storage.foldername(name))[1] = public.current_workspace_key());

drop policy if exists "workspace_files_update_own_company" on storage.objects;
create policy "workspace_files_update_own_company"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'workspace-files' and (storage.foldername(name))[1] = public.current_workspace_key())
  with check (bucket_id = 'workspace-files' and (storage.foldername(name))[1] = public.current_workspace_key());

drop policy if exists "workspace_files_delete_own_company" on storage.objects;
create policy "workspace_files_delete_own_company"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'workspace-files' and (storage.foldername(name))[1] = public.current_workspace_key());
