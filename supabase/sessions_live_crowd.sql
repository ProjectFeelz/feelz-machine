-- Sessions live final: the audience votes too.
-- People's Choice (the public vote) picks the top 20 and closes when the show starts.
-- On the night, everyone watching the stream gets 3 votes a round, the same as a judge, in the panel under the video.
-- The final 10 (and the winner board) is half the judges and half the audience:
--   score = 50 x (the act's judges' votes / all judges' votes) + 50 x (the act's audience votes / all audience votes)
-- so 100 points are shared out between the acts each round. Ties go to the higher People's Choice place.

create table if not exists public.school_sessions_live_crowd_votes (
  id             uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions (id) on delete cascade,
  entry_id       uuid not null references public.school_sessions_entries (id) on delete cascade,
  user_id        uuid not null references auth.users (id) on delete cascade,
  created_at     timestamptz not null default now(),
  unique (competition_id, user_id, entry_id)
);
create index if not exists school_sessions_live_crowd_votes_comp on public.school_sessions_live_crowd_votes (competition_id);
alter table public.school_sessions_live_crowd_votes enable row level security;   -- read and written only by the functions below

-- an audience vote: tap to vote, tap again to take it back, 3 a round
create or replace function public.sessions_live_crowd_vote(p_entry_id uuid, p_on boolean)
returns json language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare comp uuid; cfg record; used int;
begin
  if auth.uid() is null then raise exception 'Sign in to vote.'; end if;
  select competition_id into comp from public.school_sessions_entries where id = p_entry_id and coalesce(is_rejected, false) = false;
  if comp is null then raise exception 'That entry is not in the running.'; end if;
  if public.sessions_is_judge(comp) then raise exception 'Judges vote on the judges'' pad.'; end if;
  select live_vote_open, live_votes_per_judge into cfg from public.school_sessions_config where competition_id = comp limit 1;
  if not coalesce(cfg.live_vote_open, false) then raise exception 'Voting opens when the host opens it.'; end if;
  if p_on then
    select count(*) into used from public.school_sessions_live_crowd_votes where competition_id = comp and user_id = auth.uid();
    if used >= coalesce(cfg.live_votes_per_judge, 3) and not exists (select 1 from public.school_sessions_live_crowd_votes where competition_id = comp and user_id = auth.uid() and entry_id = p_entry_id) then
      raise exception 'You have used all % votes. Take one back first.', coalesce(cfg.live_votes_per_judge, 3); end if;
    insert into public.school_sessions_live_crowd_votes (competition_id, entry_id, user_id) values (comp, p_entry_id, auth.uid()) on conflict do nothing;
  else
    delete from public.school_sessions_live_crowd_votes where competition_id = comp and user_id = auth.uid() and entry_id = p_entry_id;
  end if;
  return public.sessions_live_state(comp);
end $function$;
grant execute on function public.sessions_live_crowd_vote(uuid, boolean) to authenticated;

-- the live state, now with the audience's votes
create or replace function public.sessions_live_state(p_competition_id uuid)
returns json language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  with cfg as (select * from public.school_sessions_config where competition_id = p_competition_id limit 1)
  select json_build_object(
    'open', coalesce((select live_vote_open from cfg), false),
    'per_judge', coalesce((select live_votes_per_judge from cfg), 3),
    'round', coalesce((select live_round from cfg), 1),
    'stage', (select live_stage_entry from cfg),
    'cue', (select live_cue from cfg),
    'cue_at', (select live_cue_at from cfg),
    'judge', public.sessions_is_judge(p_competition_id),
    'admin', exists (select 1 from public.admins a where a.user_id = auth.uid()),
    'signed_in', auth.uid() is not null,
    'judges_voted', (select count(distinct judge_id) from public.school_sessions_live_votes where competition_id = p_competition_id),
    'crowd_voters', (select count(distinct user_id) from public.school_sessions_live_crowd_votes where competition_id = p_competition_id),
    'tally', coalesce((select json_agg(json_build_object('entry_id', entry_id, 'votes', n)) from (select entry_id, count(*) n from public.school_sessions_live_votes where competition_id = p_competition_id group by entry_id) t), '[]'::json),
    'crowd', coalesce((select json_agg(json_build_object('entry_id', entry_id, 'votes', n)) from (select entry_id, count(*) n from public.school_sessions_live_crowd_votes where competition_id = p_competition_id group by entry_id) t), '[]'::json),
    'recent', coalesce((select json_agg(json_build_object('id', v.id, 'entry_id', v.entry_id, 'at', v.created_at,
        'judge', coalesce((select j.judge_name from public.school_sessions_judges j where j.user_id = v.judge_id order by j.created_at desc limit 1), 'A judge'))
        order by v.created_at desc)
      from (select * from public.school_sessions_live_votes where competition_id = p_competition_id order by created_at desc limit 12) v), '[]'::json),
    'mine', coalesce((select json_agg(entry_id) from public.school_sessions_live_votes where competition_id = p_competition_id and judge_id = auth.uid()), '[]'::json),
    'crowd_mine', coalesce((select json_agg(entry_id) from public.school_sessions_live_crowd_votes where competition_id = p_competition_id and user_id = auth.uid()), '[]'::json))
$function$;

-- clearing votes clears the audience's too
create or replace function public.admin_sessions_live(p_competition_id uuid, p_open boolean, p_reset boolean default false)
returns json language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then raise exception 'Admins only.'; end if;
  if p_reset then
    delete from public.school_sessions_live_votes where competition_id = p_competition_id;
    delete from public.school_sessions_live_crowd_votes where competition_id = p_competition_id;
  end if;
  update public.school_sessions_config set live_vote_open = p_open where competition_id = p_competition_id;
  return public.sessions_live_state(p_competition_id);
end $function$;

-- the final 10: half the judges, half the audience
create or replace function public.admin_sessions_next_round(p_competition_id uuid, p_keep integer default 10)
returns json language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare tj numeric; ta numeric;
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then raise exception 'Admins only.'; end if;
  select count(*) into tj from public.school_sessions_live_votes where competition_id = p_competition_id;
  select count(*) into ta from public.school_sessions_live_crowd_votes where competition_id = p_competition_id;
  update public.school_sessions_entries e set is_finalist = e.id in (
    select s.entry_id from (
      select x.entry_id, sum(x.j) j, sum(x.a) a from (
        select entry_id, 1 j, 0 a from public.school_sessions_live_votes where competition_id = p_competition_id
        union all
        select entry_id, 0 j, 1 a from public.school_sessions_live_crowd_votes where competition_id = p_competition_id) x
      group by x.entry_id) s
    order by (case when tj > 0 then 50 * s.j / tj else 0 end) + (case when ta > 0 then 50 * s.a / ta else 0 end) desc, s.j desc
    limit greatest(1, p_keep))
   where e.competition_id = p_competition_id;
  delete from public.school_sessions_live_votes where competition_id = p_competition_id;
  delete from public.school_sessions_live_crowd_votes where competition_id = p_competition_id;
  update public.school_sessions_config set live_vote_open = false, live_round = live_round + 1, live_cue = 'reveal', live_cue_at = now(), live_stage_entry = null
   where competition_id = p_competition_id;
  return public.sessions_live_state(p_competition_id);
end $function$;
