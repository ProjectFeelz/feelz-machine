-- supabase/sessions_close_season_1.sql
-- Already applied. Kept in the repo as the record of closing Season 1.
alter table public.competitions add column if not exists sessions_season integer;
alter table public.school_sessions_config add column if not exists next_season_opens_at timestamptz;
alter table public.school_sessions_config add column if not exists next_season_note text;
grant select (sessions_season) on public.competitions to anon, authenticated;
grant select (next_season_opens_at, next_season_note) on public.school_sessions_config to anon, authenticated;
update public.competitions set sessions_season = 1, status = 'completed' where id = '0e1dd78f-73b8-4289-bacd-9f241cf06ca0';
update public.school_sessions_config set next_season_note = 'at the end of January 2027', next_season_opens_at = null where id = '00000000-0000-0000-0000-000000000001';
