-- G.I.L.L. bank: an account and a savings pot for every player, used from the ATMs in the game.
--  * Wallet: the credits you carry (game_players.credits, as before).
--  * Bank: safe in the bank. Putting money in is free; taking it out at an ATM costs a 2 credit fee.
--  * Savings: earns 1% interest a day, worked out on whole days since it was last paid.
-- Every move is written to game_credit_log when the wallet changes, and to gill_bank_log always.
-- Safe to run twice.

create table if not exists public.gill_bank (
  user_id uuid primary key references auth.users(id) on delete cascade,
  bank integer not null default 0 check (bank >= 0),
  savings integer not null default 0 check (savings >= 0),
  interest_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create table if not exists public.gill_bank_log (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,          -- deposit, withdraw, save, unsave, interest
  amount integer not null,
  fee integer not null default 0,
  wallet_after integer, bank_after integer, savings_after integer,
  created_at timestamptz not null default now()
);
create index if not exists gill_bank_log_user on public.gill_bank_log (user_id, created_at desc);
alter table public.gill_bank enable row level security;
alter table public.gill_bank_log enable row level security;
drop policy if exists gill_bank_own on public.gill_bank;
create policy gill_bank_own on public.gill_bank for select using (user_id = auth.uid());
drop policy if exists gill_bank_log_own on public.gill_bank_log;
create policy gill_bank_log_own on public.gill_bank_log for select using (user_id = auth.uid());

-- the account as it stands, with any interest due paid in first
create or replace function public.gill_bank_state() returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.game_players; b public.gill_bank; days int; paid int := 0; i int;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  p := public.game_ensure_player();
  insert into public.gill_bank (user_id) values (p.user_id) on conflict (user_id) do nothing;
  select * into b from public.gill_bank where user_id = p.user_id for update;
  days := floor(extract(epoch from (now() - b.interest_at)) / 86400)::int;
  if days > 0 then
    for i in 1 .. least(days, 365) loop paid := paid + floor((b.savings + paid) * 0.01)::int; end loop;
    update public.gill_bank set savings = savings + paid, interest_at = interest_at + make_interval(days => days) where user_id = p.user_id returning * into b;
    if paid > 0 then insert into public.gill_bank_log (user_id, kind, amount, wallet_after, bank_after, savings_after) values (p.user_id, 'interest', paid, p.credits, b.bank, b.savings); end if;
  end if;
  return json_build_object('credits', p.credits, 'bank', b.bank, 'savings', b.savings, 'rate', 1, 'fee', 2, 'paid', paid, 'days', days,
    'log', coalesce((select json_agg(json_build_object('kind', l.kind, 'amount', l.amount, 'fee', l.fee, 'at', l.created_at) order by l.created_at desc)
                     from (select * from public.gill_bank_log where user_id = p.user_id order by created_at desc limit 8) l), '[]'::json));
end $$;

-- move money: deposit (wallet to bank), withdraw (bank to wallet, 2 fee), save (bank to savings), unsave (savings to bank)
create or replace function public.gill_bank_move(p_kind text, p_amount integer) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.game_players; b public.gill_bank; fee int := 0;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_amount is null or p_amount < 1 or p_amount > 1000000 then raise exception 'Pick an amount.'; end if;
  perform public.gill_bank_state();   -- interest first
  select * into p from public.game_players where user_id = auth.uid() for update;
  select * into b from public.gill_bank where user_id = auth.uid() for update;
  if p_kind = 'deposit' then
    if p.credits < p_amount then raise exception 'Not enough in your wallet.'; end if;
    update public.game_players set credits = credits - p_amount where user_id = p.user_id;
    update public.gill_bank set bank = bank + p_amount where user_id = p.user_id;
    insert into public.game_credit_log (user_id, change, balance_after, reason) values (p.user_id, -p_amount, p.credits - p_amount, 'gill: bank deposit');
  elsif p_kind = 'withdraw' then
    fee := 2;
    if b.bank < p_amount + fee then raise exception 'Not enough in the bank.'; end if;
    update public.gill_bank set bank = bank - p_amount - fee where user_id = p.user_id;
    update public.game_players set credits = credits + p_amount where user_id = p.user_id;
    insert into public.game_credit_log (user_id, change, balance_after, reason) values (p.user_id, p_amount, p.credits + p_amount, 'gill: bank withdrawal');
  elsif p_kind = 'save' then
    if b.bank < p_amount then raise exception 'Not enough in the bank.'; end if;
    update public.gill_bank set bank = bank - p_amount, savings = savings + p_amount where user_id = p.user_id;
  elsif p_kind = 'unsave' then
    if b.savings < p_amount then raise exception 'Not enough in savings.'; end if;
    update public.gill_bank set bank = bank + p_amount, savings = savings - p_amount where user_id = p.user_id;
  else raise exception 'Unknown move.'; end if;
  select * into p from public.game_players where user_id = auth.uid();
  select * into b from public.gill_bank where user_id = auth.uid();
  insert into public.gill_bank_log (user_id, kind, amount, fee, wallet_after, bank_after, savings_after) values (p.user_id, p_kind, p_amount, fee, p.credits, b.bank, b.savings);
  return public.gill_bank_state();
end $$;

revoke all on function public.gill_bank_state(), public.gill_bank_move(text, integer) from public, anon;
grant execute on function public.gill_bank_state(), public.gill_bank_move(text, integer) to authenticated;
