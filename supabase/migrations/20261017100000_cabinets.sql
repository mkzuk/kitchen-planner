create table public.cabinets (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and name <> ''),
  cabinet_type text not null check (cabinet_type in ('upper', 'lower', 'tall')),
  width_mm integer not null check (width_mm between 150 and 1200),
  depth_mm integer not null check (depth_mm between 200 and 800),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index cabinets_name_unique on public.cabinets (lower(name));

create trigger cabinets_touch_updated_at
  before update on public.cabinets
  for each row execute function public.touch_updated_at();

create table public.cabinet_sections (
  cabinet_id uuid not null references public.cabinets (id) on delete cascade,
  position integer not null check (position > 0),
  kind text not null check (kind in ('drawer', 'door')),
  drawer_id uuid references public.drawers (id) on delete restrict,
  shelf_count integer check (shelf_count between 0 and 10),
  leaf_count integer check (leaf_count in (1, 2)),
  primary key (cabinet_id, position),
  check (
    (kind = 'drawer' and drawer_id is not null and shelf_count is null and leaf_count is null)
    or (kind = 'door' and drawer_id is null and shelf_count is not null and leaf_count is not null)
  )
);

create index cabinet_sections_drawer on public.cabinet_sections (drawer_id);

create table public.cabinet_accessories (
  cabinet_id uuid not null references public.cabinets (id) on delete cascade,
  accessory_id uuid not null references public.accessories (id) on delete restrict,
  quantity integer not null check (quantity > 0),
  primary key (cabinet_id, accessory_id)
);

alter table public.cabinets enable row level security;
alter table public.cabinet_sections enable row level security;
alter table public.cabinet_accessories enable row level security;

create policy "cabinets: read" on public.cabinets for select
  to authenticated using ((select public.has_permission('cabinets.edit')) or (select public.has_permission('settings.view')));
create policy "cabinets: update" on public.cabinets for update
  to authenticated using ((select public.has_permission('cabinets.edit'))) with check ((select public.has_permission('cabinets.edit')));
create policy "cabinets: delete" on public.cabinets for delete
  to authenticated using ((select public.has_permission('cabinets.edit')));
create policy "cabinet_sections: read" on public.cabinet_sections for select
  to authenticated using ((select public.has_permission('cabinets.edit')) or (select public.has_permission('settings.view')));
create policy "cabinet_accessories: read" on public.cabinet_accessories for select
  to authenticated using ((select public.has_permission('cabinets.edit')) or (select public.has_permission('settings.view')));

revoke all on public.cabinets, public.cabinet_sections, public.cabinet_accessories from anon, authenticated;
grant select, delete on public.cabinets to authenticated;
grant update (is_active) on public.cabinets to authenticated;
grant select on public.cabinet_sections, public.cabinet_accessories to authenticated;
grant select, insert, update, delete on public.cabinets, public.cabinet_sections, public.cabinet_accessories to service_role;

-- Cabinets are immutable after creation, so they are only created through this function.
create function public.create_cabinet(
  p_name text,
  p_cabinet_type text,
  p_width_mm integer,
  p_depth_mm integer,
  p_sections jsonb,
  p_accessories jsonb
)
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

  if jsonb_typeof(p_sections) is distinct from 'array' or jsonb_array_length(p_sections) = 0 then
    raise exception 'cabinet needs at least one section' using errcode = '23514';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_sections) as s(kind text, drawer_id uuid)
    left join public.drawers d on d.id = s.drawer_id
    where s.kind = 'drawer' and (d.id is null or not d.is_active or p_cabinet_type = 'upper')
  ) then
    raise exception 'drawer missing, inactive or not allowed' using errcode = '23514';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(coalesce(p_accessories, '[]'::jsonb)) as x(accessory_id uuid, quantity integer)
    left join public.accessories a on a.id = x.accessory_id
    where a.id is null or not a.is_active
  ) then
    raise exception 'accessory missing or inactive' using errcode = '23514';
  end if;

  insert into public.cabinets (name, cabinet_type, width_mm, depth_mm)
  values (p_name, p_cabinet_type, p_width_mm, p_depth_mm)
  returning id into v_id;

  insert into public.cabinet_sections (cabinet_id, position, kind, drawer_id, shelf_count, leaf_count)
  select v_id, e.ord::integer, s.kind,
    case when s.kind = 'drawer' then s.drawer_id end,
    case when s.kind = 'door' then s.shelf_count end,
    case when s.kind = 'door' then s.leaf_count end
  from jsonb_array_elements(p_sections) with ordinality as e(value, ord)
  cross join lateral jsonb_to_record(e.value) as s(kind text, drawer_id uuid, shelf_count integer, leaf_count integer);

  insert into public.cabinet_accessories (cabinet_id, accessory_id, quantity)
  select v_id, x.accessory_id, x.quantity
  from jsonb_to_recordset(coalesce(p_accessories, '[]'::jsonb)) as x(accessory_id uuid, quantity integer);

  return v_id;
end;
$$;

revoke all on function public.create_cabinet(text, text, integer, integer, jsonb, jsonb) from public, anon;
grant execute on function public.create_cabinet(text, text, integer, integer, jsonb, jsonb) to authenticated, service_role;
