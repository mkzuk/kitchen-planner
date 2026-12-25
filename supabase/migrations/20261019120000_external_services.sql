alter table public.furniture_settings
  add column edge_banding_price numeric(10, 2) not null default 0 check (edge_banding_price >= 0),
  add column panel_cutting_price numeric(10, 2) not null default 0 check (panel_cutting_price >= 0);
