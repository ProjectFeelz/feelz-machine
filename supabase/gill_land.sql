-- supabase/gill_land.sql
-- G.I.L.L. land you own in the shared city: open country plots and bunkers for sale, what you build on your land
-- kept on the server and seen by everyone in free roam, a name sign and emblem at your gate, and a guest list for
-- who may go inside your home or bunker. Safe to run more than once.

-- 1. property: two more kinds (open land, bunkers) and each plot's lines on the map
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.gill_property'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%kind%' loop
    execute format('alter table public.gill_property drop constraint %I', c);
  end loop;
end $$;
alter table public.gill_property add constraint gill_property_kind_check check (kind in ('home', 'build', 'farm', 'land', 'bunker'));
alter table public.gill_property add column if not exists x0 real, add column if not exists z0 real, add column if not exists x1 real, add column if not exists z1 real;

-- 2. your card: the name and emblem on your gate sign and on the map
create table if not exists public.gill_cards (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 24 and name ~ '^[A-Za-z0-9 ._''-]+$'),
  emblem text not null default 'star' check (emblem in ('star', 'crown', 'bolt', 'heart', 'leaf', 'sun', 'moon', 'diamond', 'wave', 'peak', 'flame', 'note')),
  colour text not null default '#ffd27a' check (colour ~ '^#[0-9a-fA-F]{6}$'),
  updated_at timestamptz not null default now()
);
create unique index if not exists gill_cards_name_uq on public.gill_cards (lower(name));
alter table public.gill_cards enable row level security;
drop policy if exists "cards readable" on public.gill_cards;
create policy "cards readable" on public.gill_cards for select to anon, authenticated using (true);
drop policy if exists "own card" on public.gill_cards;
create policy "own card" on public.gill_cards for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 3. guests: who may go inside your home or bunker (everyone else sees it from the street)
create table if not exists public.gill_guests (
  owner uuid not null references auth.users(id) on delete cascade,
  guest uuid not null references auth.users(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (owner, guest),
  check (owner <> guest)
);
alter table public.gill_guests enable row level security;
drop policy if exists "guests seen by both" on public.gill_guests;
create policy "guests seen by both" on public.gill_guests for select to authenticated using (owner = (select auth.uid()) or guest = (select auth.uid()));
drop policy if exists "owner removes guests" on public.gill_guests;
create policy "owner removes guests" on public.gill_guests for delete to authenticated using (owner = (select auth.uid()));

-- add a guest by the name on their card
create or replace function public.gill_guest_add(p_name text)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare g uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select user_id into g from public.gill_cards where lower(name) = lower(trim(p_name));
  if g is null then raise exception 'No one goes by that name yet.'; end if;
  if g = auth.uid() then raise exception 'That is you.'; end if;
  if (select count(*) from public.gill_guests where owner = auth.uid()) >= 50 then raise exception 'Your guest list is full.'; end if;
  insert into public.gill_guests (owner, guest) values (auth.uid(), g) on conflict do nothing;
  return public.gill_my_guests();
end $$;
create or replace function public.gill_my_guests()
returns json language sql security definer set search_path = public, pg_temp stable as $$
  select json_build_object(
    'mine', coalesce((select json_agg(json_build_object('id', g.guest, 'name', c.name) order by c.name) from public.gill_guests g left join public.gill_cards c on c.user_id = g.guest where g.owner = auth.uid()), '[]'::json),
    'welcome', coalesce((select json_agg(g.owner) from public.gill_guests g where g.guest = auth.uid()), '[]'::json));
$$;

-- 4. what's built on your land: kept for everyone to see, changed only by you, only inside your plot's lines
create table if not exists public.gill_plot_items (
  id uuid primary key default gen_random_uuid(),
  plot_id text not null references public.gill_property(id) on delete cascade,
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (char_length(kind) <= 40),
  model text check (model is null or char_length(model) <= 80),
  label text check (label is null or char_length(label) <= 80),
  x real not null, z real not null, rot real not null default 0,
  w real check (w is null or w between 0 and 80), d real check (d is null or d between 0 and 80), h real check (h is null or h between 0 and 80),
  interior boolean not null default false, door real, y real,
  created_at timestamptz not null default now()
);
create index if not exists gill_plot_items_plot on public.gill_plot_items (plot_id);
alter table public.gill_plot_items enable row level security;

create or replace function public.gill_plot_mine(p_id text, p_x real, p_z real)
returns boolean language sql security definer set search_path = public, pg_temp stable as $$
  select exists (select 1 from public.gill_property p where p.id = p_id and p.owner = auth.uid()
    and p.x0 is not null and p_x between p.x0 - 1 and p.x1 + 1 and p_z between p.z0 - 1 and p.z1 + 1);
$$;
drop policy if exists "plot items readable" on public.gill_plot_items;
create policy "plot items readable" on public.gill_plot_items for select to anon, authenticated using (true);
drop policy if exists "plot items owner adds" on public.gill_plot_items;
create policy "plot items owner adds" on public.gill_plot_items for insert to authenticated with check (owner = (select auth.uid()) and public.gill_plot_mine(plot_id, x, z));
drop policy if exists "plot items owner moves" on public.gill_plot_items;
create policy "plot items owner moves" on public.gill_plot_items for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()) and public.gill_plot_mine(plot_id, x, z));
drop policy if exists "plot items owner removes" on public.gill_plot_items;
create policy "plot items owner removes" on public.gill_plot_items for delete to authenticated using (owner = (select auth.uid()));

-- no more than 1500 pieces on one plot
create or replace function public.gill_plot_items_cap() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if (select count(*) from public.gill_plot_items where plot_id = new.plot_id) >= 1500 then raise exception 'This plot is full.'; end if;
  return new;
end $$;
drop trigger if exists trg_gill_plot_items_cap on public.gill_plot_items;
create trigger trg_gill_plot_items_cap before insert on public.gill_plot_items for each row execute function public.gill_plot_items_cap();

-- land changes hands (or its owner moves home): what the last owner built goes with them
create or replace function public.gill_property_clear() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.owner is distinct from old.owner then delete from public.gill_plot_items where plot_id = new.id; end if;
  return new;
end $$;
drop trigger if exists trg_gill_property_clear on public.gill_property;
create trigger trg_gill_property_clear after update of owner on public.gill_property for each row execute function public.gill_property_clear();

-- 5. the land map everyone sees: every owned home and plot, its lines, and its owner's name, emblem and colour
create or replace function public.gill_land()
returns json language sql security definer set search_path = public, pg_temp stable as $$
  select coalesce(json_agg(json_build_object('id', p.id, 'kind', p.kind, 'x0', p.x0, 'z0', p.z0, 'x1', p.x1, 'z1', p.z1, 'owner', p.owner,
    'name', coalesce(c.name, 'Owned'), 'emblem', coalesce(c.emblem, 'star'), 'colour', coalesce(c.colour, '#ffd27a'))), '[]'::json)
  from public.gill_property p left join public.gill_cards c on c.user_id = p.owner where p.owner is not null;
$$;
grant execute on function public.gill_land() to anon, authenticated;
grant execute on function public.gill_my_guests() to authenticated;
grant execute on function public.gill_guest_add(text) to authenticated;

-- 6. buying: open land (W) and bunkers (B) too, and the plot's lines are kept with it
drop function if exists public.gill_buy_property(text, text, text, text, integer, text);
create or replace function public.gill_buy_property(p_id text, p_kind text default null, p_town text default null, p_address text default null, p_price integer default null, p_type text default null,
  p_x0 real default null, p_z0 real default null, p_x1 real default null, p_z1 real default null)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.gill_property; p public.game_players; side real;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_id is null or p_id !~ '^[A-Z]{2}-([0-9]{4}|[LF][0-9]{3}|[WB][0-9]{3,4})$' then raise exception 'That is not for sale.'; end if;
  select * into r from public.gill_property where id = p_id for update;
  if not found then
    if p_kind not in ('home', 'build', 'farm', 'land', 'bunker') or p_price is null or p_address is null or length(p_address) > 120
       or (p_kind = 'home' and (p_price < public.gill_px(1000) or p_price > public.gill_px(4000)))
       or (p_kind = 'build' and (p_price < public.gill_px(500) or p_price > public.gill_px(2500)))
       or (p_kind = 'farm' and (p_price < public.gill_px(300) or p_price > public.gill_px(900)))
       or (p_kind = 'land' and (p_price < public.gill_px(800) or p_price > public.gill_px(15000)))
       or (p_kind = 'bunker' and (p_price < public.gill_px(4000) or p_price > public.gill_px(25000)))
       or ((p_kind = 'home') <> (p_id ~ '-[0-9]{4}$'))
       or ((p_kind = 'land') <> (p_id ~ '-W[0-9]+$'))
       or ((p_kind = 'bunker') <> (p_id ~ '-B[0-9]+$')) then
      raise exception 'That is not for sale.';
    end if;
    -- the plot's lines: no bigger than its kind allows
    side := case p_kind when 'home' then 45 when 'build' then 32 when 'farm' then 62 when 'land' then 230 else 150 end;
    if p_x0 is null or p_z0 is null or p_x1 is null or p_z1 is null or p_x1 <= p_x0 or p_z1 <= p_z0 or p_x1 - p_x0 > side or p_z1 - p_z0 > side then
      raise exception 'That is not for sale.';
    end if;
    insert into public.gill_property (id, kind, town, address, price, type, x0, z0, x1, z1)
      values (p_id, p_kind, coalesce(p_town, ''), p_address, p_price, p_type, p_x0, p_z0, p_x1, p_z1) on conflict (id) do nothing;
    select * into r from public.gill_property where id = p_id for update;
  elsif r.owner is null and p_price is not null and p_price between public.gill_px(300) and public.gill_px(25000) then
    -- back on the market (its owner moved): sold at today's price
    update public.gill_property set price = p_price where id = r.id returning * into r;
  end if;
  if r.x0 is null and p_x0 is not null and p_x1 > p_x0 and p_z1 > p_z0 and p_x1 - p_x0 <= 230 and p_z1 - p_z0 <= 230 then
    update public.gill_property set x0 = p_x0, z0 = p_z0, x1 = p_x1, z1 = p_z1 where id = r.id returning * into r;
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
end $$;
grant execute on function public.gill_buy_property(text, text, text, text, integer, text, real, real, real, real) to authenticated;

-- 7. furniture inside a home or bunker: only its owner writes it
drop policy if exists "own interiors" on public.gill_interiors;
create policy "own interiors" on public.gill_interiors for all to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (
    exists (select 1 from public.gill_property p where p.id = house_id and p.owner = (select auth.uid()))
    or exists (select 1 from public.gill_homes h where h.user_id = (select auth.uid()) and h.home_id = house_id)));
