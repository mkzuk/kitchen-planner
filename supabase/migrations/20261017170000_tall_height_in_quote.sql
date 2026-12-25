alter table public.quote_items add column height_mm integer check (height_mm between 1200 and 2800);

update public.quote_items qi set height_mm = coalesce(c.height_mm, 2100)
from public.cabinets c
where c.id = qi.cabinet_id and c.cabinet_type = 'tall';

drop function public.create_cabinet(text, text, integer, integer, integer, jsonb, jsonb, boolean);
alter table public.cabinets drop constraint cabinets_height_only_tall;
alter table public.cabinets drop column height_mm;

-- Cabinets are immutable after creation, so they are only created through this function.
create function public.create_cabinet(
  p_name text,
  p_cabinet_type text,
  p_width_mm integer,
  p_depth_mm integer,
  p_sections jsonb,
  p_accessories jsonb,
  p_listed boolean default true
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

  insert into public.cabinets (name, cabinet_type, width_mm, depth_mm, listed)
  values (p_name, p_cabinet_type, p_width_mm, p_depth_mm, coalesce(p_listed, true))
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

revoke all on function public.create_cabinet(text, text, integer, integer, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.create_cabinet(text, text, integer, integer, jsonb, jsonb, boolean) to authenticated, service_role;

create or replace function public.save_quote(p_id uuid, p_fields jsonb, p_items jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.lock_editable_quote(p_id);
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 200 then
    raise exception 'items must be a list of at most 200 cabinets' using errcode = '23514';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_items) as x(cabinet_id uuid)
    left join public.cabinets c on c.id = x.cabinet_id
    where c.id is null
      or (not c.is_active and not exists (select 1 from public.quote_items qi where qi.quote_id = p_id and qi.cabinet_id = c.id))
  ) or exists (
    select 1 from public.quotes q
    left join public.plate_categories p on p.id = (p_fields->>'plate_category_id')::uuid
    left join public.worktop_categories w on w.id = (p_fields->>'worktop_category_id')::uuid
    where q.id = p_id and (
      (p_fields->>'plate_category_id' is not null and (p.id is null or (not p.is_active and p.id is distinct from q.plate_category_id)))
      or (p_fields->>'worktop_category_id' is not null and (w.id is null or (not w.is_active and w.id is distinct from q.worktop_category_id)))
    )
  ) then
    raise exception 'missing or withdrawn dictionary entry' using errcode = '23514';
  end if;

  update public.quotes set
    name = btrim(p_fields->>'name'),
    client_name = btrim(coalesce(p_fields->>'client_name', '')),
    client_phone = btrim(coalesce(p_fields->>'client_phone', '')),
    client_address = btrim(coalesce(p_fields->>'client_address', '')),
    plate_category_id = (p_fields->>'plate_category_id')::uuid,
    worktop_category_id = (p_fields->>'worktop_category_id')::uuid,
    worktop_m = (p_fields->>'worktop_m')::numeric,
    coefficient = (p_fields->>'coefficient')::numeric,
    lower_height_mm = (p_fields->>'lower_height_mm')::integer,
    upper_height_mm = (p_fields->>'upper_height_mm')::integer,
    room_width_mm = (p_fields->>'room_width_mm')::integer,
    room_length_mm = (p_fields->>'room_length_mm')::integer,
    room_height_mm = (p_fields->>'room_height_mm')::integer,
    price_date = coalesce((p_fields->>'price_date')::date, price_date),
    island_x_mm = (p_fields->>'island_x_mm')::integer,
    island_y_mm = (p_fields->>'island_y_mm')::integer,
    island_rotation = coalesce((p_fields->>'island_rotation')::smallint, 0)
  where id = p_id;

  delete from public.quote_items where quote_id = p_id;
  insert into public.quote_items (quote_id, position, cabinet_id, wall, offset_mm, island_side, height_mm)
  select p_id, e.ord::integer, x.cabinet_id, x.wall, x.offset_mm, x.island_side, x.height_mm
  from jsonb_array_elements(p_items) with ordinality as e(value, ord)
  cross join lateral jsonb_to_record(e.value) as x(cabinet_id uuid, wall text, offset_mm integer, island_side text, height_mm integer);

  if exists (
    select 1 from public.quote_items qi
    join public.cabinets c on c.id = qi.cabinet_id
    where qi.quote_id = p_id and (c.cabinet_type = 'tall') <> (qi.height_mm is not null)
  ) then
    raise exception 'tall cabinets need their own height, other cabinets use the quote heights' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.quote_items qi
    join public.cabinets c on c.id = qi.cabinet_id
    join public.quotes q on q.id = qi.quote_id
    where qi.quote_id = p_id and qi.island_side is not null and (c.cabinet_type <> 'lower' or q.island_x_mm is null)
  ) then
    raise exception 'only lower cabinets can stand on an existing island' using errcode = 'P0I01';
  end if;
end;
$$;

create or replace function public.copy_quote(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.has_permission('quotes.own')
    or not public.has_permission('quotes.from_existing')
    or not exists (select 1 from public.quotes q where q.id = p_id and public.can_view_quote(q.created_by)) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  insert into public.quotes (
    name, client_name, client_phone, client_address, created_by, copied_from, plate_category_id, worktop_category_id,
    worktop_m, coefficient, lower_height_mm, upper_height_mm, room_width_mm, room_length_mm, room_height_mm,
    island_x_mm, island_y_mm, island_rotation
  )
  select name || ' (kopia)', client_name, client_phone, client_address, auth.uid(), id, plate_category_id, worktop_category_id,
    worktop_m, coefficient, lower_height_mm, upper_height_mm, room_width_mm, room_length_mm, room_height_mm,
    island_x_mm, island_y_mm, island_rotation
  from public.quotes where id = p_id
  returning id into v_id;
  insert into public.quote_items (quote_id, position, cabinet_id, wall, offset_mm, island_side, height_mm)
  select v_id, position, cabinet_id, wall, offset_mm, island_side, height_mm from public.quote_items where quote_id = p_id;
  return v_id;
end;
$$;
