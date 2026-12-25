alter table public.furniture_settings
  add column quote_coefficient numeric(6, 2) not null default 2.5 check (quote_coefficient > 0);
