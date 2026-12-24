-- supabase/migrations/279_lyrics_error.sql
--
-- WHY IT FAILED, NOT JUST THAT IT FAILED.
--
-- 278 gave a draft four states, one of which is 'failed'. The artist sees a
-- sentence they can act on ("the machine could not hear this one"), which is
-- right for them and useless for working out what actually went wrong: a
-- missing key, an unreadable file, a provider refusing the request and a song
-- that genuinely cannot be heard all look identical from outside.
--
-- One column. The function writes the real reason into it, the artist never
-- sees it, and anyone supporting this can tell in one query which of those
-- four it was.

begin;

alter table public.tracks
  add column if not exists lyrics_error text;

commit;
