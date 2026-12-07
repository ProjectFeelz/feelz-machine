-- Sessions live show: what the stream shows on the night of the final.
--  * The host puts one act "on stage" (the spotlight), and fires cues the big screen plays for everyone:
--    spotlight, drumroll, reveal (the top 10 cascade in), winner (crown and confetti), clear.
--  * The live tally now also carries the last few votes with the judge's name, so each vote pops on screen.
--  * Two helpers for the rounds: make the live leaders the finalists, and crown the winner.
-- Run after sessions_voting_v2.sql. Safe to run twice.

alter table public.school_sessions_config add column if not exists live_stage_entry uuid references public.school_sessions_entries(id) on delete set null;
alter table public.school_sessions_config add column if not exists live_cue text;
alter table public.school_sessions_config add column if not exists live_cue_at timestamptz;
alter table public.school_sessions_config add column if not exists live_round integer not null default 1;

create or replace function public.sessions_live_state(p_competition_id uuid) returns json
language sql stable security definer set search_path = public, pg_temp as $$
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
    'judges_voted', (select count(distinct judge_id) from public.school_sessions_live_votes where competition_id = p_competition_id),
    'tally', coalesce((select json_agg(json_build_object('entry_id', entry_id, 'votes', n)) from (select entry_id, count(*) n from public.school_sessions_live_votes where competition_id = p_competition_id group by entry_id) t), '[]'::json),
    'recent', coalesce((select json_agg(json_build_object('id', v.id, 'entry_id', v.entry_id, 'at', v.created_at,
        'judge', coalesce((select j.judge_name from public.school_sessions_judges j where j.user_id = v.judge_id order by j.created_at desc limit 1), 'A judge'))
        order by v.created_at desc)
      from (select * from public.school_sessions_live_votes where competition_id = p_competition_id order by created_at desc limit 12) v), '[]'::json),
    'mine', coalesce((select json_agg(entry_id) from public.school_sessions_live_votes where competition_id = p_competition_id and judge_id = auth.uid()), '[]'::json))
$$;

-- the host's cue buttons
create or replace function public.admin_sessions_cue(p_competition_id uuid, p_cue text, p_entry_id uuid default null) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then raise exception 'Admins only.'; end if;
  if p_cue not in ('spotlight', 'drumroll', 'reveal', 'winner', 'confetti', 'clear') then raise exception 'Unknown cue.'; end if;
  update public.school_sessions_config
     set live_cue = p_cue, live_cue_at = now(),
         live_stage_entry = case when p_cue = 'clear' then null when p_entry_id is not null then p_entry_id else live_stage_entry end
   where competition_id = p_competition_id;
  return public.sessions_live_state(p_competition_id);
end $$;

-- end of round one: the live leaders become the finalists, the live votes are cleared, round two begins (closed)
create or replace function public.admin_sessions_next_round(p_competition_id uuid, p_keep integer default 10) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then raise exception 'Admins only.'; end if;
  update public.school_sessions_entries e set is_finalist = e.id in (
    select entry_id from public.school_sessions_live_votes where competition_id = p_competition_id
     group by entry_id order by count(*) desc, min(created_at) asc limit greatest(1, p_keep))
   where e.competition_id = p_competition_id;
  delete from public.school_sessions_live_votes where competition_id = p_competition_id;
  update public.school_sessions_config set live_vote_open = false, live_round = live_round + 1, live_cue = 'reveal', live_cue_at = now(), live_stage_entry = null
   where competition_id = p_competition_id;
  return public.sessions_live_state(p_competition_id);
end $$;

-- the winner: marked on the entry, and the big screen crowns them
create or replace function public.admin_sessions_crown(p_competition_id uuid, p_entry_id uuid) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then raise exception 'Admins only.'; end if;
  if not exists (select 1 from public.school_sessions_entries where id = p_entry_id and competition_id = p_competition_id) then raise exception 'That entry is not in this competition.'; end if;
  update public.school_sessions_entries set is_winner = (id = p_entry_id) where competition_id = p_competition_id;
  update public.school_sessions_config set live_vote_open = false, live_cue = 'winner', live_cue_at = now(), live_stage_entry = p_entry_id
   where competition_id = p_competition_id;
  return public.sessions_live_state(p_competition_id);
end $$;

grant execute on function public.sessions_live_state(uuid) to anon, authenticated;
grant execute on function public.admin_sessions_cue(uuid, text, uuid), public.admin_sessions_next_round(uuid, integer), public.admin_sessions_crown(uuid, uuid) to authenticated;
