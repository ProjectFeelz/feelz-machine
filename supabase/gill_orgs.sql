-- supabase/gill_orgs.sql
-- G.I.L.L. organisations: each player registers one name, once, with a colour. Every business they run in the game
-- carries it: "<NAME> FARMS" on the farm van, "<NAME> TAXIS" on the taxi, and so on. Names are unique across the
-- game (whatever the capitals). The colour can change; the name can't. Safe to run more than once.

create table if not exists public.gill_orgs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 3 and 18 and name ~ '^[A-Za-z0-9][A-Za-z0-9 ''&-]*[A-Za-z0-9]$'),
  colour text not null default '#c9a0ff' check (colour ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now()
);
create unique index if not exists gill_orgs_name_unique on public.gill_orgs (lower(name));
alter table public.gill_orgs enable row level security;
drop policy if exists "orgs readable" on public.gill_orgs;
create policy "orgs readable" on public.gill_orgs for select to anon, authenticated using (true);
revoke insert, update, delete on public.gill_orgs from anon, authenticated;

-- register: once per player; the name is checked for size, letters and words kids shouldn't see
create or replace function public.gill_org_register(p_name text, p_colour text)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare v_name text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'); r public.gill_orgs;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if exists (select 1 from public.gill_orgs where user_id = auth.uid()) then raise exception 'You have already registered your organisation.'; end if;
  if char_length(v_name) < 3 or char_length(v_name) > 18 or v_name !~ '^[A-Za-z0-9][A-Za-z0-9 ''&-]*[A-Za-z0-9]$' then
    raise exception 'Use 3 to 18 letters and numbers (spaces, & and - are fine).'; end if;
  if lower(v_name) ~ '(fuck|shit|bitch|cunt|dick|pussy|nigg|fag|slut|whore|porn|sex|nazi|kill|rape|poes|naai|msunu|masepa)' then
    raise exception 'Please pick another name.'; end if;
  if exists (select 1 from public.gill_orgs where lower(name) = lower(v_name)) then raise exception 'That name is taken. Try another.'; end if;
  insert into public.gill_orgs (user_id, name, colour) values (auth.uid(), v_name, coalesce(nullif(p_colour, ''), '#c9a0ff')) returning * into r;
  return json_build_object('name', r.name, 'colour', r.colour);
end $$;

-- the colour can change any time
create or replace function public.gill_org_colour(p_colour text)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.gill_orgs;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_colour !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Pick a colour.'; end if;
  update public.gill_orgs set colour = p_colour where user_id = auth.uid() returning * into r;
  if not found then raise exception 'Register your organisation first.'; end if;
  return json_build_object('name', r.name, 'colour', r.colour);
end $$;

-- yours, if you have one
create or replace function public.gill_org_mine()
returns json language sql security definer set search_path = public, pg_temp stable as $$
  select json_build_object('name', name, 'colour', colour) from public.gill_orgs where user_id = auth.uid();
$$;

-- is a name free?
create or replace function public.gill_org_free(p_name text)
returns boolean language sql security definer set search_path = public, pg_temp stable as $$
  select not exists (select 1 from public.gill_orgs where lower(name) = lower(trim(p_name)));
$$;

grant execute on function public.gill_org_register(text, text) to authenticated;
grant execute on function public.gill_org_colour(text) to authenticated;
grant execute on function public.gill_org_mine() to authenticated;
grant execute on function public.gill_org_free(text) to anon, authenticated;
