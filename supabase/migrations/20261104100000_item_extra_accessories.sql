create table public.quote_item_accessories (
  quote_id uuid not null,
  position integer not null,
  accessory_id uuid not null references public.accessories (id) on delete restrict,
  quantity integer not null check (quantity between 1 and 999),
  primary key (quote_id, position, accessory_id),
  foreign key (quote_id, position) references public.quote_items (quote_id, position) on delete cascade
);

create index quote_item_accessories_accessory on public.quote_item_accessories (accessory_id);

alter table public.quote_item_accessories enable row level security;

create policy "quote_item_accessories: read" on public.quote_item_accessories for select
  to authenticated using (exists (select 1 from public.quotes q where q.id = quote_item_accessories.quote_id));

revoke all on public.quote_item_accessories from anon, authenticated;
grant select on public.quote_item_accessories to authenticated;
grant select, insert, update, delete on public.quote_item_accessories to service_role;

create or replace function public.save_quote(p_id uuid, p_fields jsonb, p_items jsonb, p_custom jsonb default '[]'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client uuid := (p_fields->>'client_id')::uuid;
  v_custom_before jsonb[];
  v_extras_before jsonb;
begin
  perform public.lock_editable_quote(p_id);
  v_extras_before := (
    select coalesce(jsonb_object_agg(x.accessory_id, x.n), '{}'::jsonb)
    from (select qa.accessory_id, sum(qa.quantity) as n from public.quote_item_accessories qa where qa.quote_id = p_id group by 1) x
  );
  v_custom_before := array(select public.custom_cabinet_signature(c.id) from public.quote_custom_cabinets c where c.quote_id = p_id);
  if v_client is not null and not exists (select 1 from public.clients c where c.id = v_client and public.can_view_client(c.id)) then
    raise exception 'missing client' using errcode = '23514';
  end if;
  if v_client is null and coalesce((p_fields->>'save_client')::boolean, false) and btrim(coalesce(p_fields->>'client_name', '')) <> '' then
    insert into public.clients (name, phone, email, address, created_by)
    values (btrim(p_fields->>'client_name'), btrim(coalesce(p_fields->>'client_phone', '')), btrim(coalesce(p_fields->>'client_email', '')), btrim(coalesce(p_fields->>'client_address', '')), auth.uid())
    returning id into v_client;
  elsif v_client is not null and btrim(coalesce(p_fields->>'client_name', '')) <> '' then
    update public.clients set
      name = btrim(p_fields->>'client_name'),
      phone = btrim(coalesce(p_fields->>'client_phone', '')),
      email = btrim(coalesce(p_fields->>'client_email', '')),
      address = btrim(coalesce(p_fields->>'client_address', ''))
    where id = v_client;
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 200 then
    raise exception 'items must be a list of at most 200 cabinets' using errcode = '23514';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as e(value)
    where e.value ? 'extra_accessories' and (jsonb_typeof(e.value->'extra_accessories') <> 'array' or jsonb_array_length(e.value->'extra_accessories') > 50)
  ) or exists (
    select 1 from jsonb_array_elements(p_items) as e(value)
    cross join lateral jsonb_array_elements(coalesce(e.value->'extra_accessories', '[]'::jsonb)) as x(value)
    left join public.accessories a on a.id = (x.value->>'accessory_id')::uuid
    where a.id is null
      or coalesce((x.value->>'quantity')::integer, 0) not between 1 and 999
      or (not a.is_active and not exists (select 1 from public.quote_item_accessories qa where qa.quote_id = p_id and qa.accessory_id = a.id))
  ) or exists (
    select 1 from jsonb_array_elements(p_items) with ordinality as e(value, ord)
    cross join lateral jsonb_array_elements(coalesce(e.value->'extra_accessories', '[]'::jsonb)) as x(value)
    group by e.ord, x.value->>'accessory_id' having count(*) > 1
  ) then
    raise exception 'extra accessories must exist, be listed once per cabinet and have a quantity of 1–999' using errcode = '23514';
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

  if exists (
    select 1 from public.material_finish_ids(p_fields, p_items) as m(finish_id)
    left join public.front_finishes f on f.id = m.finish_id
    where f.id is null or (not f.is_active and m.finish_id not in (select public.quote_finish_ids(p_id)))
  ) then
    raise exception 'missing or withdrawn front finish' using errcode = '23514';
  end if;

  if not public.has_permission('quotes.margin_discount') and exists (
    select 1 from public.quotes q
    where q.id = p_id
      and (q.coefficient <> (p_fields->>'coefficient')::numeric or q.discount_pct <> coalesce((p_fields->>'discount_pct')::numeric, 0)
        or q.architect_commission_pct <> coalesce((p_fields->>'architect_commission_pct')::numeric, q.architect_commission_pct))
  ) then
    raise exception 'changing the coefficient or discount needs quotes.margin_discount' using errcode = '42501';
  end if;

  update public.quotes set
    name = btrim(p_fields->>'name'),
    client_name = btrim(coalesce(p_fields->>'client_name', '')),
    client_phone = btrim(coalesce(p_fields->>'client_phone', '')),
    client_address = btrim(coalesce(p_fields->>'client_address', '')),
    client_email = btrim(coalesce(p_fields->>'client_email', client_email)),
    client_id = case when p_fields ? 'client_id' or v_client is not null then v_client else client_id end,
    start_date = coalesce((p_fields->>'start_date')::date, start_date),
    due_date = case when p_fields ? 'due_date' then (p_fields->>'due_date')::date else due_date end,
    plate_category_id = (p_fields->>'plate_category_id')::uuid,
    back_plate_id = (p_fields->>'back_plate_id')::uuid,
    front_plate_id = (p_fields->>'front_plate_id')::uuid,
    front_finish_id = (p_fields->>'front_finish_id')::uuid,
    group_materials = coalesce(p_fields->'group_materials', '{}'::jsonb),
    worktop_category_id = (p_fields->>'worktop_category_id')::uuid,
    worktop_m = (p_fields->>'worktop_m')::numeric,
    coefficient = (p_fields->>'coefficient')::numeric,
    discount_pct = coalesce((p_fields->>'discount_pct')::numeric, 0),
    architect_commission_pct = coalesce((p_fields->>'architect_commission_pct')::numeric, architect_commission_pct),
    edge_banding_price = coalesce((p_fields->>'edge_banding_price')::numeric, edge_banding_price),
    pvc_edge_price = coalesce((p_fields->>'pvc_edge_price')::numeric, pvc_edge_price),
    panel_cutting_price = coalesce((p_fields->>'panel_cutting_price')::numeric, panel_cutting_price),
    thick_banding_price = coalesce((p_fields->>'thick_banding_price')::numeric, thick_banding_price),
    panel_gluing_price = coalesce((p_fields->>'panel_gluing_price')::numeric, panel_gluing_price),
    thick_banding_m = coalesce((p_fields->>'thick_banding_m')::numeric, thick_banding_m),
    panel_gluing_m2 = coalesce((p_fields->>'panel_gluing_m2')::numeric, panel_gluing_m2),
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
  if not public.has_permission('quotes.custom_cabinet') and exists (
    select 1 from (
      select public.custom_cabinet_signature(c.id) as signature, count(*) as n
      from public.quote_custom_cabinets c where c.quote_id = p_id group by 1
    ) a
    where a.n > (select count(*) from unnest(v_custom_before) as b(signature) where b.signature = a.signature)
  ) then
    raise exception 'adding or changing custom cabinets needs quotes.custom_cabinet' using errcode = '42501';
  end if;
  insert into public.quote_items (quote_id, position, cabinet_id, wall, offset_mm, island_side, height_mm, host_position, materials)
  select p_id, e.ord::integer, x.cabinet_id, x.wall, x.offset_mm, x.island_side, x.height_mm, x.host_position, coalesce(x.materials, '{}'::jsonb)
  from jsonb_array_elements(p_items) with ordinality as e(value, ord)
  cross join lateral jsonb_to_record(e.value) as x(cabinet_id uuid, wall text, offset_mm integer, island_side text, height_mm integer, host_position integer, materials jsonb);
  insert into public.quote_item_accessories (quote_id, position, accessory_id, quantity)
  select p_id, e.ord::integer, (x.value->>'accessory_id')::uuid, (x.value->>'quantity')::integer
  from jsonb_array_elements(p_items) with ordinality as e(value, ord)
  cross join lateral jsonb_array_elements(coalesce(e.value->'extra_accessories', '[]'::jsonb)) as x(value);
  if not public.has_permission('quotes.extra_accessories') and exists (
    select 1 from (select qa.accessory_id, sum(qa.quantity) as n from public.quote_item_accessories qa where qa.quote_id = p_id group by 1) a
    where a.n > coalesce((v_extras_before->>a.accessory_id::text)::integer, 0)
  ) then
    raise exception 'adding extra accessories needs quotes.extra_accessories' using errcode = '42501';
  end if;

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
    name, client_name, client_phone, client_address, client_email, client_id, created_by, copied_from, plate_category_id, worktop_category_id,
    worktop_m, coefficient, discount_pct, lower_height_mm, upper_height_mm, room_width_mm, room_length_mm, room_height_mm,
    island_x_mm, island_y_mm, island_rotation, edge_banding_price, pvc_edge_price, panel_cutting_price, services_vat_rate,
    back_plate_id, front_plate_id, front_finish_id, group_materials, thick_banding_price, panel_gluing_price, thick_banding_m, panel_gluing_m2,
    architect_commission_pct, factory_discount_pct, installation_pct, customer_service_pct
  )
  select public.copy_name(name), client_name, client_phone, client_address, client_email, client_id, auth.uid(), id, plate_category_id, worktop_category_id,
    worktop_m, coefficient, discount_pct, lower_height_mm, upper_height_mm, room_width_mm, room_length_mm, room_height_mm,
    island_x_mm, island_y_mm, island_rotation, edge_banding_price, pvc_edge_price, panel_cutting_price, services_vat_rate,
    back_plate_id, front_plate_id, front_finish_id, group_materials, thick_banding_price, panel_gluing_price, thick_banding_m, panel_gluing_m2,
    architect_commission_pct, factory_discount_pct, installation_pct, customer_service_pct
  from public.quotes where id = p_id
  returning id into v_id;
  insert into public.quote_items (quote_id, position, cabinet_id, wall, offset_mm, island_side, height_mm, host_position, materials)
  select v_id, position, cabinet_id, wall, offset_mm, island_side, height_mm, host_position, materials from public.quote_items where quote_id = p_id;
  insert into public.quote_item_accessories (quote_id, position, accessory_id, quantity)
  select v_id, position, accessory_id, quantity from public.quote_item_accessories where quote_id = p_id;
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
          select qia.accessory_id from public.quote_item_accessories qia where qia.quote_id = p_id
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
      'finishes', coalesce((
        select jsonb_object_agg(x.finish_id, public.front_finish_prices_on(x.finish_id, q.price_date))
        from (select distinct f.finish_id from public.quote_finish_ids(p_id) as f(finish_id) join public.front_finishes c on c.id = f.finish_id) x
      ), '{}'::jsonb),
      'plates', coalesce((
        select jsonb_object_agg(p.plate_id, public.plate_m2_price_on(p.plate_id, q.price_date))
        from (select distinct x.plate_id from public.quote_plate_ids(p_id) as x(plate_id) join public.plate_categories c on c.id = x.plate_id) p
      ), '{}'::jsonb)
    )
  where q.id = p_id;
end;
$$;
