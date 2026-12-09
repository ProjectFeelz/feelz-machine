-- Free plan: 2 singles for good, not 2 at a time.
-- Until now the limit counted the singles an artist has right now, so deleting one freed the slot and a free artist
-- could delete and upload again forever without ever being asked to upgrade. This keeps a record of every single
-- uploaded, and the free limit counts that record: deleting a song no longer gives the slot back.
-- Nobody is punished for the past: the record starts from the songs each artist has today.
-- Competition entries, beats and album tracks are not counted, exactly as before.

create table if not exists public.artist_upload_log (
  id         bigserial primary key,
  artist_id  uuid not null,
  track_id   uuid,
  created_at timestamptz not null default now()
);
create index if not exists artist_upload_log_artist on public.artist_upload_log (artist_id);
alter table public.artist_upload_log enable row level security;   -- read and written only by the functions below

-- start the record from the singles everyone has today
insert into public.artist_upload_log (artist_id, track_id, created_at)
select t.artist_id, t.id, coalesce(t.created_at, now())
  from public.tracks t
 where coalesce(t.is_beat, false) = false and t.album_id is null and coalesce(t.is_competition_entry, false) = false
   and not exists (select 1 from public.artist_upload_log l where l.track_id = t.id);

-- every new single goes on the record
create or replace function public.log_single_upload()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if coalesce(new.is_beat, false) = false and new.album_id is null and coalesce(new.is_competition_entry, false) = false then
    insert into public.artist_upload_log (artist_id, track_id) values (new.artist_id, new.id);
  end if;
  return new;
end; $$;
drop trigger if exists tracks_log_single_upload on public.tracks;
create trigger tracks_log_single_upload after insert on public.tracks for each row execute function public.log_single_upload();

-- the limit, now counting the record (whichever is higher: the record, or the songs on the account)
create or replace function public.enforce_free_single_limit()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare
  v_limit int;
  v_count int;
  v_logged int;
begin
  if auth.uid() is null then return new; end if;
  if coalesce(new.is_beat, false) or new.album_id is not null then return new; end if;
  if public.artist_tier_at_least(new.artist_id, 'pro') then return new; end if;

  select coalesce(nullif(value, '')::int, 2) into v_limit from platform_settings where key = 'free_max_singles';
  v_limit := coalesce(v_limit, 2);

  select count(*) into v_count
    from tracks t
   where t.artist_id = new.artist_id and coalesce(t.is_beat, false) = false and t.album_id is null
     and coalesce(t.is_competition_entry, false) = false;
  select count(*) into v_logged from artist_upload_log l where l.artist_id = new.artist_id;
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
