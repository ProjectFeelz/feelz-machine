-- supabase/migrations/278_lyrics_drafts.sql
--
-- THE MACHINE WRITES THE FIRST DRAFT OF THE LYRICS.
--
-- Artists do not write their lyrics down. They do not do their ISRC numbers
-- either. Every lyrics feature built so far has opened by asking them to paste
-- the words in, which is the exact thing they are avoiding, so it sits unused.
--
-- So the machine listens to the song and writes a draft with timings, and the
-- artist fixes what it got wrong. It will get words wrong: a sung voice inside
-- a full mix is a harder listen than a podcast. That is fine. The hundred
-- timestamps nobody wants to place by hand are the real gift, and they survive
-- a few wrong words.
--
-- WHAT THIS ADDS
--
-- Four columns on tracks and one function. No new table: the words already
-- live in tracks.lyrics and the player already reads them.
--
--   lyrics_status      where a draft has got to, null for tracks nobody asked about
--   lyrics_confidence  0 to 1, how well the machine heard it; low means a busy mix
--   lyrics_source      who wrote them: 'machine', or 'artist' once a human edits
--   lyrics_asked_at    when the draft was asked for, so a month can be counted
--
-- WHO MAY ASK
--
-- The same artists who may upload lyrics at all. That gate already exists as
-- artist_can(artist_id, 'upload_lyrics'), reading the tier's can_upload_lyrics,
-- so this adds no second rule to keep in step with the first.
--
-- It costs real money per song, so there is a monthly count as well. Forty a
-- month is far more than anyone releases and still stops one account running it
-- over two hundred tracks in an afternoon. LYRICS_DRAFTS_A_MONTH below is the
-- number; change it there.
--
-- The check lives here rather than in the app because a gate in the app is not
-- a gate. The function is the only way in: it is the thing the background job
-- checks before it spends anything.

begin;

alter table public.tracks
  add column if not exists lyrics_status     text,
  add column if not exists lyrics_confidence numeric,
  add column if not exists lyrics_source     text,
  add column if not exists lyrics_asked_at   timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tracks_lyrics_status_check') then
    alter table public.tracks add constraint tracks_lyrics_status_check
      check (lyrics_status is null or lyrics_status in ('queued', 'running', 'done', 'failed'));
  end if;
end $$;

-- the count below reads this, and the background job reads it again before it spends
create index if not exists idx_tracks_lyrics_asked
  on public.tracks (artist_id, lyrics_asked_at desc)
  where lyrics_asked_at is not null;

-- How many drafts one artist may ask for in a rolling month.
create or replace function public.lyrics_drafts_a_month()
returns int language sql immutable as $$ select 40 $$;

-- Ask for a draft. Returns the track's artist_id so the caller can be checked
-- again on the server, or raises with a sentence the app can show as it is.
create or replace function public.request_lyrics_draft(p_track_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_track   record;
  v_owner   uuid;
  v_used    int;
  v_allowed int := public.lyrics_drafts_a_month();
begin
  select t.id, t.artist_id, t.title, t.file_url, t.lyrics, t.lyrics_status
    into v_track
    from public.tracks t
   where t.id = p_track_id;

  if not found then
    raise exception 'That song could not be found.';
  end if;

  -- NULL IS NOT "NO". auth.uid() is null for a caller with no identity, and
  -- `v_owner <> null` is null, not true, so `v_owner is null or v_owner <> auth.uid()`
  -- came out null and the IF was skipped: the ownership check passed for exactly
  -- the caller it was written to stop. The grant below is `to authenticated`, so
  -- anon could not reach it in the first place, but a gate that depends on a
  -- second gate to work is not a gate. `is distinct from` compares nulls properly,
  -- and no identity is refused before anything else is read.
  if auth.uid() is null then
    raise exception 'Sign in first.';
  end if;

  select a.user_id into v_owner from public.artists a where a.id = v_track.artist_id;

  if v_owner is distinct from auth.uid() then
    if not exists (select 1 from public.admins ad where ad.user_id = auth.uid()) then
      raise exception 'You can only do this on your own songs.';
    end if;
  end if;

  if coalesce(v_track.file_url, '') = '' then
    raise exception 'There is no audio on this song yet.';
  end if;

  if not public.artist_can(v_track.artist_id, 'upload_lyrics') then
    raise exception 'Lyrics are part of a paid plan. Upgrade to add them.';
  end if;

  if v_track.lyrics_status in ('queued', 'running') then
    raise exception 'This one is already being written. Give it a minute.';
  end if;

  select count(*) into v_used
    from public.tracks t
   where t.artist_id = v_track.artist_id
     and t.lyrics_asked_at > now() - interval '30 days';

  if v_used >= v_allowed then
    raise exception 'You have asked for % drafts this month, which is the limit.', v_allowed;
  end if;

  update public.tracks
     set lyrics_status     = 'queued',
         lyrics_asked_at   = now(),
         lyrics_confidence = null
   where id = p_track_id;

  return jsonb_build_object(
    'track_id',  v_track.id,
    'artist_id', v_track.artist_id,
    'title',     v_track.title,
    'used',      v_used + 1,
    'allowed',   v_allowed
  );
end $$;

grant execute on function public.request_lyrics_draft(uuid) to authenticated;
grant execute on function public.lyrics_drafts_a_month() to authenticated;

-- An artist watching their own song already reads tracks through their own
-- policies, so the new columns need no policy of their own. Nothing here opens
-- a row that was closed before.

commit;
