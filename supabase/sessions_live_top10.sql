-- supabase/sessions_live_top10.sql
-- The live final's top 10, kept in the database:
--   * admin_sessions_next_round picks the 10 from the People's Choice top 20 (the same 20 the show runs),
--     scores them half judges, half audience, breaks ties by People's Choice as the terms say, and stores
--     the order they finished in, so every screen can name them from 10 up to 1, even one opened afterwards.
--   * sessions_live_state returns that order as top10.
--   * admin_sessions_reset_show takes the show back to round 1 if the final 10 was started by mistake.
--   * a judge cannot vote for a rejected entry (the audience already could not).
-- People's Choice order, here and on every screen: most votes first; on equal votes, the earlier entry first.
-- Safe to run more than once.

alter table public.school_sessions_config add column if not exists live_top10 jsonb;

create or replace function public.admin_sessions_next_round(p_competition_id uuid, p_keep integer default 10)
returns json language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare tj numeric; ta numeric; picked uuid[];
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then raise exception 'Admins only.'; end if;
  select count(*) into tj from public.school_sessions_live_votes where competition_id = p_competition_id;
  select count(*) into ta from public.school_sessions_live_crowd_votes where competition_id = p_competition_id;
  with pc as (
    select e.id, e.created_at, (select count(*) from public.school_sessions_votes v where v.entry_id = e.id and v.competition_id = p_competition_id) pv
      from public.school_sessions_entries e
     where e.competition_id = p_competition_id and coalesce(e.is_rejected, false) = false),
  top20 as (select id, pv, created_at, row_number() over (order by pv desc, created_at asc, id asc) pc_rank from pc order by pv desc, created_at asc, id asc limit 20),
  scored as (
    select t.id, t.pc_rank,
           (case when tj > 0 then 50.0 * (select count(*) from public.school_sessions_live_votes j where j.competition_id = p_competition_id and j.entry_id = t.id) / tj else 0 end)
         + (case when ta > 0 then 50.0 * (select count(*) from public.school_sessions_live_crowd_votes c where c.competition_id = p_competition_id and c.entry_id = t.id) / ta else 0 end) pts
      from top20 t)
  select array_agg(id order by pts desc, pc_rank asc) into picked
    from (select id, pts, pc_rank from scored order by pts desc, pc_rank asc limit greatest(1, p_keep)) s;
  if picked is null or array_length(picked, 1) = 0 then raise exception 'There are no acts to choose from.'; end if;
  update public.school_sessions_entries set is_finalist = (id = any(picked)) where competition_id = p_competition_id;
  delete from public.school_sessions_live_votes where competition_id = p_competition_id;
  delete from public.school_sessions_live_crowd_votes where competition_id = p_competition_id;
  update public.school_sessions_config
     set live_vote_open = false, live_round = live_round + 1, live_cue = 'reveal', live_cue_at = now(), live_stage_entry = null,
         live_top10 = to_jsonb(picked)
   where competition_id = p_competition_id;
  return public.sessions_live_state(p_competition_id);
end $$;

create or replace function public.admin_sessions_reset_show(p_competition_id uuid)
returns json language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then raise exception 'Admins only.'; end if;
  delete from public.school_sessions_live_votes where competition_id = p_competition_id;
  delete from public.school_sessions_live_crowd_votes where competition_id = p_competition_id;
  update public.school_sessions_entries set is_finalist = false, is_winner = false where competition_id = p_competition_id;
  update public.school_sessions_config
     set live_vote_open = false, live_round = 1, live_cue = 'clear', live_cue_at = now(), live_stage_entry = null, live_top10 = null
   where competition_id = p_competition_id;
  return public.sessions_live_state(p_competition_id);
end $$;
revoke all on function public.admin_sessions_reset_show(uuid) from public, anon;
grant execute on function public.admin_sessions_reset_show(uuid) to authenticated;

create or replace function public.sessions_live_vote(p_entry_id uuid, p_on boolean)
returns json language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare comp uuid; cfg record; used int;
begin
  select competition_id into comp from public.school_sessions_entries where id = p_entry_id and coalesce(is_rejected, false) = false;
  if comp is null then raise exception 'That entry is not in the running.'; end if;
  if not public.sessions_is_judge(comp) then raise exception 'Only judges vote in the live round.'; end if;
  select live_vote_open, live_votes_per_judge into cfg from public.school_sessions_config where competition_id = comp limit 1;
  if not coalesce(cfg.live_vote_open, false) then raise exception 'The live round is closed.'; end if;
  if p_on then
    select count(*) into used from public.school_sessions_live_votes where competition_id = comp and judge_id = auth.uid();
    if used >= coalesce(cfg.live_votes_per_judge, 3) and not exists (select 1 from public.school_sessions_live_votes where competition_id = comp and judge_id = auth.uid() and entry_id = p_entry_id) then
      raise exception 'You have used all % votes. Take one back first.', coalesce(cfg.live_votes_per_judge, 3); end if;
    insert into public.school_sessions_live_votes (competition_id, entry_id, judge_id) values (comp, p_entry_id, auth.uid()) on conflict do nothing;
  else
    delete from public.school_sessions_live_votes where competition_id = comp and judge_id = auth.uid() and entry_id = p_entry_id;
  end if;
  return public.sessions_live_state(comp);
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
