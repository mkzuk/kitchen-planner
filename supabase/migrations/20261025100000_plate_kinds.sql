alter table public.plate_categories add column kind text not null default 'board' check (kind in ('board', 'hdf'));

update public.plate_categories set kind = 'hdf' where name ilike '%hdf%';

grant update (kind) on public.plate_categories to authenticated;
