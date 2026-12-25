alter table public.accessories
  add column assembly_minutes integer not null default 0 check (assembly_minutes between 0 and 600);

grant update (assembly_minutes) on public.accessories to authenticated;
