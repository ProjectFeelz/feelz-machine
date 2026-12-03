-- supabase/gill_market.sql
-- G.I.L.L. player market: players sell what they gathered (eggs, milk, wool, honey, fish, crops,
-- materials) to other players for Feelz credits. The game itself never sells these: every listing
-- is a player's. The buyer's credits go straight to the seller, so a sale lands even when the
-- seller is offline. Copy this whole file and run it as one block.

create table if not exists public.gill_market (
  id bigserial primary key,
  seller uuid not null references auth.users(id) on delete cascade,
  seller_name text,
  item text not null check (item ~ '^[a-z_]{2,24}$'),
  qty int not null check (qty between 1 and 99),
  price int not null check (price between 1 and 5000),   -- for the whole lot
  buyer uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  sold_at timestamptz
);
create index if not exists gill_market_open on public.gill_market (item, price) where buyer is null;
create index if not exists gill_market_seller on public.gill_market (seller, created_at);
alter table public.gill_market enable row level security;
drop policy if exists gill_market_read on public.gill_market;
create policy gill_market_read on public.gill_market for select to authenticated using (buyer is null or seller = auth.uid() or buyer = auth.uid());

-- Put a lot up for sale. At most 20 open lots per player.
create or replace function public.gill_market_list(p_item text, p_qty int, p_price int, p_name text) returns bigint
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_id bigint;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_item is null or p_item !~ '^[a-z_]{2,24}$' then raise exception 'That can''t be sold.'; end if;
  if p_qty is null or p_qty < 1 or p_qty > 99 then raise exception 'Pick between 1 and 99.'; end if;
  if p_price is null or p_price < 1 or p_price > 5000 then raise exception 'Pick a price between 1 and 5000.'; end if;
  perform public.game_ensure_player();   -- so the seller's credits have somewhere to land
  if (select count(*) from gill_market where seller = auth.uid() and buyer is null) >= 20 then raise exception 'You have 20 lots up already.'; end if;
  insert into gill_market (seller, seller_name, item, qty, price) values (auth.uid(), left(coalesce(p_name, 'A player'), 24), p_item, p_qty, p_price) returning id into v_id;
  return v_id;
end $$;

-- Buy a lot: the buyer's credits go to the seller.
create or replace function public.gill_market_buy(p_id bigint) returns json
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare l gill_market; b public.game_players; s public.game_players;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into l from gill_market where id = p_id for update;
  if l.id is null or l.buyer is not null then raise exception 'Someone got there first.'; end if;
  if l.seller = auth.uid() then raise exception 'That''s your own lot.'; end if;
  b := public.game_ensure_player();
  if b.credits < l.price then raise exception 'Not enough credits.'; end if;
  update public.game_players set credits = credits - l.price where user_id = b.user_id;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (b.user_id, -l.price, b.credits - l.price, 'gill market: bought ' || l.qty || ' ' || l.item);
  update public.game_players set credits = credits + l.price where user_id = l.seller returning * into s;
  if s.user_id is null then raise exception 'That seller has left the game.'; end if;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (l.seller, l.price, s.credits, 'gill market: sold ' || l.qty || ' ' || l.item);
  update gill_market set buyer = auth.uid(), sold_at = now() where id = p_id;
  return json_build_object('credits', b.credits - l.price, 'item', l.item, 'qty', l.qty);
end $$;

-- Take a lot back off sale (its goods return to the seller's bag in the game).
create or replace function public.gill_market_cancel(p_id bigint) returns json
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare l gill_market;
begin
  delete from gill_market where id = p_id and seller = auth.uid() and buyer is null returning * into l;
  if l.id is null then raise exception 'That lot has gone.'; end if;
  return json_build_object('item', l.item, 'qty', l.qty);
end $$;

revoke all on function public.gill_market_list(text, int, int, text) from public, anon;
revoke all on function public.gill_market_buy(bigint) from public, anon;
revoke all on function public.gill_market_cancel(bigint) from public, anon;
grant execute on function public.gill_market_list(text, int, int, text) to authenticated;
grant execute on function public.gill_market_buy(bigint) to authenticated;
grant execute on function public.gill_market_cancel(bigint) to authenticated;

select 'player market ready' as status;
