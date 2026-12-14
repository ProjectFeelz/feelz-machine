-- Marking the winner in Admin, Sessions (or on a judge's panel) puts the winner on the stream too:
-- the live screen shows the winner with the crown and confetti, the same as the Crown button in the host controls.
create or replace function public.judge_set_winner(p_entry_id uuid, p_value boolean)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare v_comp uuid;
begin
  select competition_id into v_comp from school_sessions_entries where id = p_entry_id;
  if v_comp is null then raise exception 'No such entry'; end if;

  if not exists (select 1 from admins where user_id = auth.uid())
     and not exists (select 1 from school_sessions_judges j where j.user_id = auth.uid() and j.competition_id = v_comp)
  then
    raise exception 'Unauthorized';
  end if;

  if p_value then
    if not exists (select 1 from school_sessions_entries where id = p_entry_id and is_finalist = true) then
      raise exception 'Only a finalist can win. Make this one a finalist first.';
    end if;
    -- one winner only
    update school_sessions_entries set is_winner = false
     where competition_id = v_comp and is_winner = true and id is distinct from p_entry_id;
  end if;

  update school_sessions_entries set is_winner = p_value where id = p_entry_id;

  -- on the stream: the winner's moment (or the stage cleared, if the winner mark is taken back)
  if p_value then
    update school_sessions_config set live_vote_open = false, live_cue = 'winner', live_cue_at = now(), live_stage_entry = p_entry_id
     where competition_id = v_comp;
  else
    update school_sessions_config set live_cue = 'clear', live_cue_at = now(), live_stage_entry = null
     where competition_id = v_comp and live_stage_entry = p_entry_id;
  end if;
end;
$function$;
