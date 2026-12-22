-- FM Studio roadmap: ideas from producers (plugin, feature, fix) with +1 votes. Applied 2026-12-22.
create table if not exists public.fm_studio_suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  kind text not null check (kind in ('plugin', 'feature', 'fix')),
  title text not null check (char_length(title) between 3 and 120),
  alternative_to text check (char_length(alternative_to) <= 80),
  detail text check (char_length(detail) <= 600),
  status text not null default 'new' check (status in ('new', 'planned', 'not_now', 'shipped')),
  created_at timestamptz not null default now()
);
create table if not exists public.fm_studio_suggestion_votes (
  suggestion_id uuid not null references public.fm_studio_suggestions(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (suggestion_id, user_id)
);
alter table public.fm_studio_suggestions enable row level security;
alter table public.fm_studio_suggestion_votes enable row level security;
drop policy if exists "people suggest" on public.fm_studio_suggestions;
create policy "people suggest" on public.fm_studio_suggestions for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'new');
drop policy if exists "admins manage suggestions" on public.fm_studio_suggestions;
create policy "admins manage suggestions" on public.fm_studio_suggestions for all to authenticated
  using (fm_studio_is_admin()) with check (fm_studio_is_admin());
drop policy if exists "people vote" on public.fm_studio_suggestion_votes;
create policy "people vote" on public.fm_studio_suggestion_votes for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists "people unvote" on public.fm_studio_suggestion_votes;
create policy "people unvote" on public.fm_studio_suggestion_votes for delete to authenticated
  using (user_id = (select auth.uid()));
create or replace function public.fm_studio_suggest_limit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from fm_studio_suggestions where user_id = new.user_id and created_at > now() - interval '1 day') >= 5 then
    raise exception 'five a day' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists fm_studio_suggest_limit on public.fm_studio_suggestions;
create trigger fm_studio_suggest_limit before insert on public.fm_studio_suggestions
  for each row execute function public.fm_studio_suggest_limit();
create or replace function public.fm_studio_suggestions_list()
returns table (id uuid, kind text, title text, alternative_to text, detail text, status text, votes bigint, mine boolean, by_me boolean, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.id, s.kind, s.title, s.alternative_to, s.detail, s.status,
         (select count(*) from fm_studio_suggestion_votes v where v.suggestion_id = s.id) as votes,
         exists (select 1 from fm_studio_suggestion_votes v where v.suggestion_id = s.id and v.user_id = auth.uid()) as mine,
         s.user_id = auth.uid() as by_me, s.created_at
  from fm_studio_suggestions s
  where s.status <> 'not_now' or fm_studio_is_admin() or s.user_id = auth.uid()
  order by (s.status = 'shipped'), votes desc, s.created_at desc
  limit 200;
$$;
grant execute on function public.fm_studio_suggestions_list() to anon, authenticated;
