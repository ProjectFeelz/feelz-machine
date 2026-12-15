-- supabase/gill_store.sql: Feelz Supermarket in G.I.L.L. (the shelves, the tills and the window at every spaza).
-- Signed in, the store spends and pays the player's Feelz credits, the same money shown in the BAG.
-- The server sets every price. Stock is shared by everyone: buying takes from the shelf, selling farm produce
-- back fills it, and the price moves with how full the shelf is. Selling pays at most 400 credits a day.

create table if not exists public.gill_store_items (
  item text primary key, name text not null, base int not null, heal int not null default 0, sells boolean not null default false);
create table if not exists public.gill_store_stock (
  item text primary key references public.gill_store_items(item) on delete cascade, qty int not null default 100, target int not null default 200);
alter table public.gill_store_items enable row level security;
alter table public.gill_store_stock enable row level security;
drop policy if exists "store items readable" on public.gill_store_items;
create policy "store items readable" on public.gill_store_items for select using (true);
drop policy if exists "store stock readable" on public.gill_store_stock;
create policy "store stock readable" on public.gill_store_stock for select using (true);

insert into public.gill_store_items (item, name, base, heal, sells) values
  ('maize', 'Maize', 12, 1, true),
  ('pumpkin', 'Pumpkin', 18, 2, true),
  ('carrot', 'Carrots', 8, 1, true),
  ('eggs', 'Eggs', 6, 1, true),
  ('milk', 'Milk', 15, 1, true),
  ('wool', 'Wool', 20, 0, true),
  ('bread', 'Bread', 14, 2, false),
  ('apples', 'Apples', 9, 1, true),
  ('cola', 'Cola', 10, 1, false),
  ('orange_soda', 'Orange soda', 10, 1, false),
  ('cream_soda', 'Cream soda', 10, 1, false),
  ('water', 'Water', 6, 1, false),
  ('juice', 'Fruit juice', 12, 1, false),
  ('iced_tea', 'Iced tea', 11, 1, false),
  ('amasi', 'Amasi', 14, 1, false),
  ('sports_blue', 'Sports drink, blue', 14, 2, false),
  ('sports_red', 'Sports drink, red', 14, 2, false),
  ('energy', 'Energy drink', 16, 1, false),
  ('protein', 'Protein shake', 22, 2, false),
  ('sport_bar', 'Energy bar', 12, 1, false),
  ('chips', 'Chips', 9, 1, false),
  ('choc', 'Chocolate bar', 8, 1, false),
  ('biscuits', 'Biscuits', 10, 1, false),
  ('popcorn', 'Popcorn', 9, 1, false),
  ('peanuts', 'Peanuts', 7, 1, false),
  ('sweets', 'Sweets', 4, 1, false),
  ('biltong', 'Biltong', 25, 2, false),
  ('maize_meal', 'Maize meal', 30, 0, false),
  ('rice', 'Rice', 26, 0, false),
  ('beans', 'Baked beans', 12, 2, false),
  ('oil', 'Cooking oil', 28, 0, false),
  ('sugar', 'Sugar', 22, 0, false),
  ('tea', 'Tea', 15, 0, false),
  ('pasta', 'Pasta', 18, 0, false),
  ('soup', 'Soup', 13, 2, false),
  ('vetkoek', 'Vetkoek', 6, 1, false),
  ('pie', 'Pie', 18, 2, false),
  ('muffin', 'Muffin', 12, 1, false),
  ('rusks', 'Rusks', 20, 1, false),
  ('cheese', 'Cheese', 20, 1, false),
  ('yoghurt', 'Yoghurt', 11, 1, false),
  ('butter', 'Butter', 19, 0, false),
  ('bananas', 'Bananas', 10, 1, true),
  ('oranges', 'Oranges', 11, 1, true),
  ('tomatoes', 'Tomatoes', 12, 1, true),
  ('potatoes', 'Potatoes', 15, 1, true),
  ('onions', 'Onions', 9, 0, true),
  ('cabbage', 'Cabbage', 10, 1, true),
  ('wheat', 'Wheat', 9, 0, true),
  ('sunflower', 'Sunflower heads', 8, 0, true)
on conflict (item) do update set name = excluded.name, base = excluded.base, heal = excluded.heal, sells = excluded.sells;
insert into public.gill_store_stock (item) select item from public.gill_store_items on conflict (item) do nothing;

-- the shelves fill back up on their own, a little every hour the store is visited
create or replace function public.gill_store_restock()
returns void language sql security definer set search_path to 'public', 'pg_temp' as $$
  update public.gill_store_stock set qty = least(target, qty + 10) where qty < target;
$$;

-- what the shelves hold now, and the price of each (dearer when the shelf is low, cheaper when it is full)
create or replace function public.gill_store_list()
returns json language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select coalesce(json_agg(json_build_object('item', i.item, 'name', i.name, 'qty', s.qty, 'target', s.target, 'heal', i.heal,
    'demand', round((s.target::numeric / greatest(s.qty, 20)), 2),
    'buy', greatest(1, round(i.base * least(1.6, greatest(0.8, s.target::numeric / greatest(s.qty, 20) * 0.5 + 0.5))))::int,
    'pays', case when i.sells then greatest(1, floor(i.base * 0.6))::int else 0 end) order by i.item), '[]'::json)
  from public.gill_store_items i join public.gill_store_stock s on s.item = i.item;
$$;

create or replace function public.gill_store_state()
returns json language sql stable security definer set search_path to 'public', 'pg_temp' as $$ select public.gill_store_list(); $$;

create or replace function public.gill_store_buy(p_item text, p_qty int)
returns json language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare p public.game_players; v_each int; v_cost int; v_qty int;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_qty is null or p_qty < 1 or p_qty > 10 then raise exception 'Pick between 1 and 10.'; end if;
  select s.qty into v_qty from public.gill_store_stock s where s.item = p_item for update;
  if not found then raise exception 'That is not for sale.'; end if;
  if random() < 0.05 then perform public.gill_store_restock(); select s.qty into v_qty from public.gill_store_stock s where s.item = p_item; end if;
  if v_qty < p_qty then raise exception 'The shelf is empty. Try again later.'; end if;
  select (x->>'buy')::int into v_each from json_array_elements(public.gill_store_list()) x where x->>'item' = p_item;
  v_cost := v_each * p_qty;
  p := public.game_ensure_player();
  if p.credits < v_cost then raise exception 'Not enough credits.'; end if;
  update public.game_players set credits = credits - v_cost where user_id = p.user_id;
  update public.gill_store_stock set qty = qty - p_qty where item = p_item;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (p.user_id, -v_cost, p.credits - v_cost, 'gill: store bought ' || p_item || ' x' || p_qty);
  return json_build_object('credits', p.credits - v_cost, 'stock', public.gill_store_list());
end $$;

create or replace function public.gill_supply_sell(p_item text, p_qty int)
returns json language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare p public.game_players; v_each int; v_paid int; v_today int;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_qty is null or p_qty < 1 or p_qty > 10 then raise exception 'Pick between 1 and 10.'; end if;
  select floor(i.base * 0.6)::int into v_each from public.gill_store_items i where i.item = p_item and i.sells;
  if v_each is null then raise exception 'The store does not buy that.'; end if;
  p := public.game_ensure_player();
  select coalesce(sum(change), 0) into v_today from public.game_credit_log
    where user_id = p.user_id and reason like 'gill: store sold %' and created_at > now() - interval '1 day';
  v_paid := least(v_each * p_qty, greatest(0, 400 - v_today));
  if v_paid <= 0 then raise exception 'The store has bought all it can from you today. Come back tomorrow.'; end if;
  update public.game_players set credits = credits + v_paid where user_id = p.user_id;
  update public.gill_store_stock set qty = least(qty + p_qty, target * 2) where item = p_item;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (p.user_id, v_paid, p.credits + v_paid, 'gill: store sold ' || p_item || ' x' || p_qty);
  return json_build_object('credits', p.credits + v_paid, 'paid', v_paid, 'stock', public.gill_store_list());
end $$;

revoke all on function public.gill_store_list() from public, anon;
revoke all on function public.gill_store_buy(text, int) from public, anon;
revoke all on function public.gill_supply_sell(text, int) from public, anon;
revoke all on function public.gill_store_restock() from public, anon, authenticated;
grant execute on function public.gill_store_state() to anon, authenticated;
grant execute on function public.gill_store_list() to authenticated;
grant execute on function public.gill_store_buy(text, int) to authenticated;
grant execute on function public.gill_supply_sell(text, int) to authenticated;
