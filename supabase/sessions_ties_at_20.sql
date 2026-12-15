-- supabase/sessions_ties_at_20.sql
-- Anyone level on People's Choice votes with number 20 goes through to the live final too.
--   * sessions_vote_ranking ranks equal votes equally (two acts on 7 votes for 20th are both number 20), so the
--     judges' panel lets either be a finalist. The list is still ordered most votes first, earlier entry first.
--   * admin_sessions_next_round picks the final 10 from everyone in the top 20, ties at 20 included.
-- Run after supabase/sessions_live_top10.sql. Safe to run more than once.

create or replace function public.sessions_vote_ranking(p_competition_id uuid)
returns table(entry_id uuid, votes bigint, rank bigint) language sql stable security definer set search_path to 'public' as $$
  select e.id, count(v.id) as votes, rank() over (order by count(v.id) desc) as rank
    from school_sessions_entries e
    left join school_sessions_votes v on v.entry_id = e.id
   where e.competition_id = p_competition_id and coalesce(e.is_rejected, false) = false
   group by e.id, e.created_at
   order by count(v.id) desc, e.created_at asc, e.id asc
$$;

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
  ranked as (select id, pv, created_at, row_number() over (order by pv desc, created_at asc, id asc) pc_rank, rank() over (order by pv desc) tie_rank from pc),
  -- the top 20, and anyone level on votes with number 20
  top20 as (select * from ranked where pc_rank <= 20 or (tie_rank <= 20 and pv > 0)),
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
