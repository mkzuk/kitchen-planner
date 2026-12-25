create table public.drawers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and name <> ''),
  back_height_mm integer not null check (back_height_mm between 40 and 400),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index drawers_name_unique on public.drawers (lower(name));

create trigger drawers_touch_updated_at
  before update on public.drawers
  for each row execute function public.touch_updated_at();

create table public.drawer_accessories (
  drawer_id uuid not null references public.drawers (id) on delete cascade,
  accessory_id uuid not null references public.accessories (id) on delete restrict,
  quantity integer not null check (quantity > 0),
  primary key (drawer_id, accessory_id)
);

alter table public.drawers enable row level security;
alter table public.drawer_accessories enable row level security;

create policy "drawers: read" on public.drawers for select
  to authenticated using ((select public.has_permission('cabinets.edit')) or (select public.has_permission('settings.view')));
create policy "drawers: update" on public.drawers for update
  to authenticated using ((select public.has_permission('cabinets.edit'))) with check ((select public.has_permission('cabinets.edit')));
create policy "drawers: delete" on public.drawers for delete
  to authenticated using ((select public.has_permission('cabinets.edit')));
create policy "drawer_accessories: read" on public.drawer_accessories for select
  to authenticated using ((select public.has_permission('cabinets.edit')) or (select public.has_permission('settings.view')));

revoke all on public.drawers, public.drawer_accessories from anon, authenticated;
grant select, delete on public.drawers to authenticated;
grant update (is_active) on public.drawers to authenticated;
grant select on public.drawer_accessories to authenticated;
grant select, insert, update, delete on public.drawers, public.drawer_accessories to service_role;

-- Drawers are immutable after creation, so they are only created through this function.
create function public.create_drawer(p_name text, p_back_height_mm integer, p_accessories jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.has_permission('cabinets.edit') then
    raise exception 'permission denied' using errcode = '42501';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(coalesce(p_accessories, '[]'::jsonb)) as x(accessory_id uuid, quantity integer)
    left join public.accessories a on a.id = x.accessory_id
    where a.id is null or not a.is_active
  ) then
    raise exception 'accessory missing or inactive' using errcode = '23514';
  end if;

  insert into public.drawers (name, back_height_mm) values (p_name, p_back_height_mm) returning id into v_id;

  insert into public.drawer_accessories (drawer_id, accessory_id, quantity)
  select v_id, x.accessory_id, x.quantity
  from jsonb_to_recordset(coalesce(p_accessories, '[]'::jsonb)) as x(accessory_id uuid, quantity integer);

  return v_id;
end;
$$;

revoke all on function public.create_drawer(text, integer, jsonb) from public, anon;
grant execute on function public.create_drawer(text, integer, jsonb) to authenticated, service_role;
