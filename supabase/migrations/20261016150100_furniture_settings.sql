create table public.furniture_settings (
  id boolean primary key default true check (id),
  vat_accessories numeric(5, 2) not null check (vat_accessories between 0 and 100),
  vat_plates numeric(5, 2) not null check (vat_plates between 0 and 100),
  updated_at timestamptz not null default now()
);

create trigger furniture_settings_touch_updated_at
  before update on public.furniture_settings
  for each row execute function public.touch_updated_at();

alter table public.furniture_settings enable row level security;

create policy "furniture_settings: read" on public.furniture_settings for select
  to authenticated using ((select public.has_permission('settings.view')));
create policy "furniture_settings: update" on public.furniture_settings for update
  to authenticated using ((select public.has_permission('settings.edit'))) with check ((select public.has_permission('settings.edit')));

revoke all on public.furniture_settings from anon, authenticated;
grant select, update on public.furniture_settings to authenticated;
grant select, insert, update, delete on public.furniture_settings to service_role;

create table public.plate_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and name <> ''),
  price numeric(10, 2) not null check (price >= 0),
  vat_rate numeric(5, 2) not null check (vat_rate between 0 and 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index plate_categories_name_unique on public.plate_categories (lower(name));

create trigger plate_categories_touch_updated_at
  before update on public.plate_categories
  for each row execute function public.touch_updated_at();

alter table public.plate_categories enable row level security;

create policy "plate_categories: read" on public.plate_categories for select
  to authenticated using ((select public.has_permission('settings.view')));
create policy "plate_categories: insert" on public.plate_categories for insert
  to authenticated with check ((select public.has_permission('settings.edit')));
create policy "plate_categories: update" on public.plate_categories for update
  to authenticated using ((select public.has_permission('settings.edit'))) with check ((select public.has_permission('settings.edit')));
create policy "plate_categories: delete" on public.plate_categories for delete
  to authenticated using ((select public.has_permission('settings.edit')));

revoke all on public.plate_categories from anon, authenticated;
grant select, insert, update, delete on public.plate_categories to authenticated, service_role;

alter table public.accessories
  add column vat_rate numeric(5, 2) not null default 23 check (vat_rate between 0 and 100);

drop policy "accessories: admin only" on public.accessories;

create policy "accessories: read" on public.accessories for select
  to authenticated using ((select public.has_permission('accessories.edit')) or (select public.has_permission('settings.view')));
create policy "accessories: insert" on public.accessories for insert
  to authenticated with check ((select public.has_permission('accessories.edit')));
create policy "accessories: update" on public.accessories for update
  to authenticated using ((select public.has_permission('accessories.edit'))) with check ((select public.has_permission('accessories.edit')));
create policy "accessories: delete" on public.accessories for delete
  to authenticated using ((select public.has_permission('accessories.edit')));
