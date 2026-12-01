-- supabase/gill_part3_bounties.sql
-- G.I.L.L. part 3 of 3: Bounties, and who may call each function.
-- Run the parts in order. Click in the editor, press Ctrl+A, then Run, so the whole file runs.

-- A theft puts a bounty on the thief: 500, plus 250 for each theft before (up to 10).
create or replace function public.gill_bounty_open(p_owner uuid, p_what text) returns json
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_dem int; v_reward int; v_id bigint;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_owner is null or p_owner = auth.uid() then raise exception 'That is yours.'; end if;
  v_dem := (select count(*) from public.gill_bounties g where g.thief = auth.uid());
  v_reward := 500 + 250 * least(v_dem, 10);
  v_id := nextval(pg_get_serial_sequence('public.gill_bounties', 'id'));
  insert into public.gill_bounties (id, thief, owner, what, reward) values (v_id, auth.uid(), p_owner, left(coalesce(p_what, 'horse'), 40), v_reward);
  return json_build_object('id', v_id, 'reward', v_reward, 'demerits', v_dem + 1);
end $$;

-- Caught: the thief's own game pays the bounty, from their credits, to whoever took them down.
create or replace function public.gill_bounty_settle(p_id bigint, p_by uuid) returns json
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare b public.gill_bounties; p public.game_players; v_amt int; v_cb int;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  perform 1 from public.gill_bounties g where g.id = p_id for update;
  b := (select g from public.gill_bounties g where g.id = p_id);
  if b.id is null or b.thief <> auth.uid() or b.status <> 'open' then raise exception 'No open bounty.'; end if;
  if p_by is null or p_by = b.thief then raise exception 'Someone else has to catch you.'; end if;
  p := public.game_ensure_player();
  v_amt := least(b.reward, greatest(p.credits, 0));
  update public.game_players set credits = credits - v_amt where user_id = b.thief;
  insert into public.game_credit_log (user_id, change, balance_after, reason) values (b.thief, -v_amt, p.credits - v_amt, 'gill: bounty paid');
  update public.game_players set credits = credits + v_amt where user_id = p_by;
  v_cb := (select gp.credits from public.game_players gp where gp.user_id = p_by);
  if v_cb is not null then insert into public.game_credit_log (user_id, change, balance_after, reason) values (p_by, v_amt, v_cb, 'gill: bounty claimed'); end if;
  update public.gill_bounties set status = 'claimed', claimed_by = p_by, paid = v_amt, settled_at = now() where id = b.id;
  return json_build_object('paid', v_amt);
end $$;

revoke all on function public.gill_home() from public, anon;
revoke all on function public.gill_buy_home(text, text) from public, anon;
revoke all on function public.gill_job_pay(text) from public, anon;
revoke all on function public.gill_bounty_open(uuid, text) from public, anon;
revoke all on function public.gill_bounty_settle(bigint, uuid) from public, anon;
grant execute on function public.gill_home() to authenticated;
grant execute on function public.gill_buy_home(text, text) to authenticated;
grant execute on function public.gill_job_pay(text) to authenticated;
grant execute on function public.gill_bounty_open(uuid, text) to authenticated;
grant execute on function public.gill_bounty_settle(bigint, uuid) to authenticated;
