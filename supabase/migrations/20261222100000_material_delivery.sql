alter table public.furniture_settings
  add column material_delivery_days integer not null default 4 check (material_delivery_days between 0 and 60),
  alter column lacquer_days set default 10;

update public.furniture_settings set lacquer_days = 10 where lacquer_days = 7;
