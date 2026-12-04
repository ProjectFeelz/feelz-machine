-- G.I.L.L.: fares for the bus, taxi and train, and two new jobs that pay: bus driver and taxi driver.
-- Paste this whole file into Supabase > SQL Editor (project feelz-machine) and press Run.
create or replace function public.gill_street_buy(p_item text, p_qty integer)
 returns json language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_each int; v_cost int; p public.game_players;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_qty is null or p_qty < 1 or p_qty > 10 then raise exception 'Pick between 1 and 10.'; end if;
  v_each := case p_item when 'fuel' then 12 when 'vetkoek' then 15 when 'mango' then 10 when 'cooldrink' then 12
    when 'treat' then 25 when 'seeds' then 20 when 'bus' then 25 when 'taxi' then 60 when 'train' then 35 else null end;
  if v_each is null then raise exception 'That is not for sale.'; end if;
  v_cost := v_each * p_qty;
  p := public.game_ensure_player();
  if p.credits < v_cost then raise exception 'Not enough credits.'; end if;
  update public.game_players set credits = credits - v_cost where user_id = p.user_id;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (p.user_id, -v_cost, p.credits - v_cost, 'gill: bought ' || p_item || ' x' || p_qty);
  return json_build_object('credits', p.credits - v_cost);
end $function$;

create or replace function public.gill_job_pay(p_job text)
 returns json language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_pay int; p public.game_players; v_last timestamptz; v_today int;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  v_pay := case p_job when 'till' then 30 when 'taxi' then 45 when 'food' then 35 when 'build' then 40 when 'farm' then 35 when 'petsit' then 25
    when 'bus' then 50 when 'haul' then 45 else null end;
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
end $function$;
