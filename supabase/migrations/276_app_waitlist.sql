-- supabase/migrations/276_app_waitlist.sql
-- Waiting lists for Feelz apps that are not open yet: FM Studio (opens
-- Mon 4 January 2027) and Feelz Retail. Anyone can join by email from
-- Feelz Machine, FM Studio or Plugin Gallery. Only admins can read the list.
-- Joining the same app twice with the same email does nothing.

create table if not exists public.app_waitlist (
  id          uuid primary key default gen_random_uuid(),
  app         text not null check (app in ('studio', 'retail')),
  email       text not null,
  user_id     uuid references auth.users(id) on delete set null,
  source      text,
  created_at  timestamptz not null default now(),
  notified_at timestamptz
);
create unique index if not exists app_waitlist_app_email_key on public.app_waitlist (app, lower(email));

alter table public.app_waitlist enable row level security;

drop policy if exists "admins read app waitlists" on public.app_waitlist;
create policy "admins read app waitlists" on public.app_waitlist
  for select using (exists (select 1 from public.admins a where a.user_id = auth.uid()));

create or replace function public.join_app_waitlist(p_app text, p_email text, p_source text default null)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare v_email text := lower(trim(coalesce(p_email, '')));
begin
  if p_app not in ('studio', 'retail') then raise exception 'Unknown app.'; end if;
  if length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid email address.';
  end if;
  insert into public.app_waitlist (app, email, user_id, source)
  values (p_app, v_email, auth.uid(), left(coalesce(p_source, 'unknown'), 40))
  on conflict (app, (lower(email))) do nothing;
  return true;
end $$;

revoke all on function public.join_app_waitlist(text, text, text) from public;
grant execute on function public.join_app_waitlist(text, text, text) to anon, authenticated;

-- Admin counts for /admin/app-usage: one row per app.
create or replace function public.app_waitlist_stats()
returns table (app text, total bigint, last_7_days bigint, by_source jsonb)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select w.app,
         count(*),
         count(*) filter (where w.created_at > now() - interval '7 days'),
         (select jsonb_object_agg(coalesce(s.source, 'unknown'), s.n)
            from (select source, count(*) n from public.app_waitlist x where x.app = w.app group by source) s)
  from public.app_waitlist w
  where exists (select 1 from public.admins a where a.user_id = auth.uid())
  group by w.app;
$$;
revoke all on function public.app_waitlist_stats() from public;
grant execute on function public.app_waitlist_stats() to authenticated;
