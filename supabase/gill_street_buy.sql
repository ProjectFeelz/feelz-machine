-- supabase/gill_street_buy.sql
-- G.I.L.L. street buys: fuel at the pumps and food, treats and seeds at the stalls, paid with Feelz credits.
-- Prices are set here, never by the game. Copy this whole file and run it as one block.

-- Fuel 12 a tenth of a tank, vetkoek 15, mango 10, cooldrink 12, pet treat 25, seeds 20.
create or replace function public.gill_street_buy(p_item text, p_qty int) returns json
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_each int; v_cost int; p public.game_players;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_qty is null or p_qty < 1 or p_qty > 10 then raise exception 'Pick between 1 and 10.'; end if;
  v_each := case p_item when 'fuel' then 12 when 'vetkoek' then 15 when 'mango' then 10 when 'cooldrink' then 12
    when 'treat' then 25 when 'seeds' then 20 else null end;
  if v_each is null then raise exception 'That is not for sale.'; end if;
  v_cost := v_each * p_qty;
  p := public.game_ensure_player();
  if p.credits < v_cost then raise exception 'Not enough credits.'; end if;
  update public.game_players set credits = credits - v_cost where user_id = p.user_id;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (p.user_id, -v_cost, p.credits - v_cost, 'gill: bought ' || p_item || ' x' || p_qty);
  return json_build_object('credits', p.credits - v_cost);
end $$;

revoke all on function public.gill_street_buy(text, int) from public, anon;
grant execute on function public.gill_street_buy(text, int) to authenticated;

select 'street buys ready' as status;
