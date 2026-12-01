-- supabase/gill_part2_houses_and_jobs.sql
-- G.I.L.L. part 2 of 3: gill_buy_home and gill_job_pay.
-- Run the parts in order. Click in the editor, press Ctrl+A, then Run, so the whole file runs.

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
