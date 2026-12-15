-- supabase/live_view_counts.sql
-- View counts on streams and replays. A signed-in viewer is already counted once per stream (session_views,
-- live_watch_history.sql); someone watching without an account is counted once per browser here. Already applied;
-- safe to run again.
create table if not exists public.session_device_views (
  session_id uuid not null references public.listening_sessions(id) on delete cascade,
  device     text not null,
  first_at   timestamptz not null default now(),
  primary key (session_id, device)
);
alter table public.session_device_views enable row level security;

create or replace function public.count_stream_view(p_session uuid, p_device text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is not null or p_device is null or length(p_device) < 8 or length(p_device) > 64 then return; end if;
  insert into session_device_views (session_id, device) select p_session, p_device where exists (select 1 from listening_sessions s where s.id = p_session)
  on conflict do nothing;
end $$;
revoke all on function public.count_stream_view(uuid, text) from public;
grant execute on function public.count_stream_view(uuid, text) to anon, authenticated;

create or replace function public.stream_view_counts(p_ids uuid[])
returns table(session_id uuid, views integer) language sql stable security definer set search_path to 'public' as $$
  select i.id, ((select count(*) from session_views v where v.session_id = i.id) + (select count(*) from session_device_views d where d.session_id = i.id))::int
    from unnest(p_ids) as i(id)
$$;
revoke all on function public.stream_view_counts(uuid[]) from public;
grant execute on function public.stream_view_counts(uuid[]) to anon, authenticated;
