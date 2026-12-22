-- A free account may join a Jam only when a Pro (or Premium, or admin) host runs it.
-- Returns only true/false, nothing about the host. (Applied 2026-12-22.)
create or replace function public.fm_studio_jam_host_ok(p_host uuid)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_artist uuid;
begin
  if auth.uid() is null or p_host is null then return false; end if;
  if exists (select 1 from public.admins a where a.user_id = p_host) then return true; end if;
  select id into v_artist from public.artists where user_id = p_host order by created_at limit 1;
  return v_artist is not null and public.artist_effective_tier(v_artist) in ('pro', 'premium');
end $$;
revoke all on function public.fm_studio_jam_host_ok(uuid) from public, anon;
grant execute on function public.fm_studio_jam_host_ok(uuid) to authenticated;
