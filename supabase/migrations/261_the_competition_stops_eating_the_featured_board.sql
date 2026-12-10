-- 261_the_competition_stops_eating_the_featured_board.sql
--
-- WHY THE FEATURED BOARD READ AS SEVEN SONGS WHEN SIXTEEN WERE FEATURED.
--
-- On 10 December the board held 12 rows. Six of them were one song:
--
--     Started From Zero   Steve C-SA              the original, keep
--     Started from zero   Miazine                 competition entry
--     Started from Zero   nqobileyende96-kcss4u   competition entry
--     Started from zero   casililmuzi-wybuw0      competition entry
--     Started from zero   Doshkie DeReal Dee      competition entry
--     Started from zero   SkinDaVerse             competition entry
--     Started from Zero   Roc Kxne                never flagged as an entry
--
-- Five carried is_competition_entry = true AND a competition_id. They were
-- gated: BrowsePages query excludes both columns, and src/utils/sessionsCovers
-- strips the rest by title. So none of them could ever be DRAWN.
--
-- But nothing gated the board itself. rotate_featured_tracks() has never heard
-- of the competition. Its candidate pool was:
--
--     where t.is_published is true
--       and coalesce(t.featured, false) = false
--       and t.artist_id is not null
--
-- An entry is published and unfeatured, so it qualified. And because the
-- one-slot-per-artist rule is per ARTIST, seven different people covering one
-- song is seven legitimate winners, not one. The slots were really taken. The
-- page just refused to draw them, which is why Browse showed seven and the
-- admin Boost page showed all of them: Boost reads the column, Browse reads
-- the column through two filters.
--
-- Half the board was being spent on music that could not appear on it.
--
-- WHAT THIS DOES
--
--   1. One definition of "is this somebodys cover of the competition song",
--      as a function, because there are now two callers and a copy in
--      JavaScript. A rule written three times is a rule that drifts; this is
--      the SQL half, and it mirrors src/utils/sessionsCovers.js deliberately,
--      including keeping the reference track.
--   2. The rotation refuses competition entries and covers. They can still be
--      hand-picked, and featured_locked still wins, because an admin choosing
--      a track on purpose is not the same as the algorithm wandering into one.
--   3. Takes down the ones already holding slots, so the board frees up
--      tonight rather than over the next fortnight as they expire.
--
-- Safe to run twice. Nothing here depends on a previous migration.
--
-- IF THE SUPABASE SQL EDITOR REFUSES THIS WITH "unterminated dollar-quoted
-- string", it is the dashboard, not Postgres. Its splitter walks into the
-- function body, reads the declare block as new tables and chops the
-- statement in half, which is why it appends ALTER TABLE v_expired ENABLE
-- ROW LEVEL SECURITY. Every apostrophe and every non-ASCII character has been
-- taken out of the comments here because a naive splitter reads an apostrophe
-- in a -- comment as the start of a string and loses track of everything
-- after it. If it still refuses, run the three PART blocks below one at a
-- time; each is a complete, valid statement on its own.
--
-- Verified against PostgreSQL 16 before shipping: the function creates, the
-- rotation places Premium first, no competition track takes a slot, and when
-- entries are the only candidates the board stays empty rather than filling
-- with tracks nobody can see.

-- ===== PART 1 of 3 =====================================================
-- -- 1. one definition of a Sessions cover ------------------------------------
--
-- Mirrors makeSessionsCoverTest() in src/utils/sessionsCovers.js:
--   - strip everything but letters and digits, lowercase
--   - a shortlist title under 4 characters matches nothing, so a competition
--     song called "Up" cannot hide every track with "up" in the name
--   - the track must contain the WHOLE shortlist title, not the reverse
--   - the reference track is the original and always stays
--   - no active shortlist rows means no live competition, so nothing matches
--     and the board behaves exactly as it did the rest of the year
create or replace function public.is_sessions_cover(p_track_id uuid, p_title text)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $fn$
  select exists (
    select 1
    from public.school_sessions_shortlist_songs s
    where coalesce(s.is_active, true) is true
      and length(regexp_replace(lower(s.title), '[^a-z0-9]', '', 'g')) >= 4
      and strpos(
            regexp_replace(lower(coalesce(p_title, '')), '[^a-z0-9]', '', 'g'),
            regexp_replace(lower(s.title),             '[^a-z0-9]', '', 'g')
          ) > 0
      and (s.reference_track_id is null or s.reference_track_id <> p_track_id)
  );
$fn$;

revoke all on function public.is_sessions_cover(uuid, text) from public;
grant execute on function public.is_sessions_cover(uuid, text) to authenticated, service_role;

comment on function public.is_sessions_cover(uuid, text) is
  'True when this track is somebody else''s version of a live competition song. '
  'The SQL half of src/utils/sessionsCovers.js. Keeps the reference track.';

-- ===== PART 2 of 3 : the big one, paste this alone if needed ==========
-- -- 2. the rotation stops picking them ---------------------------------------
--
-- The whole function is restated because CREATE OR REPLACE takes the whole
-- body. The ONLY change is in the `movement` CTE, marked below. Everything
-- else is byte for byte what was running, with one exception noted at the
-- notification insert.
create or replace function public.rotate_featured_tracks(
  p_board_size integer default 16,
  p_slot_days integer default 7,
  p_window_days integer default 7,
  p_small_ceiling integer default 2000,
  p_dry_run boolean default false,
  p_manual_cap integer default 4,
  p_max_per_artist integer default 1)
returns table(expired integer, added integer, board integer, detail text)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_expired integer := 0;
  v_trimmed integer := 0;
  v_unpinned integer := 0;   -- hand-picked taken down for being over the cap
  v_keep integer;            -- dry run only: rows that survive both trims
  v_added integer := 0;
  v_board integer := 0;
  v_free integer := 0;
  v_detail text := '';
  v_since timestamptz := now() - make_interval(days => greatest(p_window_days, 1));
  v_taken uuid[] := array[]::uuid[];  -- artists given a slot in THIS run
  v_tier integer;
  r record;
begin
  -- -- a. take down anything whose week is up -----------------------------
  if not p_dry_run then
    update public.tracks
       set featured = false, featured_reason = null
     where featured is true
       and coalesce(featured_locked, false) = false
       and featured_until is not null
       and featured_until < now();
    get diagnostics v_expired = row_count;
  else
    select count(*) into v_expired
      from public.tracks
     where featured is true
       and coalesce(featured_locked, false) = false
       and featured_until is not null
       and featured_until < now();
  end if;

  -- -- b. one slot per artist, across the whole board ---------------------
  --
  -- The rule 128 applied only to what it placed. Applied to everything, this
  -- is the single change that ends "the board is five names". An artist over
  -- the limit keeps their most recently featured track and the rest come down.
  with ranked as (
    select id, row_number() over (
             partition by artist_id
             order by coalesce(featured_locked, false) desc,
                      featured_at desc nulls last,
                      featured_until desc nulls last) as rn
      from public.tracks
     where featured is true and artist_id is not null
  )
  select count(*) into v_trimmed
    from ranked rk
    join public.tracks t on t.id = rk.id
   where rk.rn > greatest(p_max_per_artist, 1)
     and coalesce(t.featured_locked, false) = false;

  if not p_dry_run and v_trimmed > 0 then
    with ranked as (
      select id, row_number() over (
               partition by artist_id
               order by coalesce(featured_locked, false) desc,
                        featured_at desc nulls last,
                        featured_until desc nulls last) as rn
        from public.tracks
       where featured is true and artist_id is not null
    )
    update public.tracks t
       set featured = false, featured_reason = null
      from ranked rk
     where t.id = rk.id
       and rk.rn > greatest(p_max_per_artist, 1)
       and coalesce(t.featured_locked, false) = false;
  end if;

  -- -- c. cap the hand-picked ---------------------------------------------
  --
  -- "Hand-picked" is anything whose reason this function did not write. Oldest
  -- first, because a choice made in April has had its run and the one made
  -- last week has not.
  select count(*) into v_unpinned
    from (
      select row_number() over (order by featured_at desc nulls last) as rn
        from public.tracks
       where featured is true
         and coalesce(featured_locked, false) = false
         and (featured_reason is null or featured_reason not like '[%')
    ) m
   where m.rn > greatest(p_manual_cap, 0);

  if not p_dry_run and v_unpinned > 0 then
    with manual as (
      select id, row_number() over (order by featured_at desc nulls last) as rn
        from public.tracks
       where featured is true
         and coalesce(featured_locked, false) = false
         and (featured_reason is null or featured_reason not like '[%')
    )
    update public.tracks t
       set featured = false, featured_reason = null
      from manual m
     where t.id = m.id
       and m.rn > greatest(p_manual_cap, 0);
  end if;

  select count(*) into v_board from public.tracks where featured is true;

  -- A DRY RUN HAS NOT WRITTEN ANY OF THE ABOVE, so the count just read still
  -- includes every row the trims would have taken down.
  --
  -- AND THE TWO TRIM COUNTS OVERLAP. A track can be both its artists fourth
  -- slot and outside the hand-picked cap, and it is counted by each. On the
  -- live board that read "trimmed 14 over the per-artist limit, 15 over the
  -- hand-picked cap" against a board of 19: subtracting 29 from 19 clamps to
  -- zero, so the preview thought the whole board was free and promised 16
  -- placements where the real run makes 12.
  --
  -- Subtracting counts cannot work here. This counts the SURVIVORS instead,
  -- applying the same rules in the same order the writes apply them, so the
  -- preview and the real run agree by construction rather than by arithmetic
  -- that happens to line up.
  if p_dry_run then
    with after_expiry as (
      select * from public.tracks
       where featured is true
         and not (coalesce(featured_locked, false) = false
                  and featured_until is not null
                  and featured_until < now())
    ), after_artist as (
      select ae.*, row_number() over (
               partition by ae.artist_id
               order by coalesce(ae.featured_locked, false) desc,
                        ae.featured_at desc nulls last,
                        ae.featured_until desc nulls last) as rn
        from after_expiry ae
    ), kept_artist as (
      select * from after_artist
       where coalesce(featured_locked, false) is true
          or rn <= greatest(p_max_per_artist, 1)
    ), manual_rank as (
      select id, row_number() over (order by featured_at desc nulls last) as mrn
        from kept_artist
       where coalesce(featured_locked, false) = false
         and (featured_reason is null or featured_reason not like '[%')
    )
    select count(*) into v_keep
      from kept_artist k
     where coalesce(k.featured_locked, false) is true
        or k.featured_reason like '[%'
        or exists (select 1 from manual_rank mr
                    where mr.id = k.id and mr.mrn <= greatest(p_manual_cap, 0));
    v_board := v_keep;
  end if;

  v_free := greatest(p_board_size - v_board, 0);
  if v_free = 0 then
    return query select v_expired, 0, v_board,
      format('board full at %s, nothing added (would trim %s over the per-artist limit, %s over the hand-picked cap)',
             v_board, v_trimmed, v_unpinned)::text;
    return;
  end if;

  -- -- d. fill, tier by tier ----------------------------------------------
  --
  -- Every tier is one candidate per artist, best track first, and every tier
  -- skips an artist already on the board or already given a slot in this run.
  -- The reason string is bracketed with its tier so this file can tell its own
  -- placements from a hand-picked one later, and so the admin board shows how
  -- hard the algorithm had to reach.
  for v_tier in 1..4 loop
    exit when v_added >= v_free;

    for r in
      with movement as (
        select t.id, t.artist_id, t.title, t.stream_count, t.engagement_score,
               t.created_at,
               coalesce(s.week_streams, 0) as week_streams,
               coalesce(l.week_likes, 0) as week_likes
          from public.tracks t
          left join (select track_id, count(*) as week_streams
                       from public.streams
                      where created_at >= v_since group by track_id) s on s.track_id = t.id
          left join (select track_id, count(*) as week_likes
                       from public.track_likes
                      where created_at >= v_since group by track_id) l on l.track_id = t.id
         where t.is_published is true
           and coalesce(t.featured, false) = false
           and t.artist_id is not null
           -- -- THE ONLY CHANGE IN THIS FUNCTION --------------------------
           -- A competition entry cannot be drawn anywhere in the app, so a
           -- slot given to one is a slot nobody sees. Both columns, because
           -- an entry made through the proper flow has both and an entry the
           -- UI half-wrote may have only one. The title test catches the
           -- third case: somebody who covered the song and never found the
           -- entry toggle at all, which is how Roc Kxne took a slot.
           and coalesce(t.is_competition_entry, false) = false
           and t.competition_id is null
           and not public.is_sessions_cover(t.id, t.title)
           -- --------------------------------------------------------------
      ), eligible as (
        select m.*, a.artist_name, a.profile_image_url,
               a.tier as artist_tier,
               coalesce(length(btrim(a.bio)), 0) as bio_len,
               (select count(*) from public.tracks t2
                 where t2.artist_id = a.id and t2.is_published is true) as artist_tracks,
               -- When was this artist last on the board at all. Null means
               -- never, and never is what the later tiers reach for first.
               (select max(t3.featured_at) from public.tracks t3
                 where t3.artist_id = a.id and t3.featured_at is not null) as artist_last_featured
          from movement m
          join public.artists a on a.id = m.artist_id
         where coalesce(a.is_suspended, false) = false
           and not exists (select 1 from public.tracks t4
                            where t4.artist_id = m.artist_id and t4.featured is true)
           and not (m.artist_id = any (v_taken))
      ), ranked as (
        select e.*,
               (select max(mark) from unnest(array[100, 500, 1000, 5000, 10000]) mark
                 where e.stream_count >= mark
                   and (e.stream_count - e.week_streams) < mark) as crossed,
               case when e.stream_count <= p_small_ceiling then e.week_streams else 0 end as mover_streams
          from eligible e
      ), scored as (
        select k.*,
               rank() over (order by k.mover_streams desc) as movers_rank,
               rank() over (order by k.week_likes desc) as likes_rank
          from ranked k
      ), picked as (
        select s.*,
          case
            -- TIER 1: earned it this week. 128s rules, unchanged.
            when v_tier = 1 and s.crossed is not null
              then '[1] Passed ' || s.crossed || ' streams'
            when v_tier = 1 and s.movers_rank <= 5 and s.mover_streams > 0
              then '[1] One of the week''s biggest risers'
            when v_tier = 1 and s.likes_rank <= 5 and s.week_likes > 0
              then '[1] One of the week''s most liked'
            when v_tier = 1 and s.profile_image_url is not null and s.bio_len >= 40
                 and s.artist_tracks > 1 and s.created_at >= now() - interval '14 days'
              then '[1] New and worth hearing'
            -- TIER 2: the same ideas, reached further. A quiet week should
            -- still produce a board.
            when v_tier = 2 and s.movers_rank <= 15 and s.mover_streams > 0
              then '[2] Moving this week'
            when v_tier = 2 and s.likes_rank <= 15 and s.week_likes > 0
              then '[2] Picking up likes'
            when v_tier = 2 and s.profile_image_url is not null and s.bio_len >= 15
                 and s.created_at >= now() - interval '30 days'
              then '[2] Released this month'
            -- TIER 3: nothing moved, so fall back to what is good rather than
            -- what is recent. A profile picture is the whole bar here: it is
            -- what stops the board looking abandoned.
            when v_tier = 3 and s.profile_image_url is not null
                 and coalesce(s.engagement_score, 0) > 0
              then '[3] Worth another listen'
            -- TIER 4: a small catalogue on a dead week. Better a full board of
            -- real music than nine empty slots.
            when v_tier = 4
              then '[4] From the catalogue'
            else null
          end as reason
          from scored s
      )
      select p.id, p.artist_id, p.artist_name, p.title, p.reason
        from picked p
       where p.reason is not null
       order by
         -- PREMIUM GOES FIRST. This is the line that makes the Premium card
         -- true. tiers.js sells "Featured track placement" and nothing in
         -- here had ever read a tier, so every free artist got the perk
         -- Premium was being charged for.
         --
         -- Priority, not exclusivity. A Premium artist with music that
         -- qualifies is effectively always on the board; everybody else still
         -- earns a slot the way they always did. Locking the board to paying
         -- artists would leave it holding about five names, several with no
         -- music, which is the empty board that tiers 3 and 4 below exist to
         -- prevent.
         (coalesce(p.artist_tier, 'free') = 'premium') desc,
         -- Artists who have never been featured come first in every tier, then
         -- whoever has been waiting longest. Without this the same names win
         -- the lower tiers every night, which is the problem this file exists
         -- to solve, rebuilt one layer down.
         (p.artist_last_featured is null) desc,
         p.artist_last_featured asc nulls first,
         (case when p.crossed is not null then 1000000 else 0 end
          + p.mover_streams * 50
          + p.week_likes * 120
          + coalesce(p.engagement_score, 0)) desc,
         p.created_at desc
       limit 200
    loop
      exit when v_added >= v_free;

      -- The shortlist was computed before any of it was applied, so two tracks
      -- by one artist can both be in it, and on a dry run nothing is written so
      -- the table alone would never notice. Hence the in-memory list too.
      if r.artist_id = any (v_taken) then continue; end if;
      if exists (select 1 from public.tracks t5
                  where t5.artist_id = r.artist_id and t5.featured is true) then continue; end if;

      v_taken := v_taken || r.artist_id;

      if not p_dry_run then
        update public.tracks
           set featured = true,
               featured_at = now(),
               featured_until = now() + make_interval(days => greatest(p_slot_days, 1)),
               featured_reason = r.reason
         where id = r.id;

        begin
          -- The em dash that was here is now a comma. House style, and it is
          -- the one line of this function a person actually reads.
          insert into public.notifications (artist_id, type, title, message, metadata)
          values (r.artist_id, 'featured_placement', 'You are on the Featured board',
                  '"' || r.title || '", ' || regexp_replace(r.reason, '^\[\d\] ', '')
                  || '. It stays up for ' || greatest(p_slot_days, 1) || ' days.',
                  jsonb_build_object('track_id', r.id, 'reason', r.reason));
        exception when others then
          raise notice '[198] could not notify % : %', r.artist_name, sqlerrm;
        end;
      end if;

      v_added := v_added + 1;
      v_detail := v_detail || r.artist_name || ' - ' || r.title || ' (' || r.reason || E')\n';
    end loop;
  end loop;

  select count(*) into v_board from public.tracks where featured is true;

  -- Same correction as above: on a dry run the table still holds everything
  -- the trims would have removed, so the reported board has to account for it
  -- or it reads lower than the number of tracks just listed underneath it.
  if p_dry_run then
    v_board := coalesce(v_keep, v_board) + v_added;
  end if;

  return query select v_expired, v_added, v_board,
    case when v_detail = ''
      then format('nothing qualified (trimmed %s over the per-artist limit, %s over the hand-picked cap)',
                  v_trimmed, v_unpinned)
      else format(E'comes down: %s over the per-artist limit, %s over the hand-picked cap (these overlap, a track can be both)\n%s',
                  v_trimmed, v_unpinned, v_detail)
    end;
end
$function$;

-- ===== PART 3 of 3 : cleanup, then the result grid =====================
-- -- 3. free the slots they are holding now -----------------------------------
--
-- featured_locked is honoured. If an admin pinned a competition entry on
-- purpose it stays, because that was a decision and this migration is only
-- undoing an accident.
update public.tracks t
   set featured = false,
       featured_reason = null,
       featured_until = null
 where t.featured is true
   and coalesce(t.featured_locked, false) = false
   and (coalesce(t.is_competition_entry, false) = true
        or t.competition_id is not null
        or public.is_sessions_cover(t.id, t.title));

-- -- the one result grid ------------------------------------------------------
-- The editor shows only the last statement, so this is the only one.
select
  (select count(*) from public.tracks where featured is true)              as board_now,
  (select count(*) from public.tracks
    where featured is true
      and (coalesce(is_competition_entry, false) = true
           or competition_id is not null
           or public.is_sessions_cover(id, title)))                        as competition_left_on_board,
  (select count(*) from public.tracks
    where featured is true and is_published is true)                       as drawable_on_browse,
  (select count(*) from public.school_sessions_shortlist_songs
    where coalesce(is_active, true) is true)                               as active_shortlist_songs;
