create or replace function public.fm_studio_guard_official()
returns trigger language plpgsql set search_path = public as $$
begin
  -- Only an admin can mark a pack as an official Feelz pack.
  if not coalesce(fm_studio_is_admin(), false) then
    new.is_official := case when tg_op = 'UPDATE' then old.is_official else false end;
    new.sort := case when tg_op = 'UPDATE' then old.sort else null end;
  end if;
  return new;
end $$;
drop trigger if exists fm_studio_packs_official on public.fm_studio_packs;
create trigger fm_studio_packs_official before insert or update on public.fm_studio_packs
  for each row execute function public.fm_studio_guard_official();
