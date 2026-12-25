alter table public.quotes
  add column back_plate_id uuid references public.plate_categories (id),
  add column front_plate_id uuid references public.plate_categories (id),
  add column group_materials jsonb not null default '{}'::jsonb check (jsonb_typeof(group_materials) = 'object');

alter table public.quote_items
  add column materials jsonb not null default '{}'::jsonb check (jsonb_typeof(materials) = 'object');

create function public.valid_group_materials(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'object' and not exists (
    select 1 from jsonb_each(p) as g(key, value)
    where g.key not in ('lower', 'upper', 'tall', 'topper') or jsonb_typeof(g.value) <> 'object'
      or exists (select 1 from jsonb_each(g.value) as r(key, value) where r.key not in ('carcass', 'back', 'front') or jsonb_typeof(r.value) <> 'string')
  );
$$;

create function public.valid_item_materials(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'object' and not exists (
    select 1 from jsonb_each(p) as r(key, value)
    where r.key not in ('carcass', 'back', 'front', 'parts')
      or (r.key <> 'parts' and jsonb_typeof(r.value) <> 'string')
      or (r.key = 'parts' and (jsonb_typeof(r.value) <> 'object'
        or (select count(*) from jsonb_object_keys(r.value)) > 100
        or exists (select 1 from jsonb_each(r.value) as x(key, value) where jsonb_typeof(x.value) <> 'string')))
  );
$$;

-- Every plate chosen in the materials of a save_quote payload (not the main carcass plate or custom panels).
create function public.material_plate_ids(p_fields jsonb, p_items jsonb)
returns setof uuid
language sql
immutable
set search_path = ''
as $$
  select (p_fields->>'back_plate_id')::uuid where p_fields->>'back_plate_id' is not null
  union select (r.value #>> '{}')::uuid from jsonb_each(coalesce(p_fields->'group_materials', '{}'::jsonb)) as g(key, value), jsonb_each(g.value) as r(key, value)
  union select (p_fields->>'front_plate_id')::uuid where p_fields->>'front_plate_id' is not null
  union select (r.value #>> '{}')::uuid from jsonb_array_elements(p_items) as e(value), jsonb_each(coalesce(e.value->'materials', '{}'::jsonb)) as r(key, value) where r.key <> 'parts'
  union select (x.value #>> '{}')::uuid from jsonb_array_elements(p_items) as e(value), jsonb_each(coalesce(e.value->'materials'->'parts', '{}'::jsonb)) as x(key, value);
$$;

create function public.quote_plate_ids(p_quote uuid)
returns setof uuid
language sql
stable
set search_path = ''
as $$
  select q.plate_category_id from public.quotes q where q.id = p_quote and q.plate_category_id is not null
  union select m from public.quotes q,
    lateral public.material_plate_ids(
      jsonb_build_object('back_plate_id', q.back_plate_id, 'front_plate_id', q.front_plate_id, 'group_materials', q.group_materials),
      coalesce((select jsonb_agg(jsonb_build_object('materials', qi.materials)) from public.quote_items qi where qi.quote_id = q.id), '[]'::jsonb)
    ) as m
    where q.id = p_quote
  union select qp.plate_category_id from public.quote_custom_panels qp
    join public.quote_custom_cabinets qc on qc.id = qp.custom_id where qc.quote_id = p_quote;
$$;

revoke all on function public.valid_group_materials(jsonb), public.valid_item_materials(jsonb), public.material_plate_ids(jsonb, jsonb), public.quote_plate_ids(uuid) from public, anon, authenticated;

create or replace function public.save_quote(p_id uuid, p_fields jsonb, p_items jsonb, p_custom jsonb default '[]'::jsonb)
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
  p_custom := coalesce(p_custom, '[]'::jsonb);
  if jsonb_typeof(p_custom) is distinct from 'array' or jsonb_array_length(p_custom) > 50
    or exists (
      select 1 from jsonb_array_elements(p_custom) as c(value)
      where btrim(coalesce(c.value->>'name', '')) = ''
        or jsonb_typeof(coalesce(c.value->'accessories', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(c.value->'accessories', '[]'::jsonb)) > 200
        or jsonb_typeof(coalesce(c.value->'drawers', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(c.value->'drawers', '[]'::jsonb)) > 200
        or jsonb_typeof(coalesce(c.value->'panels', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(c.value->'panels', '[]'::jsonb)) > 500
    ) then
    raise exception 'custom cabinets need a name and at most 200 accessories, 200 drawers and 500 panels each' using errcode = '23514';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_custom) with ordinality as c(value, ord)
    cross join lateral jsonb_to_recordset(coalesce(c.value->'accessories', '[]'::jsonb)) as x(accessory_id uuid, quantity integer)
    left join public.accessories a on a.id = x.accessory_id
    where a.id is null or coalesce(x.quantity, 0) < 1
      or (not a.is_active and not exists (
        select 1 from public.quote_custom_accessories qa join public.quote_custom_cabinets qc on qc.id = qa.custom_id
        where qc.quote_id = p_id and qa.accessory_id = a.id))
  ) or exists (
    select 1 from jsonb_array_elements(p_custom) with ordinality as c(value, ord)
    cross join lateral jsonb_to_recordset(coalesce(c.value->'accessories', '[]'::jsonb)) as x(accessory_id uuid)
    group by c.ord, x.accessory_id having count(*) > 1
  ) or exists (
    select 1 from jsonb_array_elements(p_custom) with ordinality as c(value, ord)
    cross join lateral jsonb_to_recordset(coalesce(c.value->'drawers', '[]'::jsonb)) as x(drawer_id uuid, quantity integer)
    left join public.drawers d on d.id = x.drawer_id
    where d.id is null or coalesce(x.quantity, 0) < 1
      or (not d.is_active and not exists (
        select 1 from public.quote_custom_drawers qd join public.quote_custom_cabinets qc on qc.id = qd.custom_id
        where qc.quote_id = p_id and qd.drawer_id = d.id))
  ) or exists (
    select 1 from jsonb_array_elements(p_custom) with ordinality as c(value, ord)
    cross join lateral jsonb_to_recordset(coalesce(c.value->'drawers', '[]'::jsonb)) as x(drawer_id uuid)
    group by c.ord, x.drawer_id having count(*) > 1
  ) or exists (
    select 1 from jsonb_array_elements(p_custom) as c(value)
    cross join lateral jsonb_to_recordset(coalesce(c.value->'panels', '[]'::jsonb)) as x(plate_category_id uuid, length_mm integer, width_mm integer, quantity integer)
    left join public.plate_categories p on p.id = x.plate_category_id
    where p.id is null or coalesce(x.quantity, 0) < 1
      or coalesce(x.length_mm, 0) not between 1 and 5000 or coalesce(x.width_mm, 0) not between 1 and 5000
      or (not p.is_active and not exists (
        select 1 from public.quote_custom_panels qp join public.quote_custom_cabinets qc on qc.id = qp.custom_id
        where qc.quote_id = p_id and qp.plate_category_id = p.id))
  ) then
    raise exception 'custom cabinet entries must exist, be listed once, have a quantity of at least 1 and panels of 1–5000 mm' using errcode = '23514';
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
      (p_fields->>'plate_category_id' is not null and (p.id is null or (not p.is_active and p.id not in (select public.quote_plate_ids(p_id)))))
      or (p_fields->>'worktop_category_id' is not null and (w.id is null or (not w.is_active and w.id is distinct from q.worktop_category_id)))
    )
  ) then
    raise exception 'missing or withdrawn dictionary entry' using errcode = '23514';
  end if;

  if not public.valid_group_materials(coalesce(p_fields->'group_materials', '{}'::jsonb))
    or exists (select 1 from jsonb_array_elements(p_items) as e(value) where not public.valid_item_materials(coalesce(e.value->'materials', '{}'::jsonb)))
  then
    raise exception 'materials are set per cabinet group (lower, upper, tall, topper) and role (carcass, back, front), or per cabinet part' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.material_plate_ids(p_fields, p_items) as m(plate_id)
    left join public.plate_categories p on p.id = m.plate_id
    where p.id is null or (not p.is_active and m.plate_id not in (select public.quote_plate_ids(p_id)))
  ) then
    raise exception 'missing or withdrawn plate' using errcode = '23514';
  end if;

  if not public.has_permission('quotes.margin_discount') and exists (
    select 1 from public.quotes q
    where q.id = p_id
      and (q.coefficient <> (p_fields->>'coefficient')::numeric or q.discount_pct <> coalesce((p_fields->>'discount_pct')::numeric, 0))
  ) then
    raise exception 'changing the coefficient or discount needs quotes.margin_discount' using errcode = '42501';
  end if;

  update public.quotes set
    name = btrim(p_fields->>'name'),
    client_name = btrim(coalesce(p_fields->>'client_name', '')),
    client_phone = btrim(coalesce(p_fields->>'client_phone', '')),
    client_address = btrim(coalesce(p_fields->>'client_address', '')),
    plate_category_id = (p_fields->>'plate_category_id')::uuid,
    back_plate_id = (p_fields->>'back_plate_id')::uuid,
    front_plate_id = (p_fields->>'front_plate_id')::uuid,
    group_materials = coalesce(p_fields->'group_materials', '{}'::jsonb),
    worktop_category_id = (p_fields->>'worktop_category_id')::uuid,
    worktop_m = (p_fields->>'worktop_m')::numeric,
    coefficient = (p_fields->>'coefficient')::numeric,
    discount_pct = coalesce((p_fields->>'discount_pct')::numeric, 0),
    edge_banding_price = coalesce((p_fields->>'edge_banding_price')::numeric, edge_banding_price),
    pvc_edge_price = coalesce((p_fields->>'pvc_edge_price')::numeric, pvc_edge_price),
    panel_cutting_price = coalesce((p_fields->>'panel_cutting_price')::numeric, panel_cutting_price),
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
  delete from public.quote_custom_cabinets where quote_id = p_id;
  perform public.insert_custom_cabinets(p_id, p_custom);
  insert into public.quote_items (quote_id, position, cabinet_id, wall, offset_mm, island_side, height_mm, host_position, materials)
  select p_id, e.ord::integer, x.cabinet_id, x.wall, x.offset_mm, x.island_side, x.height_mm, x.host_position, coalesce(x.materials, '{}'::jsonb)
  from jsonb_array_elements(p_items) with ordinality as e(value, ord)
  cross join lateral jsonb_to_record(e.value) as x(cabinet_id uuid, wall text, offset_mm integer, island_side text, height_mm integer, host_position integer, materials jsonb);

  if exists (
    select 1 from public.quote_items qi
    join public.cabinets c on c.id = qi.cabinet_id
    where qi.quote_id = p_id and (
      (c.cabinet_type in ('tall', 'topper') and qi.height_mm is null)
      or (c.cabinet_type = 'tall' and qi.height_mm not between 1200 and 2800)
      or (c.cabinet_type = 'topper' and qi.height_mm not between 150 and 1200)
      or (c.cabinet_type = 'lower' and qi.height_mm not between 300 and 1200)
      or (c.cabinet_type = 'upper' and qi.height_mm not between 200 and 1200)
    )
  ) then
    raise exception 'tall cabinets need 1200–2800 mm and toppers 150–1200 mm; a lower or upper override must be 300–1200 or 200–1200 mm' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.quote_items qi
    join public.cabinets c on c.id = qi.cabinet_id
    left join public.quote_items host on host.quote_id = qi.quote_id and host.position = qi.host_position
    left join public.cabinets hc on hc.id = host.cabinet_id
    where qi.quote_id = p_id and (
      (c.cabinet_type = 'topper' and (qi.wall is not null or qi.island_side is not null))
      or (qi.host_position is not null and (c.cabinet_type <> 'topper' or hc.cabinet_type is null or hc.cabinet_type not in ('lower', 'upper')))
    )
  ) or exists (
    select 1 from public.quote_items qi
    where qi.quote_id = p_id and qi.host_position is not null
    group by qi.host_position having count(*) > 1
  ) then
    raise exception 'a topper stands only on one lower or upper cabinet of the quote, which holds at most one topper' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.quote_items qi
    join public.cabinets c on c.id = qi.cabinet_id
    join public.quotes q on q.id = qi.quote_id
    where qi.quote_id = p_id and qi.island_side is not null and (c.cabinet_type <> 'lower' or q.island_x_mm is null)
  ) then
    raise exception 'only lower cabinets can stand on an existing island' using errcode = 'P0I01';
  end if;

  insert into public.quote_saves (quote_id, saved_by, saved_by_email)
  values (p_id, auth.uid(), coalesce((select email from public.profiles where id = auth.uid()), ''));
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
    worktop_m, coefficient, discount_pct, lower_height_mm, upper_height_mm, room_width_mm, room_length_mm, room_height_mm,
    island_x_mm, island_y_mm, island_rotation, edge_banding_price, pvc_edge_price, panel_cutting_price, services_vat_rate,
    back_plate_id, front_plate_id, group_materials
  )
  select name || ' (kopia)', client_name, client_phone, client_address, auth.uid(), id, plate_category_id, worktop_category_id,
    worktop_m, coefficient, discount_pct, lower_height_mm, upper_height_mm, room_width_mm, room_length_mm, room_height_mm,
    island_x_mm, island_y_mm, island_rotation, edge_banding_price, pvc_edge_price, panel_cutting_price, services_vat_rate,
    back_plate_id, front_plate_id, group_materials
  from public.quotes where id = p_id
  returning id into v_id;
  insert into public.quote_items (quote_id, position, cabinet_id, wall, offset_mm, island_side, height_mm, host_position, materials)
  select v_id, position, cabinet_id, wall, offset_mm, island_side, height_mm, host_position, materials from public.quote_items where quote_id = p_id;
  perform public.insert_custom_cabinets(v_id, coalesce((
    select jsonb_agg(jsonb_build_object(
      'name', qc.name,
      'accessories', coalesce((select jsonb_agg(jsonb_build_object('accessory_id', a.accessory_id, 'quantity', a.quantity)) from public.quote_custom_accessories a where a.custom_id = qc.id), '[]'::jsonb),
      'drawers', coalesce((select jsonb_agg(jsonb_build_object('drawer_id', d.drawer_id, 'quantity', d.quantity)) from public.quote_custom_drawers d where d.custom_id = qc.id), '[]'::jsonb),
      'panels', coalesce((select jsonb_agg(jsonb_build_object('plate_category_id', p.plate_category_id, 'length_mm', p.length_mm, 'width_mm', p.width_mm, 'quantity', p.quantity, 'edges_length', p.edges_length, 'edges_width', p.edges_width) order by p.position) from public.quote_custom_panels p where p.custom_id = qc.id), '[]'::jsonb)
    ) order by qc.position)
    from public.quote_custom_cabinets qc where qc.quote_id = p_id
  ), '[]'::jsonb));
  return v_id;
end;
$$;

create or replace function public.archive_quote(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.lock_editable_quote(p_id);
  update public.quotes q set
    status = 'archived',
    archived_at = now(),
    frozen_prices = jsonb_build_object(
      'accessories', coalesce((
        select jsonb_object_agg(a.accessory_id, public.accessory_prices_on(a.accessory_id, q.price_date))
        from (
          select ca.accessory_id from public.quote_items qi
          join public.cabinet_accessories ca on ca.cabinet_id = qi.cabinet_id where qi.quote_id = p_id
          union
          select da.accessory_id from public.quote_items qi
          join public.cabinet_sections cs on cs.cabinet_id = qi.cabinet_id
          join public.drawer_accessories da on da.drawer_id = cs.drawer_id where qi.quote_id = p_id
          union
          select da.accessory_id from public.quote_items qi
          join public.cabinet_door_items di on di.cabinet_id = qi.cabinet_id
          join public.drawer_accessories da on da.drawer_id = di.drawer_id where qi.quote_id = p_id
          union
          select qa.accessory_id from public.quote_custom_cabinets qc
          join public.quote_custom_accessories qa on qa.custom_id = qc.id where qc.quote_id = p_id
          union
          select da.accessory_id from public.quote_custom_cabinets qc
          join public.quote_custom_drawers qd on qd.custom_id = qc.id
          join public.drawer_accessories da on da.drawer_id = qd.drawer_id where qc.quote_id = p_id
        ) a
      ), '{}'::jsonb),
      'plate', case when q.plate_category_id is null then null else public.plate_m2_price_on(q.plate_category_id, q.price_date) end,
      'worktop', case when q.worktop_category_id is null then null else public.worktop_prices_on(q.worktop_category_id, q.price_date) end,
      'plates', coalesce((
        select jsonb_object_agg(p.plate_id, public.plate_m2_price_on(p.plate_id, q.price_date))
        from (select distinct x.plate_id from public.quote_plate_ids(p_id) as x(plate_id) join public.plate_categories c on c.id = x.plate_id) p
      ), '{}'::jsonb)
    )
  where q.id = p_id;
end;
$$;
