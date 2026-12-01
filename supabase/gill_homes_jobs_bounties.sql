-- supabase/gill_homes_jobs_bounties.sql
-- G.I.L.L.: houses bought with Feelz credits, jobs that pay credits, and bounties on horse thieves.
-- Prices, pay and bounty sizes are all set here, never by the game.
-- Open this file and copy it from here (not from chat), then run it as one block.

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

-- Buy a house: RDP 1200, matchbox 1500, Tuscan villa 6000.
create or replace function public.gill_buy_home(p_home text, p_kind text) returns json
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_price int; p public.game_players;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  v_price := case p_kind when 'rdp' then 1200 when 'matchbox' then 1500 when 'tuscan' then 6000 else null end;
  if v_price is null then raise exception 'That house is not for sale.'; end if;
  if p_home is null or p_home !~ '^city:q[0-9]{2}:[0-9]{1,4}$' then raise exception 'That house is not for sale.'; end if;
  p := public.game_ensure_player();
  if p.credits < v_price then raise exception 'Not enough credits.'; end if;
  update public.game_players set credits = credits - v_price where user_id = p.user_id;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (p.user_id, -v_price, p.credits - v_price, 'gill: bought a ' || p_kind || ' house');
  insert into public.gill_homes (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  update public.gill_homes set home_id = p_home, kind = p_kind, price = v_price, bought_at = now() where user_id = auth.uid();
  return public.gill_home();
end $$;

-- A job done pays credits: at most one payout every 40 seconds, and 3000 a day.
create or replace function public.gill_job_pay(p_job text) returns json
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_pay int; p public.game_players; v_last timestamptz; v_today int;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  v_pay := case p_job when 'till' then 30 when 'taxi' then 45 when 'food' then 35 when 'build' then 40 when 'farm' then 35 when 'petsit' then 25 else null end;
  if v_pay is null then raise exception 'No such job.'; end if;
  v_last := (select max(l.created_at) from public.gill_job_pay_log l where l.user_id = auth.uid());
  if v_last is not null and v_last > now() - interval '40 seconds' then raise exception 'Too quick.'; end if;
  v_today := (select coalesce(sum(l.pay), 0) from public.gill_job_pay_log l where l.user_id = auth.uid() and l.created_at > now() - interval '1 day');
  if v_today + v_pay > 3000 then raise exception 'That is enough work for today.'; end if;
  p := public.game_ensure_player();
  update public.game_players set credits = credits + v_pay where user_id = p.user_id;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (p.user_id, v_pay, p.credits + v_pay, 'gill: job ' || p_job);
  insert into public.gill_job_pay_log (user_id, job, pay) values (p.user_id, p_job, v_pay);
  return json_build_object('pay', v_pay, 'credits', p.credits + v_pay);
end $$;

-- A theft puts a bounty on the thief: 500, plus 250 for each theft before (up to 10).
create or replace function public.gill_bounty_open(p_owner uuid, p_what text) returns json
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_dem int; v_reward int; v_id bigint;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_owner is null or p_owner = auth.uid() then raise exception 'That is yours.'; end if;
  v_dem := (select count(*) from public.gill_bounties g where g.thief = auth.uid());
  v_reward := 500 + 250 * least(v_dem, 10);
  v_id := nextval(pg_get_serial_sequence('public.gill_bounties', 'id'));
  insert into public.gill_bounties (id, thief, owner, what, reward) values (v_id, auth.uid(), p_owner, left(coalesce(p_what, 'horse'), 40), v_reward);
  return json_build_object('id', v_id, 'reward', v_reward, 'demerits', v_dem + 1);
end $$;

-- Caught: the thief's own game pays the bounty, from their credits, to whoever took them down.
create or replace function public.gill_bounty_settle(p_id bigint, p_by uuid) returns json
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare b public.gill_bounties; p public.game_players; v_amt int; v_cb int;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  perform 1 from public.gill_bounties g where g.id = p_id for update;
  b := (select g from public.gill_bounties g where g.id = p_id);
  if b.id is null or b.thief <> auth.uid() or b.status <> 'open' then raise exception 'No open bounty.'; end if;
  if p_by is null or p_by = b.thief then raise exception 'Someone else has to catch you.'; end if;
  p := public.game_ensure_player();
  v_amt := least(b.reward, greatest(p.credits, 0));
  update public.game_players set credits = credits - v_amt where user_id = b.thief;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (b.thief, -v_amt, p.credits - v_amt, 'gill: bounty paid');
  update public.game_players set credits = credits + v_amt where user_id = p_by;
  v_cb := (select gp.credits from public.game_players gp where gp.user_id = p_by);
  if v_cb is not null then insert into public.game_credit_log (user_id, change, balance_after, reason) values (p_by, v_amt, v_cb, 'gill: bounty claimed'); end if;
  update public.gill_bounties set status = 'claimed', claimed_by = p_by, paid = v_amt, settled_at = now() where id = b.id;
  return json_build_object('paid', v_amt);
end $$;

revoke all on function public.gill_home() from public, anon;
revoke all on function public.gill_buy_home(text, text) from public, anon;
revoke all on function public.gill_job_pay(text) from public, anon;
revoke all on function public.gill_bounty_open(uuid, text) from public, anon;
revoke all on function public.gill_bounty_settle(bigint, uuid) from public, anon;
grant execute on function public.gill_home() to authenticated;
grant execute on function public.gill_buy_home(text, text) to authenticated;
grant execute on function public.gill_job_pay(text) to authenticated;
grant execute on function public.gill_bounty_open(uuid, text) to authenticated;
grant execute on function public.gill_bounty_settle(bigint, uuid) to authenticated;
