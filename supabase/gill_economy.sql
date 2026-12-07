-- GHOST-HOUSE economy: one number sets what everything in the game costs.
-- gill_economy.price_x multiplies every price in the game (materials, cars, homes, land, tune parts, furniture,
-- fuel, food and fares). Change it with:  update public.gill_economy set value = 2 where key = 'price_x';
-- The game reads the same number, so what it shows always matches what the server charges.
-- Also: credit packs bought with real money give double the credits, at the same prices.

create table if not exists public.gill_economy (key text primary key, value numeric not null check (value > 0 and value <= 20));
alter table public.gill_economy enable row level security;
drop policy if exists "economy readable" on public.gill_economy;
create policy "economy readable" on public.gill_economy for select to anon, authenticated using (true);
grant select on public.gill_economy to anon, authenticated;
insert into public.gill_economy (key, value) values ('price_x', 2) on conflict (key) do nothing;

create or replace function public.gill_px(p_base int) returns int language sql stable set search_path = public, pg_temp as $$
  select case when p_base is null then null else round(p_base * coalesce((select value from public.gill_economy where key = 'price_x'), 1))::int end $$;

-- materials (wood, stone, sand, metal, glass)
create or replace function public.gill_price(p_kind text) returns int language sql stable set search_path = public, pg_temp as $$
  select public.gill_px(case p_kind when 'wood' then 20 when 'stone' then 20 when 'sand' then 10 when 'metal' then 40 when 'glass' then 30 else null end) $$;

-- tune parts and furniture
create or replace function public.gill_shop_price(p_item text) returns int language sql stable set search_path = public, pg_temp as $$
  select public.gill_px(case p_item
    when 'glow_purple' then 400 when 'glow_cyan' then 400 when 'glow_red' then 400 when 'glow_green' then 400 when 'glow_white' then 400
    when 'stance_low' then 300 when 'stance_slammed' then 500 when 'stance_high' then 300
    when 'spoiler_lip' then 350 when 'spoiler_wing' then 600 when 'bumper_sport' then 450
    when 'couchset' then 250 when 'doublebed' then 300 when 'bunkbed' then 220 when 'wardrobe' then 180 when 'tvunit' then 200
    when 'fridge' then 220 when 'kitchentable' then 150 when 'desk' then 140 when 'int-kitchen' then 400 when 'int-bathroom' then 380
    when 'int-bookshelf' then 150 when 'int-lamp' then 60 when 'int-plant' then 50 when 'int-rug' then 80 when 'int-pooltable' then 500
    when 'int-arcade' then 450 when 'int-djbooth' then 600 when 'int-studiodesk' then 650
    else null end) $$;

-- cars
create or replace function public.gill_buy_car(p_kind text, p_paint text)
returns json language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_price int; p public.game_players;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  v_price := public.gill_px(case p_kind when 'v-scooter' then 1500 when 'v-bakkie' then 4500 when 'v-citi' then 2500 when 'v-jetta' then 3000 when 'v-polo' then 3500 when 'v-corolla' then 3500
    when 'v-golf' then 4000 when 'v-kombi' then 5000 when 'v-quantum' then 6000 else null end);
  if v_price is null then raise exception 'That car is not for sale.'; end if;
  if p_paint is null or p_paint !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Pick a paint.'; end if;
  p := public.game_ensure_player();
  if p.credits < v_price then raise exception 'Not enough credits.'; end if;
  update public.game_players set credits = credits - v_price where user_id = p.user_id;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (p.user_id, -v_price, p.credits - v_price, 'gill: bought a car (' || p_kind || ')');
  insert into public.gill_cars (user_id, kind, paint, price) values (p.user_id, p_kind, lower(p_paint), v_price);
  return json_build_object('credits', p.credits - v_price);
end $function$;

-- homes in the classic city
create or replace function public.gill_buy_home(p_home text, p_kind text)
returns json language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_price int; p public.game_players;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  v_price := public.gill_px(case p_kind when 'rdp' then 1200 when 'matchbox' then 1500 when 'tuscan' then 6000 else null end);
  if v_price is null then raise exception 'That house is not for sale.'; end if;
  if p_home is null or p_home !~ '^city:q[0-9]{2}:[0-9]{1,4}$' then raise exception 'That house is not for sale.'; end if;
  p := public.game_ensure_player();
  if p.credits < v_price then raise exception 'Not enough credits.'; end if;
  update public.game_players set credits = credits - v_price where user_id = p.user_id;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (p.user_id, -v_price, p.credits - v_price, 'gill: bought a ' || p_kind || ' house');
  insert into public.gill_homes (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  update public.gill_homes set home_id = p_home, kind = p_kind, price = v_price, bought_at = now() where user_id = auth.uid();
  return public.gill_home();
end $function$;

-- fuel, food, seeds and fares
create or replace function public.gill_street_buy(p_item text, p_qty integer)
returns json language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_each int; v_cost int; p public.game_players;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_qty is null or p_qty < 1 or p_qty > 10 then raise exception 'Pick between 1 and 10.'; end if;
  v_each := public.gill_px(case p_item when 'fuel' then 12 when 'vetkoek' then 15 when 'mango' then 10 when 'cooldrink' then 12
    when 'treat' then 25 when 'seeds' then 20 when 'bus' then 25 when 'taxi' then 60 when 'train' then 35 else null end);
  if v_each is null then raise exception 'That is not for sale.'; end if;
  v_cost := v_each * p_qty;
  p := public.game_ensure_player();
  if p.credits < v_cost then raise exception 'Not enough credits.'; end if;
  update public.game_players set credits = credits - v_cost where user_id = p.user_id;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (p.user_id, -v_cost, p.credits - v_cost, 'gill: bought ' || p_item || ' x' || p_qty);
  return json_build_object('credits', p.credits - v_cost);
end $function$;

-- homes and land in the map's towns: the price comes with the map, inside these limits (scaled the same way)
create or replace function public.gill_buy_property(p_id text, p_kind text default null, p_town text default null, p_address text default null, p_price integer default null, p_type text default null)
returns json language plpgsql security definer set search_path = public, pg_temp as $function$
declare r public.gill_property; p public.game_players;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_id is null or p_id !~ '^[A-Z]{2}-([0-9]{4}|[LF][0-9]{3})$' then raise exception 'That is not for sale.'; end if;
  select * into r from public.gill_property where id = p_id for update;
  if not found then
    if p_kind not in ('home','build','farm') or p_price is null or p_address is null or length(p_address) > 120
       or (p_kind = 'home' and (p_price < public.gill_px(1000) or p_price > public.gill_px(4000)))
       or (p_kind = 'build' and (p_price < public.gill_px(500) or p_price > public.gill_px(2500)))
       or (p_kind = 'farm' and (p_price < public.gill_px(300) or p_price > public.gill_px(900)))
       or ((p_kind = 'home') <> (p_id ~ '-[0-9]{4}$')) then
      raise exception 'That is not for sale.';
    end if;
    insert into public.gill_property (id, kind, town, address, price, type) values (p_id, p_kind, coalesce(p_town, ''), p_address, p_price, p_type) on conflict (id) do nothing;
    select * into r from public.gill_property where id = p_id for update;
  elsif r.owner is null and p_price is not null and p_price between public.gill_px(300) and public.gill_px(4000) then
    -- back on the market (its owner moved): sold at today's price
    update public.gill_property set price = p_price where id = r.id returning * into r;
  end if;
  if r.owner is not null then
    if r.owner = auth.uid() then raise exception 'You already own it.'; end if;
    raise exception 'Someone has already bought it.';
  end if;
  p := public.game_ensure_player();
  if p.credits < r.price then raise exception 'Not enough credits.'; end if;
  update public.game_players set credits = credits - r.price where user_id = p.user_id;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (p.user_id, -r.price, p.credits - r.price, 'gill: bought ' || r.address);
  if r.kind = 'home' then
    update public.gill_property set owner = null, bought_at = null where owner = auth.uid() and kind = 'home';
    insert into public.gill_homes (user_id) values (auth.uid()) on conflict (user_id) do nothing;
    update public.gill_homes set home_id = r.id, kind = r.type, price = r.price, bought_at = now() where user_id = auth.uid();
  end if;
  update public.gill_property set owner = auth.uid(), bought_at = now() where id = r.id;
  return public.gill_my_property();
end $function$;

-- credit packs: double the credits, same prices
update public.gill_credit_packs set credits = case id when 'pack_s' then 2000 when 'pack_m' then 7000 when 'pack_l' then 16000 when 'pack_xl' then 40000 else credits end;
