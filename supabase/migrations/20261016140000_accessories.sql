create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and rola = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

create table public.accessories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and name <> ''),
  price numeric(10, 2) not null check (price >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index accessories_name_unique on public.accessories (lower(name));

create function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger accessories_touch_updated_at
  before update on public.accessories
  for each row execute function public.touch_updated_at();

alter table public.accessories enable row level security;

create policy "accessories: admin only"
  on public.accessories for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke all on public.accessories from anon, authenticated;
grant select, insert, update, delete on public.accessories to authenticated;
grant select, insert, update, delete on public.accessories to service_role;

-- Runs with owner rights on purpose: exposes names only, never prices.
create view public.accessory_names as
  select id, name
  from public.accessories
  where is_active
    and exists (select 1 from public.profiles where id = auth.uid() and rola in ('stolarz', 'admin'));

revoke all on public.accessory_names from anon, authenticated;
grant select on public.accessory_names to authenticated, service_role;
