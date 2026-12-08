-- supabase/gill_fishing.sql
-- G.I.L.L. fishing: what you catch is decided here (so nobody can make up a shark), kept with your things
-- (gill_owned, as fish:<kind>), and sold at Fresh Catch for credits. Safe to run more than once.

create table if not exists public.gill_fish_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  created_at timestamptz not null default now()
);
create index if not exists gill_fish_log_user on public.gill_fish_log (user_id, created_at desc);
alter table public.gill_fish_log enable row level security;
revoke all on public.gill_fish_log from anon, authenticated;

-- the fish and what each fetches
create or replace function public.gill_fish_price(p_kind text) returns int language sql immutable as $$
  select case p_kind
    when 'tetra' then 8 when 'betta' then 9 when 'goldfish' then 10 when 'koi' then 15
    when 'piranha' then 22 when 'yellowtang' then 24 when 'butterflyfish' then 24 when 'clownfish' then 25 when 'bluetang' then 26 when 'redsnapper' then 30
    when 'puffer' then 45 when 'lionfish' then 50 when 'flowerhorn' then 55 when 'tuna' then 60
    when 'sunfish' then 90 when 'swordfish' then 110 when 'anglerfish' then 120 when 'shark' then 140 else null end;
$$;

-- a bite reeled in: the server rolls the fish (60% common, 28% uncommon, 10% rare, 2% legendary)
create or replace function public.gill_fish_catch()
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare r float := random(); k text; pool text[]; v_last timestamptz; v_today int;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select max(created_at) into v_last from public.gill_fish_log where user_id = auth.uid();
  if v_last is not null and v_last > now() - interval '5 seconds' then raise exception 'The fish got away.'; end if;
  select count(*) into v_today from public.gill_fish_log where user_id = auth.uid() and created_at > now() - interval '1 day';
  if v_today >= 300 then raise exception 'The fish have stopped biting for today.'; end if;
  pool := case when r < 0.6 then array['tetra','betta','goldfish','koi']
               when r < 0.88 then array['piranha','yellowtang','butterflyfish','clownfish','bluetang','redsnapper']
               when r < 0.98 then array['puffer','lionfish','flowerhorn','tuna']
               else array['sunfish','swordfish','anglerfish','shark'] end;
  k := pool[1 + floor(random() * array_length(pool, 1))::int];
  insert into public.gill_fish_log (user_id, kind) values (auth.uid(), k);
  insert into public.gill_owned (user_id, item, qty) values (auth.uid(), 'fish:' || k, 1)
    on conflict (user_id, item) do update set qty = least(999, public.gill_owned.qty + 1);
  return json_build_object('kind', k, 'price', public.gill_fish_price(k));
end $$;

-- selling at Fresh Catch
create or replace function public.gill_fish_sell(p_kind text, p_qty int)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare v_each int := public.gill_fish_price(p_kind); v_have int; p public.game_players; v_pay int;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if v_each is null then raise exception 'Fresh Catch does not buy that.'; end if;
  if p_qty is null or p_qty < 1 or p_qty > 999 then raise exception 'Pick how many.'; end if;
  select qty into v_have from public.gill_owned where user_id = auth.uid() and item = 'fish:' || p_kind for update;
  if coalesce(v_have, 0) < p_qty then raise exception 'You don''t have that many.'; end if;
  v_pay := public.gill_px(v_each) * p_qty;
  update public.gill_owned set qty = qty - p_qty where user_id = auth.uid() and item = 'fish:' || p_kind;
  p := public.game_ensure_player();
  update public.game_players set credits = credits + v_pay where user_id = p.user_id;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (p.user_id, v_pay, p.credits + v_pay, 'gill: sold ' || p_qty || ' ' || p_kind);
  return json_build_object('paid', v_pay, 'credits', p.credits + v_pay,
    'catch', coalesce((select json_object_agg(substr(item, 6), qty) from public.gill_owned where user_id = auth.uid() and item like 'fish:%' and qty > 0), '{}'::json));
end $$;
grant execute on function public.gill_fish_catch() to authenticated;
grant execute on function public.gill_fish_sell(text, int) to authenticated;
grant execute on function public.gill_fish_price(text) to authenticated, anon;
