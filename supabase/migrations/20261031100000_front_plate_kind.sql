alter table public.plate_categories drop constraint plate_categories_kind_check;
alter table public.plate_categories add constraint plate_categories_kind_check check (kind in ('board', 'front', 'hdf'));

update public.plate_categories set kind = 'front' where name ilike 'Front:%';
