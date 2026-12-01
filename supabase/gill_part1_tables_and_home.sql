-- supabase/gill_part1_tables_and_home.sql
-- G.I.L.L. part 1 of 3: Tables, and gill_home (your house, credits and the one-off 1200 welcome).
-- Run the parts in order. Click in the editor, press Ctrl+A, then Run, so the whole file runs.

create table if not exists public.gill_homes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  home_id text, kind text, price int, bought_at timestamptz,
  welcomed boolean not null default false
);
alter table public.gill_homes enable row level security;
drop policy if exists gill_homes_own on public.gill_homes;
create policy gill_homes_own on public.gill_homes for select to authenticated using (user_id = auth.uid());

create table if not exists public.gill_job_pay_log (
  id bigserial primary key, user_id uuid not null references auth.users(id) on delete cascade,
  job text not null, pay int not null, created_at timestamptz not null default now()
);
create index if not exists gill_job_pay_log_user on public.gill_job_pay_log (user_id, created_at desc);
alter table public.gill_job_pay_log enable row level security;
drop policy if exists gill_job_pay_log_own on public.gill_job_pay_log;
create policy gill_job_pay_log_own on public.gill_job_pay_log for select to authenticated using (user_id = auth.uid());

create table if not exists public.gill_bounties (
  id bigserial primary key,
  thief uuid not null references auth.users(id) on delete cascade,
  owner uuid not null references auth.users(id) on delete cascade,
  what text not null check (char_length(what) between 1 and 40),
  reward int not null,
  status text not null default 'open' check (status in ('open', 'claimed')),
  claimed_by uuid references auth.users(id) on delete set null,
  paid int,
  created_at timestamptz not null default now(), settled_at timestamptz
);
create index if not exists gill_bounties_thief on public.gill_bounties (thief, status);
alter table public.gill_bounties enable row level security;
drop policy if exists gill_bounties_involved on public.gill_bounties;
create policy gill_bounties_involved on public.gill_bounties for select to authenticated using (auth.uid() in (thief, owner, claimed_by));

-- Your house, credits and record. The first call gives a one-off welcome of 1200 credits.
create or replace function public.gill_home() returns json
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare h public.gill_homes; p public.game_players; dem int;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  p := public.game_ensure_player();
  insert into public.gill_homes (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  perform 1 from public.gill_homes g where g.user_id = auth.uid() for update;
  h := (select g from public.gill_homes g where g.user_id = auth.uid());
  if not h.welcomed then
    update public.game_players set credits = credits + 1200 where user_id = auth.uid();
    insert into public.game_credit_log (user_id, change, balance_after, reason) values (auth.uid(), 1200, p.credits + 1200, 'gill: welcome to the city');
    update public.gill_homes set welcomed = true where user_id = auth.uid();
    p.credits := p.credits + 1200;
  end if;
  dem := (select count(*) from public.gill_bounties g where g.thief = auth.uid());
  return json_build_object('home', h.home_id, 'kind', h.kind, 'credits', p.credits, 'demerits', dem, 'uid', auth.uid());
end $$;
