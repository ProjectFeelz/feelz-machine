-- supabase/migrations/280_lyrics_coverage.sql
--
-- COVERAGE, NOT CONFIDENCE. And a count that only spends on success.
--
-- Two things the first real test taught us, on 24 December, running GAS and
-- GAS - NO DRUMS through the same engine:
--
-- 1. CONFIDENCE IS THE WRONG SIGNAL. The full mix came back at 0.984 — about as
--    sure as this gets — on a draft that was missing half the song. Three whole
--    sections, the second chorus among them, never appeared at all. Confidence
--    says how sure the engine is about what it DID hear. It is silent about what
--    it never heard, which on a loud mix is the thing that goes wrong. The
--    warning in the editor keyed on confidence under 0.6 and would never have
--    fired, so the artist would have been handed half a song and told nothing.
--
--    What matters is how much of the running time has words in it, and whether
--    there is a hole in the middle. Both are now measured and stored.
--
-- 2. A FAILED DRAFT SHOULD NOT COST YOU ONE OF YOUR FORTY. The month was counted
--    from lyrics_asked_at, which is set when the job is queued, so four failures
--    while we were getting the key and the language right each ate an allowance.
--    The count now reads lyrics_done_at, which is set only when a draft actually
--    lands. Ask as often as you like; you are only charged for what arrives.
--
--    One track still cannot be hammered: request_lyrics_draft refuses while that
--    song is already queued or running.

begin;

alter table public.tracks
  add column if not exists lyrics_done_at  timestamptz,
  add column if not exists lyrics_coverage numeric,
  add column if not exists lyrics_gap      numeric;

-- Songs that already have a machine draft count as done from when they were asked.
--
-- This sits inside a DO block on purpose. Postgres parses every statement in a
-- batch before it runs any of them, so an UPDATE written plainly here would be
-- parsed against the table as it was BEFORE the ALTER above added the column,
-- and the whole migration fails with "column lyrics_done_at does not exist" on a
-- database that does not have it yet — which is every database this has not run
-- on. EXECUTE is parsed when it runs, by which time the column is there.
do $backfill$
begin
  execute $sql$
    update public.tracks
       set lyrics_done_at = lyrics_asked_at
     where lyrics_status = 'done'
       and lyrics_done_at is null
       and lyrics_asked_at is not null
  $sql$;
end $backfill$;

create index if not exists idx_tracks_lyrics_done
  on public.tracks (artist_id, lyrics_done_at desc)
  where lyrics_done_at is not null;

create or replace function public.request_lyrics_draft(p_track_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
  v_track   record;
  v_owner   uuid;
  v_used    int;
  v_allowed int := public.lyrics_drafts_a_month();
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;

  select t.id, t.artist_id, t.title, t.file_url, t.lyrics, t.lyrics_status
    into v_track from public.tracks t where t.id = p_track_id;
  if not found then raise exception 'That song could not be found.'; end if;

  select a.user_id into v_owner from public.artists a where a.id = v_track.artist_id;
  if v_owner is distinct from auth.uid() then
    if not exists (select 1 from public.admins ad where ad.user_id = auth.uid()) then
      raise exception 'You can only do this on your own songs.';
    end if;
  end if;

  if coalesce(v_track.file_url, '') = '' then
    raise exception 'There is no audio on this song yet.'; end if;
  if not public.artist_can(v_track.artist_id, 'upload_lyrics') then
    raise exception 'Lyrics are part of a paid plan. Upgrade to add them.'; end if;
  if v_track.lyrics_status in ('queued', 'running') then
    raise exception 'This one is already being written. Give it a minute.'; end if;

  -- only drafts that actually arrived
  select count(*) into v_used
    from public.tracks t
   where t.artist_id = v_track.artist_id
     and t.lyrics_done_at > now() - interval '30 days';

  if v_used >= v_allowed then
    raise exception 'You have had % drafts this month, which is the limit.', v_allowed; end if;

  update public.tracks
     set lyrics_status = 'queued', lyrics_asked_at = now(),
         lyrics_confidence = null, lyrics_coverage = null, lyrics_gap = null, lyrics_error = null
   where id = p_track_id;

  return jsonb_build_object('track_id', v_track.id, 'artist_id', v_track.artist_id,
    'title', v_track.title, 'used', v_used, 'allowed', v_allowed);
end $fn$;

revoke execute on function public.request_lyrics_draft(uuid) from public, anon;
grant  execute on function public.request_lyrics_draft(uuid) to authenticated;

commit;
