-- 267: FM Studio ownership, credits and team projects.
--
-- OWNERSHIP IS KEPT BY THE DATABASE, NOT BY THE APP.
-- 1. A project opened from a share link becomes a new project for the person
--    who opened it, made only by fm_studio_fork_shared(). That function writes
--    where it came from (origin_* and lineage). A trigger refuses those
--    columns from anywhere else and freezes them after insert, so nobody can
--    remove or fake who a beat started with.
-- 2. Team projects: the owner shares a team code. Collaborators can open the
--    project but can never write to it. Their changes save as their own
--    version (fm_studio_versions). Only the owner decides, through
--    fm_studio_decide_version(), and every accepted change is written to
--    fm_studio_credits, which nobody can edit or delete.
-- 3. Audio: everyone on a project's team (and the owner) can hear the audio
--    stored for that project, and a shared project's audio can be heard by the
--    people who open its link.

-- ---------- 1. Where a project came from ----------
alter table public.fm_studio_projects
  add column if not exists origin_project_id uuid,
  add column if not exists origin_user_id uuid,
  add column if not exists origin_owner_name text,
  add column if not exists origin_title text,
  add column if not exists lineage jsonb not null default '[]'::jsonb,
  add column if not exists team_code text unique;

create or replace function public.fm_studio_guard_origin()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('fm.forking', true), '') <> '1' then
      new.origin_project_id := null; new.origin_user_id := null;
      new.origin_owner_name := null; new.origin_title := null;
      new.lineage := '[]'::jsonb;
    end if;
  elsif coalesce(current_setting('fm.forking', true), '') <> '1' then
    new.origin_project_id := old.origin_project_id; new.origin_user_id := old.origin_user_id;
    new.origin_owner_name := old.origin_owner_name; new.origin_title := old.origin_title;
    new.lineage := old.lineage;
  end if;
  return new;
end $$;

drop trigger if exists fm_studio_projects_origin on public.fm_studio_projects;
create trigger fm_studio_projects_origin before insert or update on public.fm_studio_projects
  for each row execute function public.fm_studio_guard_origin();

create or replace function public.fm_studio_artist_name(p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select artist_name from artists where user_id = p_user order by created_at limit 1), 'Producer');
$$;

create or replace function public.fm_studio_fork_shared(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare src fm_studio_projects; nid uuid; oname text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into src from fm_studio_projects where share_code = p_code and is_public and fm_studio_is_open();
  if not found then raise exception 'That shared project is not available'; end if;
  oname := fm_studio_artist_name(src.user_id);
  perform set_config('fm.forking', '1', true);
  insert into fm_studio_projects (user_id, title, data, bpm, origin_project_id, origin_user_id, origin_owner_name, origin_title, lineage)
  values (auth.uid(), left(src.title, 66) || ' (my version)', src.data, src.bpm, src.id, src.user_id, oname, src.title,
          coalesce(src.lineage, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
            'user_id', src.user_id, 'name', oname, 'project_id', src.id, 'title', src.title, 'at', now())))
  returning id into nid;
  perform set_config('fm.forking', '', true);
  return nid;
end $$;

-- ---------- 2. Team projects ----------
create table if not exists public.fm_studio_team (
  project_id uuid not null references public.fm_studio_projects(id) on delete cascade,
  user_id uuid not null,
  name text,
  color text,
  status text not null default 'active' check (status in ('active', 'removed')),
  joined_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
alter table public.fm_studio_team enable row level security;

create or replace function public.fm_studio_is_team(p_project uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from fm_studio_team where project_id = p_project and user_id = auth.uid() and status = 'active');
$$;
create or replace function public.fm_studio_is_owner(p_project uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from fm_studio_projects where id = p_project and user_id = auth.uid());
$$;

drop policy if exists "team members read the project" on public.fm_studio_projects;
create policy "team members read the project" on public.fm_studio_projects
  for select to authenticated using (fm_studio_is_team(id));

drop policy if exists "owner and team see the team" on public.fm_studio_team;
create policy "owner and team see the team" on public.fm_studio_team
  for select to authenticated using (fm_studio_is_owner(project_id) or fm_studio_is_team(project_id));
drop policy if exists "owner removes people" on public.fm_studio_team;
create policy "owner removes people" on public.fm_studio_team
  for update to authenticated using (fm_studio_is_owner(project_id)) with check (fm_studio_is_owner(project_id));

create or replace function public.fm_studio_join_team(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare p fm_studio_projects; n int; cols text[] := array['#00E5FF','#A855F7','#FF9F0A','#3B82F6','#14B8A6','#EF4444','#FACC15','#22C55E'];
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into p from fm_studio_projects where team_code = p_code and fm_studio_is_open();
  if not found then raise exception 'That invite is not working any more'; end if;
  if p.user_id = auth.uid() then return p.id; end if;
  if exists (select 1 from fm_studio_team where project_id = p.id and user_id = auth.uid() and status = 'removed') then
    raise exception 'The owner took you off this project';
  end if;
  select count(*) into n from fm_studio_team where project_id = p.id and status = 'active';
  if n >= 8 and not fm_studio_is_team(p.id) then raise exception 'This project already has 8 collaborators'; end if;
  insert into fm_studio_team (project_id, user_id, name, color)
  values (p.id, auth.uid(), fm_studio_artist_name(auth.uid()), cols[(n % 8) + 1])
  on conflict (project_id, user_id) do nothing;
  return p.id;
end $$;

-- Projects I work on but do not own.
create or replace function public.fm_studio_my_team_projects()
returns table (id uuid, title text, bpm int, updated_at timestamptz, owner_name text, my_color text)
language sql stable security definer set search_path = public as $$
  select p.id, p.title, p.bpm, p.updated_at, fm_studio_artist_name(p.user_id), t.color
  from fm_studio_team t join fm_studio_projects p on p.id = t.project_id
  where t.user_id = auth.uid() and t.status = 'active'
  order by p.updated_at desc limit 60;
$$;

-- ---------- Versions: a collaborator's changes wait here for the owner ----------
create table if not exists public.fm_studio_versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.fm_studio_projects(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  author_name text,
  color text,
  base jsonb,
  data jsonb not null,
  summary jsonb not null default '[]'::jsonb,
  note text check (char_length(note) <= 500),
  status text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'partial', 'declined')),
  reply text check (char_length(reply) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists fm_studio_versions_project_idx on public.fm_studio_versions (project_id, status);
create index if not exists fm_studio_versions_user_idx on public.fm_studio_versions (user_id);
alter table public.fm_studio_versions enable row level security;

drop policy if exists "authors and owners read versions" on public.fm_studio_versions;
create policy "authors and owners read versions" on public.fm_studio_versions
  for select to authenticated using (user_id = (select auth.uid()) or fm_studio_is_owner(project_id));
drop policy if exists "team members start a version" on public.fm_studio_versions;
create policy "team members start a version" on public.fm_studio_versions
  for insert to authenticated with check (user_id = (select auth.uid()) and fm_studio_is_team(project_id) and status in ('draft', 'sent'));
drop policy if exists "authors edit an open version" on public.fm_studio_versions;
create policy "authors edit an open version" on public.fm_studio_versions
  for update to authenticated
  using (user_id = (select auth.uid()) and status in ('draft', 'sent'))
  with check (user_id = (select auth.uid()) and fm_studio_is_team(project_id) and status in ('draft', 'sent'));

-- Credits: written only when the owner accepts. Nobody can change or delete them.
create table if not exists public.fm_studio_credits (
  id bigserial primary key,
  project_id uuid not null references public.fm_studio_projects(id) on delete cascade,
  user_id uuid not null,
  name text,
  color text,
  what text not null,
  version_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists fm_studio_credits_project_idx on public.fm_studio_credits (project_id);
alter table public.fm_studio_credits enable row level security;
drop policy if exists "owner and team read credits" on public.fm_studio_credits;
create policy "owner and team read credits" on public.fm_studio_credits
  for select to authenticated using (fm_studio_is_owner(project_id) or fm_studio_is_team(project_id) or user_id = (select auth.uid()));

create or replace function public.fm_studio_decide_version(p_id uuid, p_status text, p_accepted jsonb, p_reply text)
returns void language plpgsql security definer set search_path = public as $$
declare v fm_studio_versions; it text;
begin
  select * into v from fm_studio_versions where id = p_id;
  if not found then raise exception 'That version is gone'; end if;
  if not fm_studio_is_owner(v.project_id) then raise exception 'Only the owner decides'; end if;
  if v.status <> 'sent' then raise exception 'That version was already decided'; end if;
  if p_status not in ('accepted', 'partial', 'declined') then raise exception 'Unknown decision'; end if;
  update fm_studio_versions set status = p_status, reply = left(p_reply, 500), decided_at = now() where id = p_id;
  if p_status <> 'declined' then
    for it in select jsonb_array_elements_text(coalesce(p_accepted, '[]'::jsonb)) loop
      insert into fm_studio_credits (project_id, user_id, name, color, what, version_id)
      values (v.project_id, v.user_id, v.author_name, v.color, left(it, 200), v.id);
    end loop;
  end if;
end $$;

-- ---------- Comments on a team project ----------
create table if not exists public.fm_studio_comments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.fm_studio_projects(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  name text,
  color text,
  track_id text,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists fm_studio_comments_project_idx on public.fm_studio_comments (project_id, created_at);
alter table public.fm_studio_comments enable row level security;
drop policy if exists "owner and team read comments" on public.fm_studio_comments;
create policy "owner and team read comments" on public.fm_studio_comments
  for select to authenticated using (fm_studio_is_owner(project_id) or fm_studio_is_team(project_id));
drop policy if exists "owner and team comment" on public.fm_studio_comments;
create policy "owner and team comment" on public.fm_studio_comments
  for insert to authenticated with check (user_id = (select auth.uid()) and (fm_studio_is_owner(project_id) or fm_studio_is_team(project_id)));
drop policy if exists "authors and owner delete comments" on public.fm_studio_comments;
create policy "authors and owner delete comments" on public.fm_studio_comments
  for delete to authenticated using (user_id = (select auth.uid()) or fm_studio_is_owner(project_id));

-- ---------- 3. Audio for the team and for share links ----------
create or replace function public.fm_studio_can_hear(p_folder text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from fm_studio_projects p
    where p.id::text = p_folder
      and (p.user_id = auth.uid() or fm_studio_is_team(p.id)
           or (p.is_public and p.share_code is not null and fm_studio_is_open())));
$$;
drop policy if exists "fm studio team and share links read project audio" on storage.objects;
create policy "fm studio team and share links read project audio" on storage.objects
  for select using (bucket_id = 'fm-studio' and fm_studio_can_hear((storage.foldername(name))[2]));

grant execute on function public.fm_studio_fork_shared(text), public.fm_studio_join_team(text),
  public.fm_studio_my_team_projects(), public.fm_studio_decide_version(uuid, text, jsonb, text) to authenticated;
revoke execute on function public.fm_studio_fork_shared(text), public.fm_studio_join_team(text),
  public.fm_studio_my_team_projects(), public.fm_studio_decide_version(uuid, text, jsonb, text) from anon;

-- A project saved from a project file or a "Save a copy" carries the beat it
-- came from inside its data. This writes that credit onto the new project.
-- Giving someone else credit is always allowed; it can never be taken away
-- (the trigger above freezes it), and it only works once, on a project with
-- no credit yet.
create or replace function public.fm_studio_credit_origin(p_project uuid, p_source uuid)
returns void language plpgsql security definer set search_path = public as $$
declare me fm_studio_projects; src fm_studio_projects; oname text;
begin
  select * into me from fm_studio_projects where id = p_project and user_id = auth.uid();
  if not found or me.origin_project_id is not null then return; end if;
  select * into src from fm_studio_projects where id = p_source;
  if not found or src.id = me.id then return; end if;
  if src.user_id = auth.uid() then
    -- Copying your own beat: keep whatever credit that beat already carries.
    if src.origin_project_id is null then return; end if;
    perform set_config('fm.forking', '1', true);
    update fm_studio_projects set origin_project_id = src.origin_project_id, origin_user_id = src.origin_user_id,
      origin_owner_name = src.origin_owner_name, origin_title = src.origin_title, lineage = src.lineage where id = me.id;
    perform set_config('fm.forking', '', true);
    return;
  end if;
  oname := fm_studio_artist_name(src.user_id);
  perform set_config('fm.forking', '1', true);
  update fm_studio_projects set origin_project_id = src.id, origin_user_id = src.user_id, origin_owner_name = oname,
    origin_title = src.title, lineage = coalesce(src.lineage, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'user_id', src.user_id, 'name', oname, 'project_id', src.id, 'title', src.title, 'at', now()))
  where id = me.id;
  perform set_config('fm.forking', '', true);
end $$;
grant execute on function public.fm_studio_credit_origin(uuid, uuid) to authenticated;
revoke execute on function public.fm_studio_credit_origin(uuid, uuid) from anon;
