-- Sessions Premium prizes: 6 months for the winner and the runner-up, 3 months for the second runner-up.
-- Admins only. Gives the entrant's own Feelz Machine account a Premium grant that runs out on its own,
-- and writes a line in the prize log so there is a record of who got what.
create or replace function public.admin_sessions_grant_premium(p_entry_id uuid, p_months int)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_entry   record;
  v_tier    uuid;
  v_expires timestamptz;
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then
    raise exception 'admins only';
  end if;
  if p_months not in (3, 6) then
    raise exception 'months must be 3 or 6';
  end if;

  select e.id, e.competition_id, e.artist_id, e.entrant_full_name, coalesce(e.is_winner, false) as is_winner into v_entry
    from public.school_sessions_entries e where e.id = p_entry_id;
  if not found then raise exception 'entry not found'; end if;
  if v_entry.artist_id is null then
    return jsonb_build_object('ok', false, 'reason', 'no_account');
  end if;

  select id into v_tier from public.platform_tiers where slug = 'premium';
  if v_tier is null then raise exception 'premium tier missing'; end if;

  -- calendar months from today, the same rule as the admin grant screens
  v_expires := now() + make_interval(months => p_months);

  insert into public.artist_tier_subscriptions (artist_id, tier_id, status, started_at, expires_at, payment_provider, amount_paid, auto_renew)
  values (v_entry.artist_id, v_tier, 'active', now(), v_expires, 'admin_grant', 0, false);

  insert into public.school_sessions_prizes (competition_id, entry_id, recipient_type, recipient_name, amount_zar, method, status, paid_at, note, created_by)
  values (v_entry.competition_id, v_entry.id, 'student', v_entry.entrant_full_name, 0, 'other', 'paid', now(),
          p_months || ' months of Feelz Machine Premium (' || case when v_entry.is_winner then 'winner' when p_months = 6 then 'runner-up' else 'second runner-up' end || '), until ' || to_char(v_expires, 'DD Mon YYYY'),
          auth.uid());

  return jsonb_build_object('ok', true, 'expires_at', v_expires);
end;
$$;

revoke all on function public.admin_sessions_grant_premium(uuid, int) from public, anon;
grant execute on function public.admin_sessions_grant_premium(uuid, int) to authenticated;
