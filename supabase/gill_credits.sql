-- GHOST-HOUSE: credit packs bought with real money.
-- Rand through Paystack (South Africa), US dollars through PayPal (everywhere else).
-- Prices live in gill_credit_packs: change a row there to change a price. The game only shows them.
-- Credits are only ever added by gill_credit_settle, which only the server (service_role) may call,
-- and only after the payment provider itself confirms the exact amount was paid.

create table if not exists public.gill_credit_packs (
  id text primary key check (char_length(id) between 1 and 20),
  name text not null,
  credits int not null check (credits > 0),
  zar_cents int not null check (zar_cents > 0),
  usd_cents int not null check (usd_cents > 0),
  sort int not null default 0,
  active boolean not null default true
);
alter table public.gill_credit_packs enable row level security;
drop policy if exists "packs readable" on public.gill_credit_packs;
create policy "packs readable" on public.gill_credit_packs for select to anon, authenticated using (active);
grant select on public.gill_credit_packs to anon, authenticated;

insert into public.gill_credit_packs (id, name, credits, zar_cents, usd_cents, sort) values
  ('pack_s',  'Pocket',  1000,  1999,  99, 1),
  ('pack_m',  'Wallet',  3500,  4999, 299, 2),
  ('pack_l',  'Stack',   8000,  9999, 599, 3),
  ('pack_xl', 'Vault',  20000, 19999, 1199, 4)
on conflict (id) do nothing;

create table if not exists public.gill_credit_orders (
  reference text primary key,
  user_id uuid not null,
  pack_id text not null references public.gill_credit_packs(id),
  provider text not null check (provider in ('paystack', 'paypal')),
  amount_minor int not null,
  currency text not null check (currency in ('ZAR', 'USD')),
  credits int not null,
  status text not null default 'pending' check (status in ('pending', 'paid', 'mismatch', 'abandoned')),
  provider_ref text,
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
create index if not exists gill_credit_orders_user on public.gill_credit_orders (user_id, created_at desc);
alter table public.gill_credit_orders enable row level security;
drop policy if exists "own credit orders" on public.gill_credit_orders;
create policy "own credit orders" on public.gill_credit_orders for select to authenticated using (user_id = auth.uid());
grant select on public.gill_credit_orders to authenticated;

-- Marks an order paid and adds its credits, once. Safe to call again for the same reference:
-- the second call finds it already paid and adds nothing.
create or replace function public.gill_credit_settle(p_ref text, p_amount_minor int, p_currency text, p_provider_ref text)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.gill_credit_orders; v_bal int;
begin
  select * into o from public.gill_credit_orders where reference = p_ref for update;
  if not found then return json_build_object('ok', false, 'note', 'no_order'); end if;
  if o.status = 'paid' then return json_build_object('ok', true, 'note', 'already', 'credits', o.credits); end if;
  if p_amount_minor is distinct from o.amount_minor or upper(p_currency) is distinct from o.currency then
    update public.gill_credit_orders set status = 'mismatch', provider_ref = p_provider_ref, settled_at = now() where reference = p_ref;
    return json_build_object('ok', false, 'note', 'mismatch');
  end if;
  if not exists (select 1 from public.game_players where user_id = o.user_id) then
    insert into public.game_players (user_id, player_name)
      values (o.user_id, 'Koda' || floor(100000 + random() * 899999)::int::text)
      on conflict (user_id) do nothing;
  end if;
  update public.game_players set credits = credits + o.credits where user_id = o.user_id returning credits into v_bal;
  insert into public.game_credit_log (user_id, change, balance_after, reason)
    values (o.user_id, o.credits, v_bal, 'gill: bought ' || o.pack_id || ' via ' || o.provider || ' ' || p_ref);
  update public.gill_credit_orders set status = 'paid', provider_ref = p_provider_ref, settled_at = now() where reference = p_ref;
  return json_build_object('ok', true, 'note', 'paid', 'credits', o.credits, 'balance', v_bal);
end $$;
revoke all on function public.gill_credit_settle(text, int, text, text) from public, anon, authenticated;
grant execute on function public.gill_credit_settle(text, int, text, text) to service_role;
