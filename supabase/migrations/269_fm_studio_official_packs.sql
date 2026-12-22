alter table public.fm_studio_packs add column if not exists is_official boolean not null default false;
alter table public.fm_studio_packs add column if not exists sort smallint;
comment on column public.fm_studio_packs.is_official is 'Feelz Machine''s own packs, free for everyone, listed first in the Track Explorer as Feelz Packs';
