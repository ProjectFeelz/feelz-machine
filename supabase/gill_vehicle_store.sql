-- supabase/gill_vehicle_store.sql
-- G.I.L.L. vehicle store: cars bought with Feelz credits, kept in a garage on the player's account.
-- Prices are set here, never by the game. Open this file and copy it from here, then run it as one block.

create table if not exists public.gill_cars (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  paint text not null check (paint ~ '^#[0-9a-fA-F]{6}$'),
  price int not null,
  bought_at timestamptz not null default now()
);
create index if not exists gill_cars_user on public.gill_cars (user_id, bought_at);
alter table public.gill_cars enable row level security;
drop policy if exists gill_cars_own on public.gill_cars;
create policy gill_cars_own on public.gill_cars for select to authenticated using (user_id = auth.uid());

-- Buy a car: Scooter 1500, Citi 2500, Jetta 3000, Polo 3500, Corolla 3500, Golf 4000, Bakkie 4500, Kombi 5000, Quantum 6000.
create or replace function public.gill_buy_car(p_kind text, p_paint text) returns json
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_price int; p public.game_players;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  v_price := case p_kind when 'v-scooter' then 1500 when 'v-bakkie' then 4500 when 'v-citi' then 2500 when 'v-jetta' then 3000 when 'v-polo' then 3500 when 'v-corolla' then 3500
    when 'v-golf' then 4000 when 'v-kombi' then 5000 when 'v-quantum' then 6000 else null end;
  if v_price is null then raise exception 'That car is not for sale.'; end if;
  if p_paint is null or p_paint !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Pick a paint.'; end if;
  p := public.game_ensure_player();
  if p.credits < v_price then raise exception 'Not enough credits.'; end if;
  update public.game_players set credits = credits - v_price where user_id = p.user_id;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (p.user_id, -v_price, p.credits - v_price, 'gill: bought a car (' || p_kind || ')');
  insert into public.gill_cars (user_id, kind, paint, price) values (p.user_id, p_kind, lower(p_paint), v_price);
  return json_build_object('credits', p.credits - v_price);
end $$;

revoke all on function public.gill_buy_car(text, text) from public, anon;
grant execute on function public.gill_buy_car(text, text) to authenticated;

select 'vehicle store ready' as status;
