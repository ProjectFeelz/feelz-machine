-- supabase/sessions_placings.sql
-- The final's results as the judges decide them: the winner, the runner-up and the second runner-up, set together
-- from the host controls (admin_sessions_results). Each entry keeps its place (final_place 1, 2 or 3), the winner is
-- marked is_winner as before, and every screen shows all three (sessions_live_state returns them as places).
-- Back to round 1 clears the places too. Safe to run more than once.

alter table public.school_sessions_entries add column if not exists final_place smallint;

create or replace function public.admin_sessions_results(p_competition_id uuid, p_first uuid, p_second uuid default null, p_third uuid default null)
returns json language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then raise exception 'Admins only.'; end if;
  if p_first is null then raise exception 'Choose the winner.'; end if;
  if (p_second is not null and p_second = p_first) or (p_third is not null and (p_third = p_first or p_third = p_second)) then raise exception 'Each place needs a different act.'; end if;
  if exists (select 1 from unnest(array[p_first, p_second, p_third]) x(id) where x.id is not null
             and not exists (select 1 from public.school_sessions_entries e where e.id = x.id and e.competition_id = p_competition_id and coalesce(e.is_rejected, false) = false)) then
    raise exception 'That act is not in this competition.'; end if;
  update public.school_sessions_entries
     set is_winner = (id = p_first),
         final_place = case when id = p_first then 1 when id = p_second then 2 when id = p_third then 3 else null end
   where competition_id = p_competition_id;
  update public.school_sessions_config set live_vote_open = false, live_cue = 'winner', live_cue_at = now(), live_stage_entry = p_first
   where competition_id = p_competition_id;
  return public.sessions_live_state(p_competition_id);
end $$;
revoke all on function public.admin_sessions_results(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.admin_sessions_results(uuid, uuid, uuid, uuid) to authenticated;

create or replace function public.admin_sessions_reset_show(p_competition_id uuid)
returns json language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then raise exception 'Admins only.'; end if;
  delete from public.school_sessions_live_votes where competition_id = p_competition_id;
  delete from public.school_sessions_live_crowd_votes where competition_id = p_competition_id;
  update public.school_sessions_entries set is_finalist = false, is_winner = false, final_place = null where competition_id = p_competition_id;
  update public.school_sessions_config
     set live_vote_open = false, live_round = 1, live_cue = 'clear', live_cue_at = now(), live_stage_entry = null, live_top10 = null
   where competition_id = p_competition_id;
  return public.sessions_live_state(p_competition_id);
end $$;

create or replace function public.sessions_live_state(p_competition_id uuid)
returns json language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  with cfg as (select * from public.school_sessions_config where competition_id = p_competition_id limit 1)
  select json_build_object(
    'open', coalesce((select live_vote_open from cfg), false),
    'per_judge', coalesce((select live_votes_per_judge from cfg), 3),
    'round', coalesce((select live_round from cfg), 1),
    'stage', (select live_stage_entry from cfg),
    'cue', (select live_cue from cfg),
    'cue_at', (select live_cue_at from cfg),
    'top10', coalesce((select live_top10 from cfg), '[]'::jsonb),
    'places', coalesce((select json_agg(json_build_object('entry_id', id, 'place', final_place) order by final_place) from public.school_sessions_entries where competition_id = p_competition_id and final_place is not null), '[]'::json),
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
$$;

grant select (final_place) on public.school_sessions_entries to anon, authenticated;
