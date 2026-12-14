-- G.I.L.L.: one save per player, kept on Feelz Machine, so a phone and a PC play the same game.
-- Mission progress, clothes, tools, crops and everything in the backpack follow the account.
create table if not exists public.gill_saves (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  save       jsonb not null default '{}'::jsonb,
  life       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.gill_saves enable row level security;

drop policy if exists gill_saves_read_own on public.gill_saves;
create policy gill_saves_read_own on public.gill_saves for select to authenticated using (user_id = auth.uid());
drop policy if exists gill_saves_insert_own on public.gill_saves;
create policy gill_saves_insert_own on public.gill_saves for insert to authenticated with check (user_id = auth.uid());
drop policy if exists gill_saves_update_own on public.gill_saves;
create policy gill_saves_update_own on public.gill_saves for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update on public.gill_saves to authenticated;
