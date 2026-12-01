-- supabase/grant_fan_pro_chirwaemily06.sql
-- Gives chirwaemily06@gmail.com Fan Pro for 6 months from now.
-- Runs as one block; the last line shows the result.

do $$
declare v_uid uuid;
begin
  v_uid := (select u.id from auth.users u where lower(u.email) = 'chirwaemily06@gmail.com');
  if v_uid is null then raise exception 'No Feelz Machine account with that email.'; end if;
  -- Lets this script change the tier, the way the payment webhooks do.
  perform set_config('request.jwt.claim.role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  update public.listeners
     set tier = 'fan_pro', tier_started_at = now(), tier_expires_at = now() + interval '6 months'
   where user_id = v_uid;
  insert into public.listener_tier_subscriptions (user_id, tier_id, status, started_at, expires_at)
  values (v_uid, '917a2c63-815d-48db-80d0-5d9d3078ee9b', 'active', now(), now() + interval '6 months');
end $$;

select u.email, l.tier, l.tier_started_at, l.tier_expires_at
  from public.listeners l join auth.users u on u.id = l.user_id
 where lower(u.email) = 'chirwaemily06@gmail.com';
