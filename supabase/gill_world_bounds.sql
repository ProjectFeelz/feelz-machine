-- GHOST-HOUSE: pieces can be placed anywhere on the Gauteng map (it is about 6 km across), not only the old 1.2 km city.
-- Already applied to the live database; kept here as a record.
alter table public.gill_world_pieces drop constraint if exists gill_world_pieces_x_check, drop constraint if exists gill_world_pieces_z_check,
  add constraint gill_world_pieces_x_check check (x >= -2000 and x <= 20000), add constraint gill_world_pieces_z_check check (z >= -2000 and z <= 20000);
