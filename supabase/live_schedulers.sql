-- Applied 21 Dec 2026. Lets an artist's trusted helper schedule, edit and cancel upcoming streams for them.
create table if not exists public.live_schedulers (
  artist_id uuid not null references public.artists(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  granted_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  primary key (artist_id, user_id)
);
alter table public.live_schedulers enable row level security;
create policy "See your own scheduling rights" on public.live_schedulers for select
  using (user_id = (select auth.uid()) or artist_id in (select id from public.artists where user_id = (select auth.uid())));
grant select on public.live_schedulers to authenticated;

create policy "Schedulers manage upcoming streams" on public.listening_sessions for all
  using (status = 'scheduled' and artist_id in (select artist_id from public.live_schedulers where user_id = (select auth.uid())))
  with check (status = 'scheduled' and artist_id in (select artist_id from public.live_schedulers where user_id = (select auth.uid())));

-- Davu (Feelz Machine account) schedules for Steve C-SA
insert into public.live_schedulers (artist_id, user_id, granted_by)
values ('37cef44d-d1e4-4749-84e1-a4317d73cb78', 'f6ed682d-da9d-4c21-a4f1-66ec97b56ed3', '8633f6a3-a33e-4ed8-ac98-f61f3a47240f')
on conflict do nothing;
