-- 264
-- Applied 2026-12-22 through the Supabase connector:
--   skip_repeat_feature_tip() + trg_skip_repeat_feature_tip on notifications:
--   a feature tip (type engagement, metadata.feature_education, metadata.tip_id)
--   is sent to a person once, ever, whoever calls feature-education-drip.
--   The repeats already sent were deleted, keeping each person's first copy.
--
-- NOT applied yet (the connector asked for approval and timed out). Run this
-- in the Supabase SQL editor so FM Studio settings follow you between devices:

create table if not exists public.fm_studio_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  prefs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.fm_studio_prefs enable row level security;
drop policy if exists fm_studio_prefs_own_select on public.fm_studio_prefs;
drop policy if exists fm_studio_prefs_own_insert on public.fm_studio_prefs;
drop policy if exists fm_studio_prefs_own_update on public.fm_studio_prefs;
create policy fm_studio_prefs_own_select on public.fm_studio_prefs for select to authenticated using (user_id = auth.uid());
create policy fm_studio_prefs_own_insert on public.fm_studio_prefs for insert to authenticated with check (user_id = auth.uid() and octet_length(prefs::text) < 65536);
create policy fm_studio_prefs_own_update on public.fm_studio_prefs for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and octet_length(prefs::text) < 65536);
