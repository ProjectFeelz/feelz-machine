create or replace function public.fm_studio_guard_origin()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('fm.forking', true), '') <> '1' then
      new.origin_project_id := null; new.origin_user_id := null;
      new.origin_owner_name := null; new.origin_title := null;
      new.lineage := '[]'::jsonb;
    end if;
  elsif coalesce(current_setting('fm.forking', true), '') <> '1' then
    new.origin_project_id := old.origin_project_id; new.origin_user_id := old.origin_user_id;
    new.origin_owner_name := old.origin_owner_name; new.origin_title := old.origin_title;
    new.lineage := old.lineage;
  end if;
  return new;
end $$;

create or replace function public.fm_studio_credit_origin(p_project uuid, p_source uuid)
returns void language plpgsql security definer set search_path = public as $$
declare me fm_studio_projects; src fm_studio_projects; oname text;
begin
  select * into me from fm_studio_projects where id = p_project and user_id = auth.uid();
  if not found or me.origin_project_id is not null then return; end if;
  select * into src from fm_studio_projects where id = p_source;
  if not found or src.id = me.id then return; end if;
  if src.user_id = auth.uid() then
    if src.origin_project_id is null then return; end if;
    perform set_config('fm.forking', '1', true);
    update fm_studio_projects set origin_project_id = src.origin_project_id, origin_user_id = src.origin_user_id,
      origin_owner_name = src.origin_owner_name, origin_title = src.origin_title, lineage = src.lineage where id = me.id;
    perform set_config('fm.forking', '', true);
    return;
  end if;
  oname := fm_studio_artist_name(src.user_id);
  perform set_config('fm.forking', '1', true);
  update fm_studio_projects set origin_project_id = src.id, origin_user_id = src.user_id, origin_owner_name = oname,
    origin_title = src.title, lineage = coalesce(src.lineage, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'user_id', src.user_id, 'name', oname, 'project_id', src.id, 'title', src.title, 'at', now()))
  where id = me.id;
  perform set_config('fm.forking', '', true);
end $$;
grant execute on function public.fm_studio_credit_origin(uuid, uuid) to authenticated;
revoke execute on function public.fm_studio_credit_origin(uuid, uuid) from anon;
