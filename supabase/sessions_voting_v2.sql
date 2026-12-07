-- Sessions voting, version 2.
--  1. People's Choice: everyone gets 1 vote, judges and admins get 3 (each on a different entry).
--     A vote can be taken back while voting is open, so a wrong tap is never permanent.
--     Votes go through sessions_cast_vote / sessions_take_back_vote only; the direct insert is closed.
--  2. Live judging on the day: judges (and admins) vote from their own phones in a live round that
--     admin opens and closes. Every screen polls sessions_live_state and shows the tally as it moves.
--  3. Takes back the admin account's accidental vote for Pearl Sibanyoni (@Mdoshkayro).

-- 1. People's Choice ------------------------------------------------------------------------------
-- whatever the old one-vote-per-person rule is called, it goes (constraint or unique index on competition + user)
do $$ declare r record; begin
  for r in select conname from pg_constraint where conrelid = 'public.school_sessions_votes'::regclass and contype = 'u'
      and (select array_agg(attname::text order by attname) from pg_attribute where attrelid = conrelid and attnum = any(conkey)) = array['competition_id','user_id'] loop
    execute format('alter table public.school_sessions_votes drop constraint %I', r.conname); end loop;
  for r in select i.relname from pg_index x join pg_class i on i.oid = x.indexrelid where x.indrelid = 'public.school_sessions_votes'::regclass and x.indisunique and not x.indisprimary
      and (select array_agg(attname::text order by attname) from pg_attribute where attrelid = x.indrelid and attnum = any(x.indkey)) = array['competition_id','user_id']
      and not exists (select 1 from pg_constraint c where c.conindid = x.indexrelid) loop
    execute format('drop index public.%I', r.relname); end loop;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'school_sessions_votes_one_per_entry') then
    alter table public.school_sessions_votes add constraint school_sessions_votes_one_per_entry unique (competition_id, user_id, entry_id);
  end if;
end $$;
-- the direct insert would now allow a vote on every entry, so only the functions below may add or remove votes
drop policy if exists "school_sessions_votes_insert" on public.school_sessions_votes;
revoke insert, update, delete on public.school_sessions_votes from anon, authenticated;

create or replace function public.sessions_is_judge(p_competition_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and (
    exists (select 1 from public.admins a where a.user_id = auth.uid())
    or exists (select 1 from public.school_sessions_judges j where j.user_id = auth.uid() and (j.competition_id = p_competition_id or j.competition_id is null)))
$$;

create or replace function public.sessions_vote_allowance(p_competition_id uuid) returns int
language sql stable security definer set search_path = public, pg_temp as $$
  select case when public.sessions_is_judge(p_competition_id) then 3 else 1 end
$$;

create or replace function public.sessions_my_votes(p_competition_id uuid) returns json
language sql stable security definer set search_path = public, pg_temp as $$
  select json_build_object(
    'allowance', public.sessions_vote_allowance(p_competition_id),
    'judge', public.sessions_is_judge(p_competition_id),
    'entries', coalesce((select json_agg(v.entry_id) from public.school_sessions_votes v where v.competition_id = p_competition_id and v.user_id = auth.uid()), '[]'::json))
$$;

create or replace function public.sessions_cast_vote(p_entry_id uuid) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare e record; c record; used int; allow int;
begin
  if auth.uid() is null then raise exception 'Sign in to vote.'; end if;
  select id, competition_id into e from public.school_sessions_entries where id = p_entry_id;
  if not found then raise exception 'That entry is not in the running.'; end if;
  select voting_open_at, voting_close_at into c from public.competitions where id = e.competition_id;
  if c.voting_open_at is not null and now() < c.voting_open_at then raise exception 'Voting has not opened yet.'; end if;
  if c.voting_close_at is not null and now() > c.voting_close_at then raise exception 'Voting has closed.'; end if;
  allow := public.sessions_vote_allowance(e.competition_id);
  select count(*) into used from public.school_sessions_votes where competition_id = e.competition_id and user_id = auth.uid();
  if exists (select 1 from public.school_sessions_votes where competition_id = e.competition_id and user_id = auth.uid() and entry_id = p_entry_id) then
    raise exception 'You already voted for this entry.'; end if;
  if used >= allow then
    raise exception '%', case when allow = 1 then 'You have used your vote. Take it back first to vote for someone else.' else 'You have used all ' || allow || ' votes. Take one back first.' end;
  end if;
  insert into public.school_sessions_votes (competition_id, entry_id, user_id) values (e.competition_id, p_entry_id, auth.uid());
  return public.sessions_my_votes(e.competition_id);
end $$;

create or replace function public.sessions_take_back_vote(p_entry_id uuid) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare comp uuid; c record;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select competition_id into comp from public.school_sessions_entries where id = p_entry_id;
  if comp is null then raise exception 'That entry is not in the running.'; end if;
  select voting_close_at into c from public.competitions where id = comp;
  if c.voting_close_at is not null and now() > c.voting_close_at then raise exception 'Voting has closed, votes are final.'; end if;
  delete from public.school_sessions_votes where competition_id = comp and user_id = auth.uid() and entry_id = p_entry_id;
  return public.sessions_my_votes(comp);
end $$;

grant execute on function public.sessions_is_judge(uuid), public.sessions_vote_allowance(uuid), public.sessions_my_votes(uuid),
  public.sessions_cast_vote(uuid), public.sessions_take_back_vote(uuid) to authenticated;

-- 2. Live judging -----------------------------------------------------------------------------------
alter table public.school_sessions_config add column if not exists live_vote_open boolean not null default false;
alter table public.school_sessions_config add column if not exists live_votes_per_judge integer not null default 3 check (live_votes_per_judge between 1 and 10);

create table if not exists public.school_sessions_live_votes (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  entry_id uuid not null references public.school_sessions_entries(id) on delete cascade,
  judge_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (competition_id, judge_id, entry_id));
alter table public.school_sessions_live_votes enable row level security;
revoke all on public.school_sessions_live_votes from anon, authenticated;

-- what every screen shows: is the round open, the tally, how many judges have voted, and (for a judge) their own picks
create or replace function public.sessions_live_state(p_competition_id uuid) returns json
language sql stable security definer set search_path = public, pg_temp as $$
  select json_build_object(
    'open', coalesce((select live_vote_open from public.school_sessions_config where competition_id = p_competition_id limit 1), false),
    'per_judge', coalesce((select live_votes_per_judge from public.school_sessions_config where competition_id = p_competition_id limit 1), 3),
    'judge', public.sessions_is_judge(p_competition_id),
    'admin', exists (select 1 from public.admins a where a.user_id = auth.uid()),
    'judges_voted', (select count(distinct judge_id) from public.school_sessions_live_votes where competition_id = p_competition_id),
    'tally', coalesce((select json_agg(json_build_object('entry_id', entry_id, 'votes', n)) from (select entry_id, count(*) n from public.school_sessions_live_votes where competition_id = p_competition_id group by entry_id) t), '[]'::json),
    'mine', coalesce((select json_agg(entry_id) from public.school_sessions_live_votes where competition_id = p_competition_id and judge_id = auth.uid()), '[]'::json))
$$;

create or replace function public.sessions_live_vote(p_entry_id uuid, p_on boolean) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare comp uuid; cfg record; used int;
begin
  select competition_id into comp from public.school_sessions_entries where id = p_entry_id;
  if comp is null then raise exception 'That entry is not in the running.'; end if;
  if not public.sessions_is_judge(comp) then raise exception 'Only judges vote in the live round.'; end if;
  select live_vote_open, live_votes_per_judge into cfg from public.school_sessions_config where competition_id = comp limit 1;
  if not coalesce(cfg.live_vote_open, false) then raise exception 'The live round is closed.'; end if;
  if p_on then
    select count(*) into used from public.school_sessions_live_votes where competition_id = comp and judge_id = auth.uid();
    if used >= cfg.live_votes_per_judge and not exists (select 1 from public.school_sessions_live_votes where competition_id = comp and judge_id = auth.uid() and entry_id = p_entry_id) then
      raise exception 'You have used all % votes. Take one back first.', cfg.live_votes_per_judge; end if;
    insert into public.school_sessions_live_votes (competition_id, entry_id, judge_id) values (comp, p_entry_id, auth.uid()) on conflict do nothing;
  else
    delete from public.school_sessions_live_votes where competition_id = comp and judge_id = auth.uid() and entry_id = p_entry_id;
  end if;
  return public.sessions_live_state(comp);
end $$;

-- admin: open or close the live round, or wipe it for a fresh round
create or replace function public.admin_sessions_live(p_competition_id uuid, p_open boolean, p_reset boolean default false) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then raise exception 'Admins only.'; end if;
  if p_reset then delete from public.school_sessions_live_votes where competition_id = p_competition_id; end if;
  update public.school_sessions_config set live_vote_open = p_open where competition_id = p_competition_id;
  return public.sessions_live_state(p_competition_id);
end $$;

grant execute on function public.sessions_live_state(uuid) to anon, authenticated;
grant execute on function public.sessions_live_vote(uuid, boolean), public.admin_sessions_live(uuid, boolean, boolean) to authenticated;

-- 3. The accidental vote -------------------------------------------------------------------------------
delete from public.school_sessions_votes where id = '437727e5-3f9a-4c64-ac46-e2dec7b90300' and user_id = '8633f6a3-a33e-4ed8-ac98-f61f3a47240f';
