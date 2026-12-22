-- Video ideas Steve posts for the media team, and the videos affiliates make from them. Applied 2026-12-22.
create table if not exists public.creator_ideas (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 120),
  hook text check (char_length(hook) <= 300),
  script text check (char_length(script) <= 4000),
  reference_url text check (char_length(reference_url) <= 500),
  tips text check (char_length(tips) <= 1000),
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now()
);
create table if not exists public.creator_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  idea_id uuid references public.creator_ideas(id) on delete set null,
  url text not null check (url ~* '^https://' and char_length(url) <= 500),
  platform text not null check (platform in ('tiktok', 'youtube', 'instagram', 'facebook', 'other')),
  views integer check (views >= 0),
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'featured')),
  created_at timestamptz not null default now(),
  unique (user_id, url)
);
alter table public.creator_ideas enable row level security;
alter table public.creator_posts enable row level security;
create or replace function public.is_active_affiliate()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from affiliates a where a.user_id = auth.uid() and a.status = 'active');
$$;
grant execute on function public.is_active_affiliate() to authenticated;
drop policy if exists "affiliates read active ideas" on public.creator_ideas;
create policy "affiliates read active ideas" on public.creator_ideas for select to authenticated
  using ((status = 'active' and is_active_affiliate()) or is_platform_admin());
drop policy if exists "admins manage ideas" on public.creator_ideas;
create policy "admins manage ideas" on public.creator_ideas for all to authenticated
  using (is_platform_admin()) with check (is_platform_admin());
drop policy if exists "creators add their videos" on public.creator_posts;
create policy "creators add their videos" on public.creator_posts for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'submitted' and is_active_affiliate());
drop policy if exists "creators see their videos" on public.creator_posts;
create policy "creators see their videos" on public.creator_posts for select to authenticated
  using (user_id = (select auth.uid()) or is_platform_admin());
drop policy if exists "creators update their views" on public.creator_posts;
create policy "creators update their views" on public.creator_posts for update to authenticated
  using (user_id = (select auth.uid()) or is_platform_admin()) with check (user_id = (select auth.uid()) or is_platform_admin());
drop policy if exists "creators remove their videos" on public.creator_posts;
create policy "creators remove their videos" on public.creator_posts for delete to authenticated
  using (user_id = (select auth.uid()) or is_platform_admin());
create or replace function public.creator_post_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if not coalesce(is_platform_admin(), false) then
    if tg_op = 'UPDATE' then new.status := old.status; new.user_id := old.user_id; new.url := old.url; end if;
  end if;
  return new;
end $$;
drop trigger if exists creator_post_guard on public.creator_posts;
create trigger creator_post_guard before update on public.creator_posts for each row execute function public.creator_post_guard();
