-- The Feelz media team: affiliates (and any artist) who make short videos tell us about
-- their channels; Steve picks creators to post variations of videos that worked.
create table if not exists public.creator_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique default auth.uid(),
  affiliate_id uuid,
  display_name text,
  posts_short_form text check (posts_short_form in ('yes', 'sometimes', 'not_yet')),
  on_camera text check (on_camera in ('face', 'voice', 'faceless')),
  platforms jsonb not null default '[]'::jsonb,
  styles text[] not null default '{}',
  posts_per_week smallint check (posts_per_week between 0 and 50),
  notes text check (char_length(notes) <= 1000),
  proof_paths text[] not null default '{}',
  status text not null default 'new' check (status in ('new', 'in_team', 'not_now')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.creator_applications enable row level security;
drop policy if exists "creators manage their own application" on public.creator_applications;
create policy "creators manage their own application" on public.creator_applications
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "admins read applications" on public.creator_applications;
create policy "admins read applications" on public.creator_applications
  for select to authenticated using (is_platform_admin());
drop policy if exists "admins set status" on public.creator_applications;
create policy "admins set status" on public.creator_applications
  for update to authenticated using (is_platform_admin()) with check (is_platform_admin());

-- Applicants cannot set their own status.
create or replace function public.creator_app_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if not coalesce(is_platform_admin(), false) then
    new.status := case when tg_op = 'UPDATE' then old.status else 'new' end;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists creator_app_guard on public.creator_applications;
create trigger creator_app_guard before insert or update on public.creator_applications
  for each row execute function public.creator_app_guard();

-- Who has been emailed the invite, so nobody gets it twice.
create table if not exists public.creator_invites (
  user_id uuid primary key,
  email text,
  sent_at timestamptz not null default now()
);
alter table public.creator_invites enable row level security;
drop policy if exists "admins read invites" on public.creator_invites;
create policy "admins read invites" on public.creator_invites for select to authenticated using (is_platform_admin());

-- Screenshots of channel stats: private, each person their own folder, admins can look.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('creator-proof', 'creator-proof', false, 10485760, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;
drop policy if exists "creator proof own upload" on storage.objects;
create policy "creator proof own upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'creator-proof' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "creator proof own read" on storage.objects;
create policy "creator proof own read" on storage.objects for select to authenticated
  using (bucket_id = 'creator-proof' and ((storage.foldername(name))[1] = (select auth.uid())::text or is_platform_admin()));
drop policy if exists "creator proof own delete" on storage.objects;
create policy "creator proof own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'creator-proof' and (storage.foldername(name))[1] = (select auth.uid())::text);
