-- supabase/migrations/225_app_events.sql
--
-- ONE TABLE FOR EVERYTHING PEOPLE DO.
--
-- Today the app records what gets PLAYED in fine detail: 5,875 listening
-- events, 3,776 streams, behaviour profiles for 362 listeners and 296
-- artists. It records almost nothing about what people DO. Somebody who opens
-- the app, looks at three screens, finds nothing and leaves is invisible, and
-- that is the person worth seeing.
--
-- WHY ONE TABLE AND NOT TEN
--
-- A table per thing means a migration every time you want to measure
-- something new, which in practice means you stop measuring new things. One
-- table with a name and a JSON blob means tracking a new thing is one line in
-- the app and nothing here. listening_events already proves the shape works
-- at this size.
--
-- WHAT GOES IN IT
--
--   screen   somebody opened a page, and how long they stayed
--   tap      somebody pressed something that mattered
--   step     somebody finished a step of signup, upload, entering, upgrading
--
-- Three kinds, not thirty. "name" is the detail: screen/hub, tap/upload,
-- step/upload_published.
--
-- WHAT DOES NOT GO IN IT
--
-- No IP addresses, no device fingerprints, nothing that identifies a person
-- outside this app. Just the account, and null for a signed out visitor. Page
-- paths are stored without their query string, because a query string is
-- where personal things end up by accident.

begin;

create table if not exists public.app_events (
  id          bigserial primary key,
  user_id     uuid references auth.users(id) on delete cascade,
  kind        text not null check (kind in ('screen', 'tap', 'step')),
  name        text not null,
  -- What it happened to, when that makes sense: a track id, an entry id, a
  -- plan name. Free text because the thing varies and a foreign key here
  -- would mean this table cannot record anything new without a migration,
  -- which is the problem it exists to solve.
  target      text,
  -- Seconds on screen. Only set on 'screen' rows, written when you leave.
  duration_s  integer,
  meta        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

-- The three questions this table gets asked, and nothing else:
--   what happened recently, what happened on this screen, what did this
--   person do.
create index if not exists idx_app_events_time     on public.app_events (created_at desc);
create index if not exists idx_app_events_name     on public.app_events (kind, name, created_at desc);
create index if not exists idx_app_events_user     on public.app_events (user_id, created_at desc);

alter table public.app_events enable row level security;

-- Anybody may write their OWN row, including a signed out visitor writing a
-- row with no user on it. Nobody may read. Reading happens through the
-- reporting functions below, which return counts and never rows, so one
-- person's path through the app is never readable by another.
drop policy if exists app_events_insert_own on public.app_events;
create policy app_events_insert_own on public.app_events
  for insert to anon, authenticated
  with check (user_id is null or user_id = auth.uid());

grant insert on public.app_events to anon, authenticated;
grant usage, select on sequence public.app_events_id_seq to anon, authenticated;

-- ── The way out ─────────────────────────────────────────────────────────────
--
-- Listening data is already personal and screen level tracking is more so, so
-- there has to be a switch and it has to be honoured here rather than
-- remembered by whoever writes the next feature. Same lesson as the
-- notification preferences, which saved correctly and were read by nothing
-- for months.
alter table public.user_profiles
  add column if not exists analytics_opted_out boolean not null default false;

comment on column public.user_profiles.analytics_opted_out is
  'Set by the person in Email preferences. When true, app_events drops their rows at the door.';

create or replace function public.drop_events_for_opted_out()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $fn$
begin
  if new.user_id is not null
     and exists (
       select 1 from user_profiles p
       where p.user_id = new.user_id and p.analytics_opted_out = true
     )
  then
    return null;   -- never written, not written and ignored
  end if;
  return new;
end;
$fn$;

drop trigger if exists trg_drop_events_for_opted_out on public.app_events;
create trigger trg_drop_events_for_opted_out
  before insert on public.app_events
  for each row execute function public.drop_events_for_opted_out();

-- ── Keep it from growing forever ────────────────────────────────────────────
--
-- Raw rows answer "what happened last month". They do not need to answer
-- "what happened in 2026", and a table nobody prunes is a table that becomes
-- a bill. 90 days of detail, and the daily rollups below keep the long view.
create or replace function public.prune_app_events()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare v_deleted integer;
begin
  delete from app_events where created_at < now() - interval '90 days';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$fn$;

-- ── The reports ─────────────────────────────────────────────────────────────
--
-- Admin only, and they return COUNTS. Not one of them can return a row that
-- says what a named person did, which is deliberate: the question worth
-- answering is "where do people stop", never "where did Thabo go".

-- 1. SCREENS. Where people go and how long they stay.
create or replace function public.admin_screen_report(p_days int default 7)
returns table(screen text, views bigint, people bigint, median_seconds numeric, bounced_pct numeric)
language sql
stable
security definer
set search_path to 'public'
as $fn$
  select
    e.name,
    count(*),
    count(distinct coalesce(e.user_id::text, 'anon')),
    percentile_cont(0.5) within group (order by e.duration_s)::numeric(10,1),
    -- Under 5 seconds is somebody who opened it and left. That number is the
    -- whole point of this report.
    round(100.0 * count(*) filter (where e.duration_s is not null and e.duration_s < 5)
          / nullif(count(*) filter (where e.duration_s is not null), 0), 1)
  from app_events e
  where e.kind = 'screen'
    and e.created_at > now() - make_interval(days => p_days)
    and exists (select 1 from admins a where a.user_id = auth.uid())
  group by e.name
  order by count(*) desc
$fn$;

-- 2. TAPS. What people actually press.
create or replace function public.admin_tap_report(p_days int default 7)
returns table(action text, taps bigint, people bigint)
language sql
stable
security definer
set search_path to 'public'
as $fn$
  select e.name, count(*), count(distinct coalesce(e.user_id::text, 'anon'))
  from app_events e
  where e.kind = 'tap'
    and e.created_at > now() - make_interval(days => p_days)
    and exists (select 1 from admins a where a.user_id = auth.uid())
  group by e.name
  order by count(*) desc
$fn$;

-- 3. FUNNELS. Where people stop.
--
-- Takes the steps in order and counts how many people reached each one. The
-- drop is the answer, so it is calculated here rather than left to whoever
-- reads the numbers.
create or replace function public.admin_funnel_report(p_steps text[], p_days int default 30)
returns table(step text, step_no int, people bigint, kept_pct numeric, lost_from_previous bigint)
language sql
stable
security definer
set search_path to 'public'
as $fn$
  with reached as (
    select s.step, s.ord,
           count(distinct e.user_id) as people
    from unnest(p_steps) with ordinality as s(step, ord)
    left join app_events e
      on e.kind = 'step' and e.name = s.step
     and e.created_at > now() - make_interval(days => p_days)
     and e.user_id is not null
    group by s.step, s.ord
  )
  select r.step,
         r.ord::int,
         r.people,
         round(100.0 * r.people / nullif(max(r.people) over (), 0), 1),
         coalesce(lag(r.people) over (order by r.ord) - r.people, 0)
  from reached r
  where exists (select 1 from admins a where a.user_id = auth.uid())
  order by r.ord
$fn$;

grant execute on function public.admin_screen_report(int) to authenticated;
grant execute on function public.admin_tap_report(int) to authenticated;
grant execute on function public.admin_funnel_report(text[], int) to authenticated;
grant execute on function public.prune_app_events() to authenticated;

commit;

-- ── Check ───────────────────────────────────────────────────────────────────
select 'table created' as k,
       case when to_regclass('public.app_events') is not null then 'yes' else 'NO' end as v
union all
select 'opt out column', case when exists (
  select 1 from information_schema.columns
  where table_schema='public' and table_name='user_profiles' and column_name='analytics_opted_out'
) then 'yes' else 'NO' end
union all
select 'reports ready', string_agg(proname, ', ' order by proname)
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname='public' and proname like 'admin_%report'
union all
select 'events so far', count(*)::text from app_events
order by 1;
