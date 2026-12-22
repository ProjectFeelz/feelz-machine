-- Steve's example videos for the media team, the transcript, and the AI script variations.
alter table public.creator_ideas add column if not exists example_path text;
alter table public.creator_ideas add column if not exists transcript text check (char_length(transcript) <= 8000);
alter table public.creator_ideas add column if not exists variations jsonb not null default '[]'::jsonb;
alter table public.creator_ideas add column if not exists gen_status text check (gen_status in ('working', 'ready', 'failed'));
alter table public.creator_ideas add column if not exists gen_error text;
alter table public.creator_ideas drop constraint if exists creator_ideas_status_check;
alter table public.creator_ideas add constraint creator_ideas_status_check check (status in ('draft', 'active', 'archived'));
alter table public.creator_posts add column if not exists variation smallint;

-- Private bucket: admins upload, active affiliates can watch.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('creator-examples', 'creator-examples', false, 52428800, array['video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do nothing;
drop policy if exists "admins upload examples" on storage.objects;
create policy "admins upload examples" on storage.objects for insert to authenticated
  with check (bucket_id = 'creator-examples' and is_platform_admin());
drop policy if exists "admins remove examples" on storage.objects;
create policy "admins remove examples" on storage.objects for delete to authenticated
  using (bucket_id = 'creator-examples' and is_platform_admin());
drop policy if exists "affiliates watch examples" on storage.objects;
create policy "affiliates watch examples" on storage.objects for select to authenticated
  using (bucket_id = 'creator-examples' and (is_platform_admin() or is_active_affiliate()));
