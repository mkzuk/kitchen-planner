alter table public.furniture_settings
  add column cutting_minutes numeric(5,2) not null default 2 check (cutting_minutes between 0.1 and 120),
  add column drilling_minutes numeric(5,2) not null default 2 check (drilling_minutes between 0.1 and 120),
  add column banding_m_per_hour numeric(6,2) not null default 80 check (banding_m_per_hour between 1 and 2000);

update public.furniture_settings set
  cutting_minutes = case when cutting_per_day = 40 then 2 else least(120, greatest(0.1, round(assembly_hours_per_day * 60 / cutting_per_day, 2))) end,
  drilling_minutes = case when drilling_per_day = 40 then 2 else least(120, greatest(0.1, round(assembly_hours_per_day * 60 / drilling_per_day, 2))) end,
  banding_m_per_hour = case when banding_m_per_day = 60 then 80 else least(2000, greatest(1, round(banding_m_per_day / assembly_hours_per_day, 2))) end;
