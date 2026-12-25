alter table public.furniture_settings
  add column max_concurrent_productions integer not null default 2 check (max_concurrent_productions between 1 and 20);
