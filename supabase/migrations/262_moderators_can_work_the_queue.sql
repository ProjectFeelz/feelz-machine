-- 262_moderators_can_work_the_queue.sql
--
-- WHAT THIS IS FOR
--
-- Steve hosts the Sunday live stream and wants Davu working beside him:
-- staging the music, handling what comes in for review, so he can talk to the
-- room instead of driving the decks. He keeps the stream itself.
--
--
-- WHAT WAS ALREADY TRUE, WHICH IS MOST OF IT
--
-- A moderator is an artist_moderators row: an artist plus a user, added by
-- tapping a name in the stream chat and choosing Make moderator. The helper
-- is_session_mod(session_id) already exists, is SECURITY DEFINER with a pinned
-- search_path, and answers true for the owning artist, for a moderator of that
-- artist, and for an admin.
--
-- Policies already built on it:
--
--   session_chat_bans            mods see every ban
--   session_polls                mods create polls, mods end polls
--   session_review_submissions   mods view them, mods update them
--
-- So a moderator can already run the chat and work through the review queue.
--
--
-- THE ONE GAP
--
-- listening_session_queue, which is the staging itself, has exactly two
-- policies: anyone may read it, and the owning artist may do everything. A
-- moderator cannot add a track, remove one, or reorder. That is the table the
-- job Steve described actually lives in, and it is the only one that was
-- missed when the rest were built.
--
-- One policy closes it. It uses the same helper as the others rather than
-- repeating the membership test, so there is one idea of what a moderator is
-- and changing it changes every table at once.
--
--
-- WHAT IS DELIBERATELY NOT GRANTED
--
-- listening_sessions stays owner only. Starting a stream, ending one, and
-- deleting one are not moderation, and Steve asked to keep hold of them.
-- A moderator works inside a session somebody else opened.
--
-- Nothing here lets a moderator appoint another moderator either. That stays
-- with the artist, which is what makes the list revocable.

-- ---------------------------------------------------------------- PART 1 --
-- Housekeeping: two policies, one job.
--
-- listening_sessions carries "Artists manage own sessions" and "Artists manage
-- their own sessions". Same command, same USING expression. The first has no
-- WITH CHECK, so Postgres falls back to its USING for writes, which makes the
-- two equivalent. Keeping the explicit one and dropping the other loses
-- nothing and leaves the rule stated once.

drop policy if exists "Artists manage own sessions" on public.listening_sessions;

-- ---------------------------------------------------------------- PART 2 --
-- Moderators can work the queue.

drop policy if exists "Mods manage the queue" on public.listening_session_queue;

create policy "Mods manage the queue"
  on public.listening_session_queue
  for all
  using (public.is_session_mod(session_id))
  with check (public.is_session_mod(session_id));

-- ---------------------------------------------------------------- PART 3 --
-- One grid, so the result is readable in the dashboard editor.
--
-- Expect: queue_policies 3, sessions_duplicate 0, and mod_aware true on all
-- four of the tables a moderator is meant to be able to touch.

select
  (select count(*) from pg_policies
     where schemaname = 'public' and tablename = 'listening_session_queue')
    as queue_policies,
  (select count(*) from pg_policies
     where schemaname = 'public' and tablename = 'listening_sessions'
       and policyname = 'Artists manage own sessions')
    as sessions_duplicate,
  (select count(*) from pg_policies
     where schemaname = 'public' and tablename = 'listening_session_queue'
       and qual ilike '%is_session_mod%')
    as queue_mod_aware,
  (select count(*) from pg_policies
     where schemaname = 'public' and tablename = 'session_review_submissions'
       and qual ilike '%is_session_mod%')
    as review_mod_aware,
  (select count(*) from pg_policies
     where schemaname = 'public' and tablename = 'session_polls'
       and (coalesce(qual, '') || coalesce(with_check, '')) ilike '%is_session_mod%')
    as polls_mod_aware,
  (select count(*) from public.artist_moderators)
    as moderators_on_the_platform;
