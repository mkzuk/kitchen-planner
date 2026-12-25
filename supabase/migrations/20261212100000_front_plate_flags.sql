alter table public.plate_categories
  add column needs_lacquer boolean not null default false,
  add column no_banding boolean not null default false;

grant update (needs_lacquer, no_banding) on public.plate_categories to authenticated;

-- Glass and mirror finishes become front plates; front_finishes and quotes.front_finish_id stay until a later cleanup.
create temporary table glass_plates as
select f.id as finish_id, gen_random_uuid() as plate_id,
  case when exists (select 1 from public.plate_categories p where lower(p.name) = lower(f.name) and p.deleted_at is null) then f.name || ' (front)' else f.name end as name,
  f.price, f.vat_rate, f.is_active
from public.front_finishes f
where f.deleted_at is null and (f.unit = 'glass' or (f.unit = 'm2' and (f.name ilike '%szkło%' or f.name ilike '%lustro%')));

insert into public.plate_categories (id, name, price, vat_rate, is_active, kind, no_banding)
select plate_id, name, price, vat_rate, is_active, 'front', true from glass_plates;

delete from public.plate_prices where item_id in (select plate_id from glass_plates);

insert into public.plate_prices (item_id, price, valid_from, is_active, created_at)
select g.plate_id, h.price, h.valid_from, h.is_active, h.created_at
from glass_plates g
join public.front_finish_prices h on h.item_id = g.finish_id
order by h.is_active, h.created_at;

drop table glass_plates;
