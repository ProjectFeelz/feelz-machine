-- GHOST-HOUSE: the tune shop (underglow, stance, spoilers, bumpers) and the furniture shop, paid in credits,
-- and your home's furniture layout kept on your account.
create table if not exists public.gill_owned (
  user_id uuid not null default auth.uid(),
  item text not null check (char_length(item) between 1 and 40),
  qty int not null default 1 check (qty >= 0 and qty <= 999),
  primary key (user_id, item)
);
alter table public.gill_owned enable row level security;
drop policy if exists "own items read" on public.gill_owned;
create policy "own items read" on public.gill_owned for select to authenticated using (user_id = auth.uid());

create table if not exists public.gill_interiors (
  user_id uuid not null default auth.uid(),
  house_id text not null check (char_length(house_id) between 1 and 60),
  layout jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, house_id)
);
alter table public.gill_interiors enable row level security;
drop policy if exists "own interiors" on public.gill_interiors;
create policy "own interiors" on public.gill_interiors for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
-- a friend you let in sees your furniture as you set it
drop policy if exists "interiors readable" on public.gill_interiors;
create policy "interiors readable" on public.gill_interiors for select to authenticated using (true);
grant select, insert, update, delete on public.gill_interiors to authenticated;
grant select on public.gill_owned to authenticated;

create or replace function public.gill_shop_price(p_item text) returns int language sql immutable as $$
  select case p_item
    when 'glow_purple' then 400 when 'glow_cyan' then 400 when 'glow_red' then 400 when 'glow_green' then 400 when 'glow_white' then 400
    when 'stance_low' then 300 when 'stance_slammed' then 500 when 'stance_high' then 300
    when 'spoiler_lip' then 350 when 'spoiler_wing' then 600 when 'bumper_sport' then 450
    when 'couchset' then 250 when 'doublebed' then 300 when 'bunkbed' then 220 when 'wardrobe' then 180 when 'tvunit' then 200
    when 'fridge' then 220 when 'kitchentable' then 150 when 'desk' then 140 when 'int-kitchen' then 400 when 'int-bathroom' then 380
    when 'int-bookshelf' then 150 when 'int-lamp' then 60 when 'int-plant' then 50 when 'int-rug' then 80 when 'int-pooltable' then 500
    when 'int-arcade' then 450 when 'int-djbooth' then 600 when 'int-studiodesk' then 650
    else null end $$;

create or replace function public.gill_shop_buy(p_item text)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare v_cost int; p public.game_players; v_owned json;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  v_cost := public.gill_shop_price(p_item);
  if v_cost is null then raise exception 'That is not for sale.'; end if;
  p := public.game_ensure_player();
  if p.credits < v_cost then raise exception 'Not enough credits.'; end if;
  update public.game_players set credits = credits - v_cost where user_id = p.user_id;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (p.user_id, -v_cost, p.credits - v_cost, 'gill: bought ' || p_item);
  insert into public.gill_owned (user_id, item, qty) values (p.user_id, p_item, 1)
    on conflict (user_id, item) do update set qty = public.gill_owned.qty + 1;
  select coalesce(json_object_agg(item, qty), '{}'::json) into v_owned from public.gill_owned where user_id = p.user_id;
  return json_build_object('credits', p.credits - v_cost, 'owned', v_owned);
end $$;
grant execute on function public.gill_shop_buy(text) to authenticated;

create or replace function public.gill_my_owned()
returns json language sql security definer set search_path = public, pg_temp as $$
  select coalesce(json_object_agg(item, qty), '{}'::json) from public.gill_owned where user_id = auth.uid() $$;
grant execute on function public.gill_my_owned() to authenticated;
