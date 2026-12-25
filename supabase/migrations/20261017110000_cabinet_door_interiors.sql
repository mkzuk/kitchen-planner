alter table public.cabinets add column height_mm integer;
update public.cabinets set height_mm = 2100 where cabinet_type = 'tall';
alter table public.cabinets add constraint cabinets_height_only_tall check (
  (cabinet_type = 'tall' and height_mm is not null and height_mm between 1200 and 2800) or (cabinet_type <> 'tall' and height_mm is null)
);

create table public.cabinet_door_items (
  cabinet_id uuid not null,
  section_position integer not null,
  position integer not null check (position > 0),
  kind text not null check (kind in ('shelf', 'drawer')),
  shelf_count integer check (shelf_count between 1 and 10),
  drawer_id uuid references public.drawers (id) on delete restrict,
  primary key (cabinet_id, section_position, position),
  foreign key (cabinet_id, section_position) references public.cabinet_sections (cabinet_id, position) on delete cascade,
  check (
    (kind = 'shelf' and shelf_count is not null and drawer_id is null)
    or (kind = 'drawer' and drawer_id is not null and shelf_count is null)
  )
);

create index cabinet_door_items_drawer on public.cabinet_door_items (drawer_id);

insert into public.cabinet_door_items (cabinet_id, section_position, position, kind, shelf_count)
select cabinet_id, position, 1, 'shelf', shelf_count from public.cabinet_sections where kind = 'door' and shelf_count > 0;

alter table public.cabinet_sections drop constraint cabinet_sections_check;
alter table public.cabinet_sections drop column shelf_count;
alter table public.cabinet_sections add constraint cabinet_sections_check check (
  (kind = 'drawer' and drawer_id is not null and leaf_count is null) or (kind = 'door' and drawer_id is null and leaf_count is not null)
);

alter table public.cabinet_door_items enable row level security;
create policy "cabinet_door_items: read" on public.cabinet_door_items for select
  to authenticated using ((select public.has_permission('cabinets.edit')) or (select public.has_permission('settings.view')));
revoke all on public.cabinet_door_items from anon, authenticated;
grant select on public.cabinet_door_items to authenticated;
grant select, insert, update, delete on public.cabinet_door_items to service_role;

drop function public.create_cabinet(text, text, integer, integer, jsonb, jsonb);

-- Cabinets are immutable after creation, so they are only created through this function.
create function public.create_cabinet(
  p_name text,
  p_cabinet_type text,
  p_width_mm integer,
  p_depth_mm integer,
  p_height_mm integer,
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
  v_accessories jsonb := coalesce(p_accessories, '[]'::jsonb);
begin
  if not (public.has_permission('cabinets.edit') or (select auth.role()) = 'service_role') then
    raise exception 'permission denied' using errcode = '42501';
  end if;

  if jsonb_typeof(p_sections) is distinct from 'array' or jsonb_array_length(p_sections) not between 1 and 30 then
    raise exception 'cabinet needs 1 to 30 sections' using errcode = '23514';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_sections) as s(value)
    where s.value->>'kind' = 'door'
      and (jsonb_typeof(coalesce(s.value->'items', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(s.value->'items', '[]'::jsonb)) > 20)
  ) then
    raise exception 'door interior must be a list of at most 20 items' using errcode = '23514';
  end if;

  if exists (
    with drawer_refs as (
      select (s.value->>'drawer_id')::uuid as drawer_id
      from jsonb_array_elements(p_sections) as s(value)
      where s.value->>'kind' = 'drawer'
      union all
      select (i.value->>'drawer_id')::uuid
      from jsonb_array_elements(p_sections) as s(value)
      cross join lateral jsonb_array_elements(coalesce(s.value->'items', '[]'::jsonb)) as i(value)
      where s.value->>'kind' = 'door' and i.value->>'kind' = 'drawer'
    )
    select 1 from drawer_refs r left join public.drawers d on d.id = r.drawer_id
    where d.id is null or not d.is_active or p_cabinet_type = 'upper'
  ) then
    raise exception 'drawer missing, inactive or not allowed' using errcode = '23514';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(v_accessories) as x(accessory_id uuid, quantity integer)
    left join public.accessories a on a.id = x.accessory_id
    where a.id is null or not a.is_active
  ) or exists (
    select 1 from jsonb_to_recordset(v_accessories) as x(accessory_id uuid) group by x.accessory_id having count(*) > 1
  ) then
    raise exception 'accessory missing, inactive or listed twice' using errcode = '23514';
  end if;

  insert into public.cabinets (name, cabinet_type, width_mm, depth_mm, height_mm)
  values (p_name, p_cabinet_type, p_width_mm, p_depth_mm, p_height_mm)
  returning id into v_id;

  insert into public.cabinet_sections (cabinet_id, position, kind, drawer_id, leaf_count)
  select v_id, e.ord::integer, s.kind,
    case when s.kind = 'drawer' then s.drawer_id end,
    case when s.kind = 'door' then s.leaf_count end
  from jsonb_array_elements(p_sections) with ordinality as e(value, ord)
  cross join lateral jsonb_to_record(e.value) as s(kind text, drawer_id uuid, leaf_count integer);

  insert into public.cabinet_door_items (cabinet_id, section_position, position, kind, shelf_count, drawer_id)
  select v_id, e.ord::integer, i.ord::integer, x.kind,
    case when x.kind = 'shelf' then x.shelf_count end,
    case when x.kind = 'drawer' then x.drawer_id end
  from jsonb_array_elements(p_sections) with ordinality as e(value, ord)
  cross join lateral jsonb_array_elements(coalesce(e.value->'items', '[]'::jsonb)) with ordinality as i(value, ord)
  cross join lateral jsonb_to_record(i.value) as x(kind text, shelf_count integer, drawer_id uuid)
  where e.value->>'kind' = 'door';

  insert into public.cabinet_accessories (cabinet_id, accessory_id, quantity)
  select v_id, x.accessory_id, x.quantity
  from jsonb_to_recordset(v_accessories) as x(accessory_id uuid, quantity integer);

  return v_id;
end;
$$;

revoke all on function public.create_cabinet(text, text, integer, integer, integer, jsonb, jsonb) from public, anon;
grant execute on function public.create_cabinet(text, text, integer, integer, integer, jsonb, jsonb) to authenticated, service_role;
