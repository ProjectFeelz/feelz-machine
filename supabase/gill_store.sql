-- supabase/gill_store.sql
-- Feelz Supermarket: one shop shared by the whole city, a branch in every town. Farmers (players) sell it their
-- produce, it sells food to everyone, and its prices follow its shelves: when a shelf runs low the store pays
-- farmers more for that item and charges shoppers more; when it's full, both come down. Safe to run more than once.

create table if not exists public.gill_store_stock (
  item text primary key,
  name text not null,
  qty int not null default 0 check (qty between 0 and 99999),
  target int not null default 200,
  base int not null,            -- the shelf price when the shelf is at its target
  heal int not null default 0   -- hearts it puts back when eaten
);
alter table public.gill_store_stock enable row level security;
drop policy if exists "stock readable" on public.gill_store_stock;
create policy "stock readable" on public.gill_store_stock for select to anon, authenticated using (true);
insert into public.gill_store_stock (item, name, qty, target, base, heal) values
  ('maize', 'Maize', 120, 200, 12, 1), ('pumpkin', 'Pumpkin', 80, 150, 18, 2), ('carrot', 'Carrots', 140, 250, 8, 1),
  ('eggs', 'Eggs', 90, 200, 6, 1), ('milk', 'Milk', 60, 150, 15, 1), ('wool', 'Wool', 40, 100, 20, 0),
  ('bread', 'Bread', 100, 200, 14, 2), ('apples', 'Apples', 100, 200, 9, 1)
on conflict (item) do nothing;

create table if not exists public.gill_supply_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  item text not null, qty int not null, paid int not null,
  created_at timestamptz not null default now()
);
create index if not exists gill_supply_log_user on public.gill_supply_log (user_id, created_at desc);
alter table public.gill_supply_log enable row level security;
revoke all on public.gill_supply_log from anon, authenticated;

-- the shelf's pull on price: 1.6 when empty, 1 at its target, 0.7 when it's overflowing
create or replace function public.gill_store_demand(p_qty int, p_target int) returns numeric language sql immutable as $$
  select round(greatest(0.7, least(1.6, 1.6 - 0.6 * (p_qty::numeric / greatest(1, p_target)))), 2);
$$;

create or replace function public.gill_store_state()
returns json language sql security definer set search_path = public, pg_temp stable as $$
  select coalesce(json_agg(json_build_object('item', item, 'name', name, 'qty', qty, 'target', target, 'heal', heal,
    'demand', public.gill_store_demand(qty, target),
    'buy', public.gill_px(ceil(base * public.gill_store_demand(qty, target))::int),
    'pays', public.gill_px(floor(base * 0.6 * public.gill_store_demand(qty, target))::int)) order by item), '[]'::json)
  from public.gill_store_stock;
$$;

-- a farmer sells produce to the store (up to 800 credits a day from selling produce)
create or replace function public.gill_supply_sell(p_item text, p_qty int)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.gill_store_stock; v_each int; v_pay int; v_today int; p public.game_players;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_qty is null or p_qty < 1 or p_qty > 50 then raise exception 'Bring between 1 and 50 at a time.'; end if;
  select * into s from public.gill_store_stock where item = p_item for update;
  if not found or p_item in ('bread', 'apples') then raise exception 'The store doesn''t buy that.'; end if;
  v_each := public.gill_px(floor(s.base * 0.6 * public.gill_store_demand(s.qty, s.target))::int);
  v_pay := v_each * p_qty;
  select coalesce(sum(paid), 0) into v_today from public.gill_supply_log where user_id = auth.uid() and created_at > now() - interval '1 day';
  if v_today + v_pay > public.gill_px(800) then raise exception 'The store has bought all it can from you today.'; end if;
  update public.gill_store_stock set qty = least(99999, qty + p_qty) where item = p_item;
  p := public.game_ensure_player();
  update public.game_players set credits = credits + v_pay where user_id = p.user_id;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (p.user_id, v_pay, p.credits + v_pay, 'gill: sold ' || p_qty || ' ' || p_item || ' to Feelz Supermarket');
  insert into public.gill_supply_log (user_id, item, qty, paid) values (auth.uid(), p_item, p_qty, v_pay);
  return json_build_object('paid', v_pay, 'each', v_each, 'credits', p.credits + v_pay, 'stock', public.gill_store_state());
end $$;

-- the bakery and the orchard keep bread and apples coming a little each hour, so the shelves never stay bare
create or replace function public.gill_store_restock() returns void language sql security definer set search_path = public, pg_temp as $$
  update public.gill_store_stock set qty = least(target, qty + greatest(1, target / 20)) where item in ('bread', 'apples');
$$;

-- a shopper buys from the store
create or replace function public.gill_store_buy(p_item text, p_qty int)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.gill_store_stock; v_each int; v_cost int; p public.game_players;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_qty is null or p_qty < 1 or p_qty > 20 then raise exception 'Pick between 1 and 20.'; end if;
  select * into s from public.gill_store_stock where item = p_item for update;
  if not found then raise exception 'The store doesn''t sell that.'; end if;
  if s.qty < p_qty and p_item in ('bread', 'apples') then perform public.gill_store_restock(); select * into s from public.gill_store_stock where item = p_item for update; end if;   -- the bakery bakes more
  if s.qty < p_qty then raise exception 'Sold out. The farmers will bring more.'; end if;
  v_each := public.gill_px(ceil(s.base * public.gill_store_demand(s.qty, s.target))::int);
  v_cost := v_each * p_qty;
  p := public.game_ensure_player();
  if p.credits < v_cost then raise exception 'Not enough credits.'; end if;
  update public.gill_store_stock set qty = qty - p_qty where item = p_item;
  update public.game_players set credits = credits - v_cost where user_id = p.user_id;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (p.user_id, -v_cost, p.credits - v_cost, 'gill: bought ' || p_qty || ' ' || p_item || ' at Feelz Supermarket');
  return json_build_object('cost', v_cost, 'each', v_each, 'credits', p.credits - v_cost, 'stock', public.gill_store_state());
end $$;

grant execute on function public.gill_store_state() to anon, authenticated;
grant execute on function public.gill_supply_sell(text, int) to authenticated;
grant execute on function public.gill_store_buy(text, int) to authenticated;
