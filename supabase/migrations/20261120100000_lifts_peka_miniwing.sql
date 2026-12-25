insert into public.accessories (type_id, name, price, vat_rate)
select t.id, v.name, v.price, coalesce((select vat_accessories from public.furniture_settings limit 1), 23)
from (values
  ('PEKA DUO', 45),
  ('Miniwing', 140)
) as v(name, price)
join public.accessory_types t on lower(t.name) = 'podnośnik'
on conflict do nothing;
