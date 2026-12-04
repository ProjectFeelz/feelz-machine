-- G.I.L.L.: the map maker's maps, live for every player.
-- Paste this whole file into Supabase > SQL Editor (project feelz-machine) and press Run.
-- Everyone can read the maps (the game builds the world from them as it opens); only platform admins can save.
create table if not exists public.gill_maps (
  id text primary key,
  map jsonb not null,
  name text,
  saved_at timestamptz not null default now(),
  saved_by uuid default auth.uid()
);
alter table public.gill_maps enable row level security;
drop policy if exists "gill maps are public to read" on public.gill_maps;
create policy "gill maps are public to read" on public.gill_maps for select using (true);
drop policy if exists "admins save gill maps" on public.gill_maps;
create policy "admins save gill maps" on public.gill_maps for insert to authenticated with check (public.is_platform_admin());
drop policy if exists "admins update gill maps" on public.gill_maps;
create policy "admins update gill maps" on public.gill_maps for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
drop policy if exists "admins delete gill maps" on public.gill_maps;
create policy "admins delete gill maps" on public.gill_maps for delete to authenticated using (public.is_platform_admin());
grant select on public.gill_maps to anon, authenticated;
grant insert, update, delete on public.gill_maps to authenticated;
-- players in the game hear when a map is saved
do $$ begin
  alter publication supabase_realtime add table public.gill_maps;
exception when duplicate_object then null; end $$;
