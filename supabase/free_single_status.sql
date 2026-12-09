-- Lets the upload page check, before a song is uploaded, whether a free artist still has a single left.
-- The same counting as enforce_free_single_limit, read-only, and only for the artist's own account.
create or replace function public.free_single_status(p_artist_id uuid)
returns json
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_limit int;
  v_count int;
  v_logged int;
  v_ok boolean;
begin
  if not exists (select 1 from artists a where a.id = p_artist_id and a.user_id = auth.uid()) then
    return null;
  end if;
  if public.artist_tier_at_least(p_artist_id, 'pro') then
    return json_build_object('unlimited', true, 'can_upload', true);
  end if;

  select coalesce(nullif(value, '')::int, 2) into v_limit from platform_settings where key = 'free_max_singles';
  v_limit := coalesce(v_limit, 2);

  select count(*) into v_count
    from tracks t
   where t.artist_id = p_artist_id and coalesce(t.is_beat, false) = false and t.album_id is null
     and coalesce(t.is_competition_entry, false) = false;
  select count(*) into v_logged from artist_upload_log l where l.artist_id = p_artist_id;
  v_count := greatest(v_count, v_logged);

  v_ok := v_count < v_limit
    or (v_count < v_limit + 1 and exists (
          select 1 from competitions c
           where c.is_school_sessions
             and (c.entries_open_at  is null or now() >= c.entries_open_at)
             and (c.entries_close_at is null or now() <= c.entries_close_at)
             and not exists (select 1 from school_sessions_entries e where e.competition_id = c.id and e.artist_id = p_artist_id)));

  return json_build_object('unlimited', false, 'limit', v_limit, 'used', least(v_count, v_limit), 'can_upload', v_ok);
end;
$$;

revoke all on function public.free_single_status(uuid) from public;
grant execute on function public.free_single_status(uuid) to authenticated;
