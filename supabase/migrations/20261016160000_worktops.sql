alter table public.furniture_settings
  add column vat_worktops numeric(5, 2) not null default 23 check (vat_worktops between 0 and 100);

create table public.worktop_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and name <> ''),
  price numeric(10, 2) not null check (price >= 0),
  vat_rate numeric(5, 2) not null check (vat_rate between 0 and 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on column public.worktop_categories.price is 'Net price per running metre (PLN).';

create unique index worktop_categories_name_unique on public.worktop_categories (lower(name));

create trigger worktop_categories_touch_updated_at
  before update on public.worktop_categories
  for each row execute function public.touch_updated_at();

alter table public.worktop_categories enable row level security;

create policy "worktop_categories: read" on public.worktop_categories for select
  to authenticated using ((select public.has_permission('settings.view')));
create policy "worktop_categories: insert" on public.worktop_categories for insert
  to authenticated with check ((select public.has_permission('settings.edit')));
create policy "worktop_categories: update" on public.worktop_categories for update
  to authenticated using ((select public.has_permission('settings.edit'))) with check ((select public.has_permission('settings.edit')));
create policy "worktop_categories: delete" on public.worktop_categories for delete
  to authenticated using ((select public.has_permission('settings.edit')));

revoke all on public.worktop_categories from anon, authenticated;
grant select, insert, update, delete on public.worktop_categories to authenticated, service_role;
