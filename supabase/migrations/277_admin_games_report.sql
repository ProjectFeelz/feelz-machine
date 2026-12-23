-- supabase/migrations/277_admin_games_report.sql
-- Feelz Games numbers for the admin App usage page (/admin/app-usage).
-- Counts only, admins only. One call returns everything the Games card shows.

create or replace function public.admin_games_report(p_days int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(p_days, 365)));
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then
    raise exception 'Admins only.';
  end if;
  return jsonb_build_object(
    'page_opens',      (select count(*) from app_events where created_at > since and ((kind = 'screen' and name = 'games') or (kind = 'referral' and target = '/games'))),
    'from_pjf',        (select count(*) from app_events where created_at > since and kind = 'referral' and name = 'plugin-gallery' and target = '/games'),
    'signed_in',       (select count(distinct user_id) from app_events where created_at > since and kind = 'screen' and name = 'games' and user_id is not null),
    'run_runs',        (select count(*) from game_runs where created_at > since),
    'run_players',     (select count(distinct user_id) from game_runs where created_at > since),
    'run_players_all', (select count(*) from game_players),
    'gill_people',     (select count(distinct user_id) from gill_activity where at > since and user_id is not null),
    'gill_events',     (select count(*) from gill_activity where at > since),
    'gill_saves',      (select count(*) from gill_saves where updated_at > since),
    'by_day', coalesce((
      select jsonb_agg(jsonb_build_object('d', d, 'opens', opens, 'runs', runs, 'gill', gill) order by d)
      from (
        select g::date d,
          (select count(*) from app_events e where e.created_at::date = g::date and ((e.kind = 'screen' and e.name = 'games') or (e.kind = 'referral' and e.target = '/games'))) opens,
          (select count(*) from game_runs r where r.created_at::date = g::date) runs,
          (select count(distinct a.user_id) from gill_activity a where a.at::date = g::date) gill
        from generate_series(since::date, now()::date, interval '1 day') g
      ) x), '[]'::jsonb)
  );
end $$;

revoke all on function public.admin_games_report(int) from public;
grant execute on function public.admin_games_report(int) to authenticated;
