create table public.quote_panels (
  quote_id uuid not null references public.quotes (id) on delete cascade,
  position integer not null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  length_mm integer not null check (length_mm between 10 and 3000),
  width_mm integer not null check (width_mm between 10 and 3000),
  quantity integer not null check (quantity between 1 and 999),
  edges_length smallint not null check (edges_length between 0 and 2),
  edges_width smallint not null check (edges_width between 0 and 2),
  role text not null check (role in ('carcass', 'front', 'back', 'drawer')),
  primary key (quote_id, position)
);

alter table public.quote_panels enable row level security;

create policy "quote_panels: read" on public.quote_panels for select
  to authenticated using (exists (select 1 from public.quotes q where q.id = quote_panels.quote_id));

revoke all on public.quote_panels from anon, authenticated;
grant select on public.quote_panels to authenticated;
grant select, insert, update, delete on public.quote_panels to service_role;

drop function public.save_quote(uuid, jsonb, jsonb, jsonb, jsonb);

create function public.save_quote(p_id uuid, p_fields jsonb, p_items jsonb, p_custom jsonb default '[]'::jsonb, p_services jsonb default '[]'::jsonb, p_panels jsonb default '[]'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client uuid := (p_fields->>'client_id')::uuid;
  v_custom_before jsonb[];
  v_extras_before jsonb;
  v_prices jsonb;
  v_services_before jsonb[];
  v_frozen_before jsonb;
begin
  perform public.lock_editable_quote(p_id);
  v_extras_before := (select coalesce(jsonb_object_agg(x.accessory_id, x.n), '{}'::jsonb) from public.quote_accessory_excess(p_id) x);
  v_custom_before := array(select public.custom_cabinet_signature(c.id) from public.quote_custom_cabinets c where c.quote_id = p_id);
  v_services_before := array(select jsonb_build_array(s.service_id, s.quantity, s.price, s.vat_rate) from public.quote_services s where s.quote_id = p_id order by 1);
  v_frozen_before := (
    select coalesce(jsonb_agg(jsonb_build_object('cabinet_id', qi.cabinet_id, 'panels', qi.materials->'panels', 'size', jsonb_build_array(qi.width_mm, qi.depth_mm, qi.height_mm))), '[]'::jsonb)
    from public.quote_items qi where qi.quote_id = p_id and qi.materials->'panels_frozen' = 'true'::jsonb
  );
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
    cross join lateral (values ('cabinet', e.value->'extra_accessories'), ('drawer', e.value->'drawer_accessories')) as l(kind, list)
    where l.list is not null and (jsonb_typeof(l.list) <> 'array' or jsonb_array_length(l.list) > 50)
  ) or exists (
    select 1 from jsonb_array_elements(p_items) as e(value)
    cross join lateral (values ('cabinet', e.value->'extra_accessories'), ('drawer', e.value->'drawer_accessories')) as l(kind, list)
    cross join lateral jsonb_array_elements(coalesce(l.list, '[]'::jsonb)) as x(value)
    left join public.accessories a on a.id = (x.value->>'accessory_id')::uuid
    where a.id is null or a.deleted_at is not null
      or coalesce((x.value->>'quantity')::integer, 0) not between 1 and 999
      or (not a.is_active and not exists (select 1 from public.quote_item_accessories qa where qa.quote_id = p_id and qa.accessory_id = a.id)
        and not (l.kind = 'drawer' and exists (
          select 1 from (
            select cabinet_id, drawer_id from public.cabinet_sections where drawer_id is not null
            union all
            select cabinet_id, drawer_id from public.cabinet_door_items where drawer_id is not null
          ) cd
          join public.drawer_accessories da on da.drawer_id = cd.drawer_id
          where cd.cabinet_id = (e.value->>'cabinet_id')::uuid and da.accessory_id = a.id
        )))
  ) or exists (
    select 1 from jsonb_array_elements(p_items) with ordinality as e(value, ord)
    cross join lateral (values ('cabinet', e.value->'extra_accessories'), ('drawer', e.value->'drawer_accessories')) as l(kind, list)
    cross join lateral jsonb_array_elements(coalesce(l.list, '[]'::jsonb)) as x(value)
    group by e.ord, l.kind, x.value->>'accessory_id' having count(*) > 1
  ) then
    raise exception 'extra accessories must exist, be listed once per cabinet and have a quantity of 1–999' using errcode = '23514';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as e(value)
    where jsonb_array_length(e.value->'drawer_accessories') > 0 and coalesce((e.value->>'own_drawer_accessories')::boolean, false) = false
  ) then
    raise exception 'drawer accessories are stored only as the cabinet''s own drawer list' using errcode = '23514';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_items) as x(slide_mm integer)
    where x.slide_mm not in (300, 350, 400, 450, 500, 550, 600)
  ) then
    raise exception 'a drawer slide limit is one of 300, 350, 400, 450, 500, 550 or 600 mm' using errcode = '23514';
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
    where a.id is null or a.deleted_at is not null or coalesce(x.quantity, 0) < 1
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
    where d.id is null or d.deleted_at is not null or coalesce(x.quantity, 0) < 1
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
    where p.id is null or p.deleted_at is not null or coalesce(x.quantity, 0) < 1
      or coalesce(x.length_mm, 0) not between 1 and 5000 or coalesce(x.width_mm, 0) not between 1 and 5000
      or (not p.is_active and not exists (
        select 1 from public.quote_custom_panels qp join public.quote_custom_cabinets qc on qc.id = qp.custom_id
        where qc.quote_id = p_id and qp.plate_category_id = p.id))
  ) then
    raise exception 'custom cabinet entries must exist, be listed once, have a quantity of at least 1 and panels of 1–5000 mm' using errcode = '23514';
  end if;

  p_services := coalesce(p_services, '[]'::jsonb);
  if jsonb_typeof(p_services) is distinct from 'array' or jsonb_array_length(p_services) > 50
    or exists (select 1 from jsonb_array_elements(p_services) as e(value) where jsonb_typeof(e.value) <> 'object')
  then
    raise exception 'extra services must be a list of at most 50 entries' using errcode = '23514';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_services) as x(service_id uuid, quantity numeric, price numeric, vat_rate numeric)
    left join public.services s on s.id = x.service_id
    where s.id is null or s.deleted_at is not null
      or (not s.is_active and not exists (select 1 from public.quote_services qs where qs.quote_id = p_id and qs.service_id = s.id))
      or coalesce(x.quantity, 0) <= 0 or x.quantity > 9999
      or x.price is null or x.price < 0 or x.price > 99999999.99
      or x.vat_rate is null or x.vat_rate < 0 or x.vat_rate > 100
  ) or exists (
    select 1 from jsonb_to_recordset(p_services) as x(service_id uuid) group by x.service_id having count(*) > 1
  ) then
    raise exception 'extra services must exist, be listed once, have a quantity of 0.01–9999, a net price of 0–99999999.99 and a VAT rate of 0–100' using errcode = '23514';
  end if;

  p_panels := coalesce(p_panels, '[]'::jsonb);
  if jsonb_typeof(p_panels) is distinct from 'array' or jsonb_array_length(p_panels) > 100
    or exists (select 1 from jsonb_array_elements(p_panels) as e(value) where jsonb_typeof(e.value) <> 'object')
  then
    raise exception 'extra panels must be a list of at most 100 entries' using errcode = '23514';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_panels) as e(value)
    cross join lateral (
      select
        case when jsonb_typeof(e.value->'name') = 'string' then btrim(e.value->>'name') end as name,
        case when jsonb_typeof(e.value->'length_mm') = 'number' then (e.value->>'length_mm')::numeric end as length_mm,
        case when jsonb_typeof(e.value->'width_mm') = 'number' then (e.value->>'width_mm')::numeric end as width_mm,
        case when jsonb_typeof(e.value->'quantity') = 'number' then (e.value->>'quantity')::numeric end as quantity,
        case when jsonb_typeof(e.value->'edges_length') = 'number' then (e.value->>'edges_length')::numeric end as edges_length,
        case when jsonb_typeof(e.value->'edges_width') = 'number' then (e.value->>'edges_width')::numeric end as edges_width,
        case when jsonb_typeof(e.value->'role') = 'string' then e.value->>'role' end as role
    ) x
    where x.name is null or char_length(x.name) not between 1 and 60
      or x.length_mm is null or x.length_mm <> trunc(x.length_mm) or x.length_mm not between 10 and 3000
      or x.width_mm is null or x.width_mm <> trunc(x.width_mm) or x.width_mm not between 10 and 3000
      or x.quantity is null or x.quantity <> trunc(x.quantity) or x.quantity not between 1 and 999
      or x.edges_length is null or x.edges_length not in (0, 1, 2)
      or x.edges_width is null or x.edges_width not in (0, 1, 2)
      or x.role is null or x.role not in ('carcass', 'front', 'back', 'drawer')
  ) then
    raise exception 'extra panels need a name of 1–60 characters, whole sizes of 10–3000 mm, a quantity of 1–999, 0–2 banded edges along the length and the width, and a carcass, front, back or drawer material' using errcode = '23514';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_items) as x(cabinet_id uuid)
    left join public.cabinets c on c.id = x.cabinet_id
    where c.id is null or c.deleted_at is not null
      or (not c.is_active and not exists (select 1 from public.quote_items qi where qi.quote_id = p_id and qi.cabinet_id = c.id))
  ) or exists (
    select 1 from public.quotes q
    left join public.plate_categories p on p.id = (p_fields->>'plate_category_id')::uuid
    left join public.worktop_categories w on w.id = (p_fields->>'worktop_category_id')::uuid
    where q.id = p_id and (
      (p_fields->>'plate_category_id' is not null and (p.id is null or p.deleted_at is not null or (not p.is_active and p.id not in (select public.quote_plate_ids(p_id)))))
      or (p_fields->>'worktop_category_id' is not null and (w.id is null or w.deleted_at is not null or (not w.is_active and w.id is distinct from q.worktop_category_id)))
    )
  ) then
    raise exception 'missing or withdrawn dictionary entry' using errcode = '23514';
  end if;

  if not public.valid_group_materials(coalesce(p_fields->'group_materials', '{}'::jsonb))
    or exists (select 1 from jsonb_array_elements(p_items) as e(value) where not public.valid_item_materials(coalesce(e.value->'materials', '{}'::jsonb)))
  then
    raise exception 'materials are set per cabinet group (lower, upper, tall, topper, overhead) and role (carcass, back, front, drawer), or per cabinet part' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.material_plate_ids(p_fields, p_items) as m(plate_id)
    left join public.plate_categories p on p.id = m.plate_id
    where p.id is null or p.deleted_at is not null or (not p.is_active and m.plate_id not in (select public.quote_plate_ids(p_id)))
  ) then
    raise exception 'missing or withdrawn plate' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.material_finish_ids(p_fields, p_items) as m(finish_id)
    left join public.front_finishes f on f.id = m.finish_id
    where f.id is null or f.deleted_at is not null or (not f.is_active and m.finish_id not in (select public.quote_finish_ids(p_id)))
  ) then
    raise exception 'missing or withdrawn front finish' using errcode = '23514';
  end if;

  if (p_fields ? 'offer_mode' and coalesce(p_fields->>'offer_mode', '') not in ('cost', 'fronts'))
    or (p_fields ? 'offer_group_fronts' and (
      jsonb_typeof(p_fields->'offer_group_fronts') is distinct from 'object'
      or exists (select 1 from jsonb_object_keys(p_fields->'offer_group_fronts') as k(key) where k.key not in ('lower', 'upper', 'tall', 'topper', 'overhead'))
    ))
    or exists (
      select 1 from (
        select (p_fields->>'offer_front_id')::uuid as id where p_fields->>'offer_front_id' is not null
        union all
        select (x.value #>> '{}')::uuid from jsonb_each(case when jsonb_typeof(p_fields->'offer_group_fronts') = 'object' then p_fields->'offer_group_fronts' else '{}'::jsonb end) as x(key, value)
      ) r
      left join public.offer_fronts f on f.id = r.id
      where f.id is null or f.deleted_at is not null
        or (not f.is_active and not exists (
          select 1 from public.quotes q where q.id = p_id and (q.offer_front_id = f.id or exists (select 1 from jsonb_each_text(q.offer_group_fronts) g where g.value = f.id::text))
        ))
    )
  then
    raise exception 'offer method must be cost or fronts, with active front types for the project and its cabinet groups' using errcode = '23514';
  end if;
  if p_fields ? 'material_colors' and (
    jsonb_typeof(p_fields->'material_colors') is distinct from 'object'
    or exists (
      select 1 from jsonb_each(p_fields->'material_colors') as g(key, value)
      where g.key not in ('project', 'lower', 'upper', 'tall', 'topper', 'overhead') or jsonb_typeof(g.value) <> 'object'
        or exists (
          select 1 from jsonb_each(case when jsonb_typeof(g.value) = 'object' then g.value else '{}'::jsonb end) as r(key, value)
          where r.key not in ('carcass', 'back', 'front') or jsonb_typeof(r.value) <> 'string' or (r.value #>> '{}') !~ '^#[0-9a-f]{6}$'
        )
    )
  ) then
    raise exception 'material colours map the project or a cabinet group to carcass, back and front colours like #a1b2c3' using errcode = '23514';
  end if;
  if jsonb_typeof(p_fields->'accessory_prices') = 'object' then
    v_prices := public.live_accessory_prices(p_fields->'accessory_prices');
  end if;
  if p_fields ? 'accessory_prices' and (
    jsonb_typeof(p_fields->'accessory_prices') is distinct from 'object'
    or exists (
      select 1 from jsonb_each(v_prices) as x(key, value)
      where jsonb_typeof(x.value) <> 'number'
        or x.value::numeric < 0 or x.value::numeric > 99999999.99
    )
  ) then
    raise exception 'accessory prices map dictionary accessories to net prices of 0–99999999.99' using errcode = '23514';
  end if;
  if p_fields ? 'accessory_prices' and not public.has_permission('quotes.override_accessory_price')
    and exists (
      select 1 from public.quotes q cross join jsonb_each(v_prices) as x(key, value)
      where q.id = p_id and q.accessory_prices->x.key is distinct from x.value
    ) then
    raise exception 'changing accessory prices in a project needs quotes.override_accessory_price' using errcode = '42501';
  end if;
  if p_fields ? 'accessory_prices' and not public.has_permission('quotes.override_accessory_price') then
    v_prices := (select public.live_accessory_prices(q.accessory_prices) from public.quotes q where q.id = p_id);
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
    back_mount = coalesce(p_fields->>'back_mount', back_mount),
    front_plate_id = (p_fields->>'front_plate_id')::uuid,
    drawer_plate_id = (p_fields->>'drawer_plate_id')::uuid,
    front_finish_id = (p_fields->>'front_finish_id')::uuid,
    group_materials = coalesce(p_fields->'group_materials', '{}'::jsonb),
    accessory_prices = coalesce(v_prices, accessory_prices),
    offer_mode = coalesce(p_fields->>'offer_mode', offer_mode),
    offer_front_id = case when p_fields ? 'offer_front_id' then (p_fields->>'offer_front_id')::uuid else offer_front_id end,
    offer_group_fronts = coalesce(p_fields->'offer_group_fronts', offer_group_fronts),
    plinth_height_mm = coalesce((p_fields->>'plinth_height_mm')::integer, plinth_height_mm),
    material_colors = coalesce(p_fields->'material_colors', material_colors),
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
    plate_waste_pct = coalesce((p_fields->>'plate_waste_pct')::numeric, plate_waste_pct),
    worktop_joint_price = coalesce((p_fields->>'worktop_joint_price')::numeric, worktop_joint_price),
    worktop_joints = coalesce((p_fields->>'worktop_joints')::integer, worktop_joints),
    lower_height_mm = (p_fields->>'lower_height_mm')::integer,
    upper_height_mm = (p_fields->>'upper_height_mm')::integer,
    room_width_mm = (p_fields->>'room_width_mm')::integer,
    room_length_mm = (p_fields->>'room_length_mm')::integer,
    room_height_mm = (p_fields->>'room_height_mm')::integer,
    price_date = coalesce((p_fields->>'price_date')::date, price_date),
    island_x_mm = (p_fields->>'island_x_mm')::integer,
    island_y_mm = (p_fields->>'island_y_mm')::integer,
    island_rotation = coalesce((p_fields->>'island_rotation')::smallint, 0),
    notes = case when p_fields ? 'notes' then coalesce(p_fields->>'notes', '') else notes end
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
  delete from public.quote_services where quote_id = p_id;
  insert into public.quote_services (quote_id, position, service_id, quantity, price, vat_rate, note)
  select p_id, e.ord::integer, x.service_id, x.quantity, x.price, x.vat_rate, btrim(coalesce(x.note, ''))
  from jsonb_array_elements(p_services) with ordinality as e(value, ord)
  cross join lateral jsonb_to_record(e.value) as x(service_id uuid, quantity numeric, price numeric, vat_rate numeric, note text);
  if not public.has_permission('quotes.extra_services')
    and array(select jsonb_build_array(s.service_id, s.quantity, s.price, s.vat_rate) from public.quote_services s where s.quote_id = p_id order by 1) is distinct from v_services_before
  then
    raise exception 'adding, changing or removing extra services needs quotes.extra_services' using errcode = '42501';
  end if;
  delete from public.quote_panels where quote_id = p_id;
  insert into public.quote_panels (quote_id, position, name, length_mm, width_mm, quantity, edges_length, edges_width, role)
  select p_id, e.ord::integer, btrim(e.value->>'name'), (e.value->>'length_mm')::numeric::integer, (e.value->>'width_mm')::numeric::integer, (e.value->>'quantity')::numeric::integer,
    (e.value->>'edges_length')::numeric::smallint, (e.value->>'edges_width')::numeric::smallint, e.value->>'role'
  from jsonb_array_elements(p_panels) with ordinality as e(value, ord);
  insert into public.quote_items (quote_id, position, cabinet_id, wall, offset_mm, island_side, height_mm, width_mm, depth_mm, slide_mm, host_position, materials, own_accessories, own_drawer_accessories, visible_sides)
  select p_id, e.ord::integer, x.cabinet_id, x.wall, x.offset_mm, x.island_side, x.height_mm, x.width_mm, x.depth_mm, x.slide_mm, x.host_position, coalesce(x.materials, '{}'::jsonb), coalesce(x.own_accessories, false), coalesce(x.own_drawer_accessories, false), x.visible_sides
  from jsonb_array_elements(p_items) with ordinality as e(value, ord)
  cross join lateral jsonb_to_record(e.value) as x(cabinet_id uuid, wall text, offset_mm integer, island_side text, height_mm integer, width_mm integer, depth_mm integer, slide_mm integer, host_position integer, materials jsonb, own_accessories boolean, own_drawer_accessories boolean, visible_sides text);
  insert into public.quote_item_accessories (quote_id, position, kind, accessory_id, quantity)
  select p_id, e.ord::integer, l.kind, (x.value->>'accessory_id')::uuid, (x.value->>'quantity')::integer
  from jsonb_array_elements(p_items) with ordinality as e(value, ord)
  cross join lateral (values ('cabinet', e.value->'extra_accessories'), ('drawer', e.value->'drawer_accessories')) as l(kind, list)
  cross join lateral jsonb_array_elements(coalesce(l.list, '[]'::jsonb)) as x(value);
  if not public.has_permission('quotes.extra_accessories') and exists (
    select 1 from public.quote_accessory_excess(p_id) a
    where a.n > greatest(coalesce((v_extras_before->>a.accessory_id::text)::integer, 0), 0)
  ) then
    raise exception 'adding or swapping cabinet accessories needs quotes.extra_accessories' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.quote_items qi
    join public.cabinets c on c.id = qi.cabinet_id
    where qi.quote_id = p_id and (
      (c.cabinet_type in ('tall', 'topper', 'overhead') and qi.height_mm is null)
      or (c.cabinet_type = 'tall' and qi.height_mm not between 1200 and 2800)
      or (c.cabinet_type in ('topper', 'overhead') and qi.height_mm not between 150 and 1200)
      or (c.cabinet_type in ('lower', 'dishwasher') and qi.height_mm not between 300 and 1200)
      or (c.cabinet_type = 'upper' and qi.height_mm not between 200 and 1200)
    )
  ) then
    raise exception 'tall cabinets need 1200–2800 mm, toppers and overhead cabinets 150–1200 mm; a lower or dishwasher override must be 300–1200 mm, an upper one 200–1200 mm' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.quote_items qi
    join public.cabinets c on c.id = qi.cabinet_id
    where qi.quote_id = p_id and c.cabinet_type = 'dishwasher' and qi.depth_mm is not null
  ) then
    raise exception 'a dishwasher has a fixed depth' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.quote_items qi
    where qi.quote_id = p_id and qi.materials->'panels_frozen' = 'true'::jsonb
      and exists (
        select 1 from jsonb_array_elements(v_frozen_before) as b(value)
        where b.value->>'cabinet_id' = qi.cabinet_id::text and b.value->'panels' = qi.materials->'panels'
      )
      and not exists (
        select 1 from jsonb_array_elements(v_frozen_before) as b(value)
        where b.value->>'cabinet_id' = qi.cabinet_id::text and b.value->'panels' = qi.materials->'panels'
          and b.value->'size' = jsonb_build_array(qi.width_mm, qi.depth_mm, qi.height_mm)
      )
  ) then
    raise exception 'a cabinet with hand-edited panels keeps its width, depth and height until its panels are restored' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.quote_items qi
    join public.cabinets c on c.id = qi.cabinet_id
    left join public.quote_items host on host.quote_id = qi.quote_id and host.position = qi.host_position
    left join public.cabinets hc on hc.id = host.cabinet_id
    where qi.quote_id = p_id and (
      (c.cabinet_type = 'topper' and (qi.wall is not null or qi.island_side is not null))
      or (qi.host_position is not null and (c.cabinet_type <> 'topper' or hc.cabinet_type is null or hc.cabinet_type not in ('lower', 'upper', 'tall')))
    )
  ) or exists (
    select 1 from public.quote_items qi
    where qi.quote_id = p_id and qi.host_position is not null
    group by qi.host_position having count(*) > 1
  ) then
    raise exception 'a topper stands only on one lower, upper or tall cabinet of the quote, which holds at most one topper' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.quote_items qi
    join public.cabinets c on c.id = qi.cabinet_id
    join public.quotes q on q.id = qi.quote_id
    where qi.quote_id = p_id and qi.island_side is not null and (c.cabinet_type not in ('lower', 'dishwasher') or q.island_x_mm is null)
  ) then
    raise exception 'only lower cabinets and dishwashers can stand on an existing island' using errcode = 'P0I01';
  end if;

  insert into public.quote_saves (quote_id, saved_by, saved_by_email)
  values (p_id, auth.uid(), coalesce((select email from public.profiles where id = auth.uid()), ''));
end;
$$;

revoke all on function public.save_quote(uuid, jsonb, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_quote(uuid, jsonb, jsonb, jsonb, jsonb, jsonb) to authenticated, service_role;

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
    or not exists (select 1 from public.quotes q where q.id = p_id and q.deleted_at is null and public.can_view_quote(q.created_by)) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  insert into public.quotes (
    name, client_name, client_phone, client_address, client_email, client_id, created_by, copied_from, plate_category_id, worktop_category_id,
    worktop_m, coefficient, discount_pct, lower_height_mm, upper_height_mm, room_width_mm, room_length_mm, room_height_mm,
    island_x_mm, island_y_mm, island_rotation, edge_banding_price, pvc_edge_price, panel_cutting_price, services_vat_rate,
    back_plate_id, front_plate_id, front_finish_id, group_materials, thick_banding_price, panel_gluing_price, thick_banding_m, panel_gluing_m2,
    architect_commission_pct, factory_discount_pct, installation_pct, customer_service_pct, accessory_prices, offer_mode, offer_front_id, offer_group_fronts, plinth_height_mm, material_colors,
    plate_waste_pct, worktop_joint_price, worktop_joints, back_mount, notes, drawer_plate_id
  )
  select public.copy_name(name), client_name, client_phone, client_address, client_email, client_id, auth.uid(), id, plate_category_id, worktop_category_id,
    worktop_m, coefficient, discount_pct, lower_height_mm, upper_height_mm, room_width_mm, room_length_mm, room_height_mm,
    island_x_mm, island_y_mm, island_rotation, edge_banding_price, pvc_edge_price, panel_cutting_price, services_vat_rate,
    back_plate_id, front_plate_id, front_finish_id, group_materials, thick_banding_price, panel_gluing_price, thick_banding_m, panel_gluing_m2,
    architect_commission_pct, factory_discount_pct, installation_pct, customer_service_pct, accessory_prices, offer_mode, offer_front_id, offer_group_fronts, plinth_height_mm, material_colors,
    plate_waste_pct, worktop_joint_price, worktop_joints, back_mount, notes, drawer_plate_id
  from public.quotes where id = p_id
  returning id into v_id;
  insert into public.quote_items (quote_id, position, cabinet_id, wall, offset_mm, island_side, height_mm, width_mm, depth_mm, slide_mm, host_position, materials, own_accessories, own_drawer_accessories, visible_sides)
  select v_id, position, cabinet_id, wall, offset_mm, island_side, height_mm, width_mm, depth_mm, slide_mm, host_position, materials, own_accessories, own_drawer_accessories, visible_sides from public.quote_items where quote_id = p_id;
  insert into public.quote_item_accessories (quote_id, position, kind, accessory_id, quantity)
  select v_id, position, kind, accessory_id, quantity from public.quote_item_accessories where quote_id = p_id;
  insert into public.quote_services (quote_id, position, service_id, quantity, price, vat_rate, note)
  select v_id, position, service_id, quantity, price, vat_rate, note from public.quote_services where quote_id = p_id;
  insert into public.quote_panels (quote_id, position, name, length_mm, width_mm, quantity, edges_length, edges_width, role)
  select v_id, position, name, length_mm, width_mm, quantity, edges_length, edges_width, role from public.quote_panels where quote_id = p_id;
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
