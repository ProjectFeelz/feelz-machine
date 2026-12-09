-- Free plan: 3 beats for good, not 3 at a time, counted the same way as free singles.
-- A record keeps every beat a free artist has uploaded, and the free beat limit counts that record, so deleting a
-- beat doesn't give the slot back. The record starts from the beats each artist has today. Pro keeps its 20 at a time.
-- Also here: editing a single you already have (a new title, cover or lyrics) is never stopped by the singles limit.

create table if not exists public.artist_beat_log (
  id         bigserial primary key,
  artist_id  uuid not null,
  track_id   uuid unique,
  created_at timestamptz not null default now()
);
create index if not exists artist_beat_log_artist on public.artist_beat_log (artist_id);
alter table public.artist_beat_log enable row level security;   -- read and written only by the functions below

-- start the record from the beats everyone has today
insert into public.artist_beat_log (artist_id, track_id, created_at)
select t.artist_id, t.id, coalesce(t.created_at, now())
  from public.tracks t
 where coalesce(t.is_beat, false)
on conflict (track_id) do nothing;

-- every new beat goes on the record (a track switched to a beat counts too, once)
create or replace function public.log_beat_upload()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if coalesce(new.is_beat, false) then
    insert into public.artist_beat_log (artist_id, track_id) values (new.artist_id, new.id)
    on conflict (track_id) do nothing;
  end if;
  return new;
end; $$;
drop trigger if exists tracks_log_beat_upload on public.tracks;
create trigger tracks_log_beat_upload after insert or update of is_beat on public.tracks for each row execute function public.log_beat_upload();

-- the beat limit: free counts the record, Pro counts the beats on the account, Premium has no limit
create or replace function public.enforce_beat_limit()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare
  v_limit int;
  v_count int;
  v_logged int;
  v_free boolean := false;
begin
  if auth.uid() is null then return new; end if;
  if not coalesce(new.is_beat, false) then return new; end if;
  -- already a beat before this update, so nothing new is being added
  if tg_op = 'UPDATE' and coalesce(old.is_beat, false) then return new; end if;
  if public.artist_tier_at_least(new.artist_id, 'premium') then return new; end if;

  if public.artist_tier_at_least(new.artist_id, 'pro') then
    select coalesce(nullif(value, '')::int, 20) into v_limit from platform_settings where key = 'pro_max_beats';
    v_limit := coalesce(v_limit, 20);
  else
    v_free := true;
    select coalesce(nullif(value, '')::int, 3) into v_limit from platform_settings where key = 'free_max_beats';
    v_limit := coalesce(v_limit, 3);
  end if;

  select count(*) into v_count
    from tracks t
   where t.artist_id = new.artist_id and t.id is distinct from new.id and coalesce(t.is_beat, false);
  if v_free then
    select count(*) into v_logged from artist_beat_log l where l.artist_id = new.artist_id and l.track_id is distinct from new.id;
    v_count := greatest(v_count, v_logged);
  end if;

  if v_count >= v_limit then
    if v_free then
      raise exception 'The free plan includes % beats, and you have used them. Upgrade to Pro for 20 beats or Premium for unlimited.', v_limit
        using errcode = 'check_violation';
    end if;
    raise exception 'That plan covers % beats and you have %. Upgrade for more.', v_limit, v_count
      using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;

-- the singles limit only looks at a song becoming a new single: editing one you already have always saves
create or replace function public.enforce_free_single_limit()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare
  v_limit int;
  v_count int;
  v_logged int;
begin
  if auth.uid() is null then return new; end if;
  if coalesce(new.is_beat, false) or new.album_id is not null then return new; end if;
  if tg_op = 'UPDATE' and not coalesce(old.is_beat, false) and old.album_id is null then return new; end if;
  if public.artist_tier_at_least(new.artist_id, 'pro') then return new; end if;

  select coalesce(nullif(value, '')::int, 2) into v_limit from platform_settings where key = 'free_max_singles';
  v_limit := coalesce(v_limit, 2);

  select count(*) into v_count
    from tracks t
   where t.artist_id = new.artist_id and t.id is distinct from new.id and coalesce(t.is_beat, false) = false and t.album_id is null
     and coalesce(t.is_competition_entry, false) = false;
  select count(*) into v_logged from artist_upload_log l where l.artist_id = new.artist_id and l.track_id is distinct from new.id;
  v_count := greatest(v_count, v_logged);

  if v_count >= v_limit then
    -- the Sessions entry allowance, unchanged: one over the line, once, while an open Sessions has not been entered
    if v_count < v_limit + 1
       and exists (
         select 1 from competitions c
          where c.is_school_sessions
            and (c.entries_open_at  is null or now() >= c.entries_open_at)
            and (c.entries_close_at is null or now() <= c.entries_close_at)
            and not exists (select 1 from school_sessions_entries e where e.competition_id = c.id and e.artist_id = new.artist_id))
    then
      return new;
    end if;
    raise exception 'The free plan includes % singles, and you have used them. Upgrade to Pro for unlimited uploads.', v_limit
      using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;

-- so the upload page can check before a beat is uploaded
create or replace function public.free_beat_status(p_artist_id uuid)
returns json language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_limit int;
  v_count int;
  v_logged int;
  v_free boolean := false;
begin
  if not exists (select 1 from artists a where a.id = p_artist_id and a.user_id = auth.uid()) then return null; end if;
  if public.artist_tier_at_least(p_artist_id, 'premium') then return json_build_object('unlimited', true, 'can_upload', true); end if;
  if public.artist_tier_at_least(p_artist_id, 'pro') then
    select coalesce(nullif(value, '')::int, 20) into v_limit from platform_settings where key = 'pro_max_beats';
    v_limit := coalesce(v_limit, 20);
  else
    v_free := true;
    select coalesce(nullif(value, '')::int, 3) into v_limit from platform_settings where key = 'free_max_beats';
    v_limit := coalesce(v_limit, 3);
  end if;
  select count(*) into v_count from tracks t where t.artist_id = p_artist_id and coalesce(t.is_beat, false);
  if v_free then
    select count(*) into v_logged from artist_beat_log l where l.artist_id = p_artist_id;
    v_count := greatest(v_count, v_logged);
  end if;
  return json_build_object('unlimited', false, 'free', v_free, 'limit', v_limit, 'used', least(v_count, v_limit), 'can_upload', v_count < v_limit);
end; $$;
revoke all on function public.free_beat_status(uuid) from public;
grant execute on function public.free_beat_status(uuid) to authenticated;
