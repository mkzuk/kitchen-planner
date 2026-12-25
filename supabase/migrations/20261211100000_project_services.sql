alter table public.role_permissions drop constraint role_permissions_permission_check;
alter table public.role_permissions add constraint role_permissions_permission_check check (permission in ('carpenters.manage', 'quotes.view_all', 'cabinets.edit', 'accessories.edit', 'settings.edit', 'settings.view', 'quotes.own', 'quotes.custom_cabinet', 'quotes.extra_accessories', 'quotes.margin_discount', 'quotes.print_own', 'quotes.from_existing', 'quotes.override_accessory_price', 'settings.own', 'services.edit', 'quotes.extra_services'));
alter table public.user_permissions drop constraint user_permissions_permission_check;
alter table public.user_permissions add constraint user_permissions_permission_check check (permission in ('carpenters.manage', 'quotes.view_all', 'cabinets.edit', 'accessories.edit', 'settings.edit', 'settings.view', 'quotes.own', 'quotes.custom_cabinet', 'quotes.extra_accessories', 'quotes.margin_discount', 'quotes.print_own', 'quotes.from_existing', 'quotes.override_accessory_price', 'settings.own', 'services.edit', 'quotes.extra_services'));

create or replace function public.my_permissions()
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select k from unnest(array['carpenters.manage', 'quotes.view_all', 'cabinets.edit', 'accessories.edit', 'settings.edit', 'settings.view', 'quotes.own', 'quotes.custom_cabinet', 'quotes.extra_accessories', 'quotes.margin_discount', 'quotes.print_own', 'quotes.from_existing', 'quotes.override_accessory_price', 'settings.own', 'services.edit', 'quotes.extra_services']) as k where public.has_permission(k);
$$;

insert into public.role_permissions (permission, enabled) values ('quotes.extra_services', false) on conflict (permission) do nothing;

create table public.quote_services (
  quote_id uuid not null references public.quotes (id) on delete cascade,
  position integer not null,
  service_id uuid not null references public.services (id) on delete restrict,
  quantity numeric(10, 2) not null check (quantity > 0 and quantity <= 9999),
  price numeric(10, 2) not null check (price >= 0),
  vat_rate numeric(5, 2) not null check (vat_rate between 0 and 100),
  note text not null default '',
  primary key (quote_id, position)
);

create index quote_services_service on public.quote_services (service_id);

alter table public.quote_services enable row level security;

create policy "quote_services: read" on public.quote_services for select
  to authenticated using (exists (select 1 from public.quotes q where q.id = quote_services.quote_id));

revoke all on public.quote_services from anon, authenticated;
grant select on public.quote_services to authenticated;
grant select, insert, update, delete on public.quote_services to service_role;

drop function public.save_quote(uuid, jsonb, jsonb, jsonb);

create function public.save_quote(p_id uuid, p_fields jsonb, p_items jsonb, p_custom jsonb default '[]'::jsonb, p_services jsonb default '[]'::jsonb)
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
begin
  perform public.lock_editable_quote(p_id);
  v_extras_before := (select coalesce(jsonb_object_agg(x.accessory_id, x.n), '{}'::jsonb) from public.quote_accessory_excess(p_id) x);
  v_custom_before := array(select public.custom_cabinet_signature(c.id) from public.quote_custom_cabinets c where c.quote_id = p_id);
  v_services_before := array(select jsonb_build_array(s.service_id, s.quantity, s.price, s.vat_rate) from public.quote_services s where s.quote_id = p_id order by 1);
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
    raise exception 'materials are set per cabinet group (lower, upper, tall, topper, overhead) and role (carcass, back, front), or per cabinet part' using errcode = '23514';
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
    front_plate_id = (p_fields->>'front_plate_id')::uuid,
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
  insert into public.quote_items (quote_id, position, cabinet_id, wall, offset_mm, island_side, height_mm, width_mm, depth_mm, host_position, materials, own_accessories, own_drawer_accessories, visible_sides)
  select p_id, e.ord::integer, x.cabinet_id, x.wall, x.offset_mm, x.island_side, x.height_mm, x.width_mm, x.depth_mm, x.host_position, coalesce(x.materials, '{}'::jsonb), coalesce(x.own_accessories, false), coalesce(x.own_drawer_accessories, false), x.visible_sides
  from jsonb_array_elements(p_items) with ordinality as e(value, ord)
  cross join lateral jsonb_to_record(e.value) as x(cabinet_id uuid, wall text, offset_mm integer, island_side text, height_mm integer, width_mm integer, depth_mm integer, host_position integer, materials jsonb, own_accessories boolean, own_drawer_accessories boolean, visible_sides text);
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

revoke all on function public.save_quote(uuid, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_quote(uuid, jsonb, jsonb, jsonb, jsonb) to authenticated, service_role;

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
    plate_waste_pct, worktop_joint_price, worktop_joints
  )
  select public.copy_name(name), client_name, client_phone, client_address, client_email, client_id, auth.uid(), id, plate_category_id, worktop_category_id,
    worktop_m, coefficient, discount_pct, lower_height_mm, upper_height_mm, room_width_mm, room_length_mm, room_height_mm,
    island_x_mm, island_y_mm, island_rotation, edge_banding_price, pvc_edge_price, panel_cutting_price, services_vat_rate,
    back_plate_id, front_plate_id, front_finish_id, group_materials, thick_banding_price, panel_gluing_price, thick_banding_m, panel_gluing_m2,
    architect_commission_pct, factory_discount_pct, installation_pct, customer_service_pct, accessory_prices, offer_mode, offer_front_id, offer_group_fronts, plinth_height_mm, material_colors,
    plate_waste_pct, worktop_joint_price, worktop_joints
  from public.quotes where id = p_id
  returning id into v_id;
  insert into public.quote_items (quote_id, position, cabinet_id, wall, offset_mm, island_side, height_mm, width_mm, depth_mm, host_position, materials, own_accessories, own_drawer_accessories, visible_sides)
  select v_id, position, cabinet_id, wall, offset_mm, island_side, height_mm, width_mm, depth_mm, host_position, materials, own_accessories, own_drawer_accessories, visible_sides from public.quote_items where quote_id = p_id;
  insert into public.quote_item_accessories (quote_id, position, kind, accessory_id, quantity)
  select v_id, position, kind, accessory_id, quantity from public.quote_item_accessories where quote_id = p_id;
  insert into public.quote_services (quote_id, position, service_id, quantity, price, vat_rate, note)
  select v_id, position, service_id, quantity, price, vat_rate, note from public.quote_services where quote_id = p_id;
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

create or replace function public.trash_blocker(p_table text, p_id uuid, p_include_trashed boolean)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_trashed boolean;
begin
  case p_table
  when 'clients' then
    select q.deleted_at is not null into v_trashed from public.quotes q
    where q.client_id = p_id and (p_include_trashed or q.deleted_at is null)
    order by q.deleted_at is not null limit 1;
    if found then
      return format('Klient ma %sprojekty — najpierw usuń jego projekty.', case when v_trashed then 'usunięte ' end);
    end if;

  when 'cabinets' then
    select q.name, q.deleted_at is not null into v_name, v_trashed from public.quotes q
    where exists (select 1 from public.quote_items qi where qi.quote_id = q.id and qi.cabinet_id = p_id)
      and (p_include_trashed or q.deleted_at is null)
    order by q.deleted_at is not null, q.name limit 1;
    if found then
      return format('Używa tego %sprojekt „%s”', case when v_trashed then 'usunięty ' end, v_name);
    end if;

  when 'drawers' then
    select c.name, not public.cabinet_is_live(c.id) into v_name, v_trashed from public.cabinets c
    where (exists (select 1 from public.cabinet_sections s where s.cabinet_id = c.id and s.drawer_id = p_id)
        or exists (select 1 from public.cabinet_door_items d where d.cabinet_id = c.id and d.drawer_id = p_id))
      and (p_include_trashed or public.cabinet_is_live(c.id))
    order by not public.cabinet_is_live(c.id), c.name limit 1;
    if found then
      return format('Używa tego %sszafka „%s”', case when v_trashed then 'usunięta ' end, v_name);
    end if;
    select q.name, q.deleted_at is not null into v_name, v_trashed from public.quotes q
    where exists (
        select 1 from public.quote_custom_drawers d join public.quote_custom_cabinets qc on qc.id = d.custom_id
        where qc.quote_id = q.id and d.drawer_id = p_id
      )
      and (p_include_trashed or q.deleted_at is null)
    order by q.deleted_at is not null, q.name limit 1;
    if found then
      return format('Używa tego %sprojekt „%s”', case when v_trashed then 'usunięty ' end, v_name);
    end if;

  when 'accessories' then
    select c.name, not public.cabinet_is_live(c.id) into v_name, v_trashed from public.cabinets c
    where exists (select 1 from public.cabinet_accessories a where a.cabinet_id = c.id and a.accessory_id = p_id)
      and (p_include_trashed or public.cabinet_is_live(c.id))
    order by not public.cabinet_is_live(c.id), c.name limit 1;
    if found then
      return format('Używa tego %sszafka „%s”', case when v_trashed then 'usunięta ' end, v_name);
    end if;
    select d.name, d.deleted_at is not null into v_name, v_trashed from public.drawers d
    where exists (select 1 from public.drawer_accessories a where a.drawer_id = d.id and a.accessory_id = p_id)
      and (p_include_trashed or d.deleted_at is null)
    order by d.deleted_at is not null, d.name limit 1;
    if found then
      return format('Używa tego %sszuflada „%s”', case when v_trashed then 'usunięta ' end, v_name);
    end if;
    select q.name, q.deleted_at is not null into v_name, v_trashed from public.quotes q
    where (exists (select 1 from public.quote_item_accessories a where a.quote_id = q.id and a.accessory_id = p_id)
        or exists (
          select 1 from public.quote_custom_accessories a join public.quote_custom_cabinets qc on qc.id = a.custom_id
          where qc.quote_id = q.id and a.accessory_id = p_id
        ))
      and (p_include_trashed or q.deleted_at is null)
    order by q.deleted_at is not null, q.name limit 1;
    if found then
      return format('Używa tego %sprojekt „%s”', case when v_trashed then 'usunięty ' end, v_name);
    end if;

  when 'accessory_types' then
    select a.name, a.deleted_at is not null into v_name, v_trashed from public.accessories a
    where a.type_id = p_id and (p_include_trashed or a.deleted_at is null)
    order by a.deleted_at is not null, a.name limit 1;
    if found then
      return format('Używa tego %sakcesorium „%s”', case when v_trashed then 'usunięte ' end, v_name);
    end if;

  when 'plate_categories', 'worktop_categories', 'front_finishes', 'offer_fronts' then
    select q.name, q.deleted_at is not null into v_name, v_trashed from public.quotes q
    where (p_include_trashed or q.deleted_at is null)
      and case p_table
        when 'plate_categories' then p_id in (q.back_plate_id, q.front_plate_id, q.plate_category_id)
          or p_id in (select public.quote_plate_ids(q.id))
        when 'worktop_categories' then q.worktop_category_id = p_id
        when 'front_finishes' then q.front_finish_id = p_id or p_id in (select public.quote_finish_ids(q.id))
        else q.offer_front_id = p_id
          or exists (select 1 from jsonb_each_text(q.offer_group_fronts) as f(key, value) where f.value = p_id::text)
      end
    order by q.deleted_at is not null, q.name limit 1;
    if found then
      return format('Używa tego %sprojekt „%s”', case when v_trashed then 'usunięty ' end, v_name);
    end if;

  when 'services' then
    select q.name, q.deleted_at is not null into v_name, v_trashed from public.quotes q
    where exists (select 1 from public.quote_services s where s.quote_id = q.id and s.service_id = p_id)
      and (p_include_trashed or q.deleted_at is null)
    order by q.deleted_at is not null, q.name limit 1;
    if found then
      return format('Używa tego %sprojekt „%s”', case when v_trashed then 'usunięty ' end, v_name);
    end if;

  else
    null;
  end case;
  return null;
end;
$$;

create or replace function public.trash_refs(p_table text, p_id uuid)
returns table (tbl text, id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select 'clients'::text as tbl, q.client_id as id from public.quotes q where p_table = 'quotes' and q.id = p_id and q.client_id is not null
  union select 'cabinets', qi.cabinet_id from public.quote_items qi where p_table = 'quotes' and qi.quote_id = p_id
  union select 'drawers', d.drawer_id from public.quote_custom_drawers d join public.quote_custom_cabinets qc on qc.id = d.custom_id
    where p_table = 'quotes' and qc.quote_id = p_id
  union select 'accessories', a.accessory_id from public.quote_item_accessories a where p_table = 'quotes' and a.quote_id = p_id
  union select 'accessories', a.accessory_id from public.quote_custom_accessories a join public.quote_custom_cabinets qc on qc.id = a.custom_id
    where p_table = 'quotes' and qc.quote_id = p_id
  union select 'accessories', a.id from public.accessories a join public.quotes q on a.id::text in (select jsonb_object_keys(q.accessory_prices))
    where p_table = 'quotes' and q.id = p_id
  union select 'plate_categories', x.id from public.quotes q, unnest(array[q.back_plate_id, q.front_plate_id, q.plate_category_id]) as x(id)
    where p_table = 'quotes' and q.id = p_id and x.id is not null
  union select 'plate_categories', x.id from public.quote_plate_ids(p_id) as x(id) where p_table = 'quotes'
  union select 'worktop_categories', q.worktop_category_id from public.quotes q where p_table = 'quotes' and q.id = p_id and q.worktop_category_id is not null
  union select 'front_finishes', q.front_finish_id from public.quotes q where p_table = 'quotes' and q.id = p_id and q.front_finish_id is not null
  union select 'front_finishes', x.id from public.quote_finish_ids(p_id) as x(id) where p_table = 'quotes'
  union select 'offer_fronts', q.offer_front_id from public.quotes q where p_table = 'quotes' and q.id = p_id and q.offer_front_id is not null
  union select 'offer_fronts', f.id from public.offer_fronts f join public.quotes q on f.id::text in (select value from jsonb_each_text(q.offer_group_fronts))
    where p_table = 'quotes' and q.id = p_id
  union select 'services', s.service_id from public.quote_services s where p_table = 'quotes' and s.quote_id = p_id
  union select 'accessories', a.accessory_id from public.cabinet_accessories a where p_table = 'cabinets' and a.cabinet_id = p_id
  union select 'drawers', s.drawer_id from public.cabinet_sections s where p_table = 'cabinets' and s.cabinet_id = p_id and s.drawer_id is not null
  union select 'drawers', d.drawer_id from public.cabinet_door_items d where p_table = 'cabinets' and d.cabinet_id = p_id and d.drawer_id is not null
  union select 'accessories', a.accessory_id from public.drawer_accessories a where p_table = 'drawers' and a.drawer_id = p_id
  union select 'accessory_types', a.type_id from public.accessories a where p_table = 'accessories' and a.id = p_id and a.type_id is not null;
$$;

create or replace function public.trash_purge_quote(p_quote uuid, p_with_dependencies boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_one_off uuid[];
  v_deps jsonb := '[]'::jsonb;
  v_done jsonb := '[]'::jsonb;
  v_dep record;
  v_name text;
  v_trashed boolean;
  v_rows int;
begin
  v_one_off := array(
    select c.id from public.cabinets c
    where not c.listed and c.deleted_at is not null
      and exists (select 1 from public.quote_items qi where qi.quote_id = p_quote and qi.cabinet_id = c.id)
  );
  if p_with_dependencies then
    with recursive deps(tbl, id) as (
      select r.tbl, r.id from public.trash_refs('quotes', p_quote) r
      union
      select r.tbl, r.id from deps d cross join lateral public.trash_refs(d.tbl, d.id) r
    )
    select coalesce(jsonb_agg(jsonb_build_object('tbl', d.tbl, 'id', d.id) order by array_position(
      array['cabinets', 'drawers', 'accessories', 'accessory_types', 'plate_categories', 'worktop_categories', 'front_finishes', 'offer_fronts', 'services', 'clients'], d.tbl)), '[]'::jsonb)
    into v_deps
    from deps d
    where not exists (select 1 from public.cabinets c where d.tbl = 'cabinets' and c.id = d.id and not c.listed);
  end if;

  perform set_config('app.hard_delete', 'on', true);
  delete from public.quotes where id = p_quote and deleted_at is not null;
  if not found then
    raise exception 'not in the trash' using errcode = 'P0002';
  end if;
  delete from public.cabinets c
  where c.id = any(v_one_off) and c.deleted_at is not null and not exists (select 1 from public.quote_items qi where qi.cabinet_id = c.id);

  for v_dep in select e->>'tbl' as tbl, (e->>'id')::uuid as id, o as rank from jsonb_array_elements(v_deps) with ordinality as x(e, o) loop
    execute format('select name, deleted_at is not null from public.%I where id = $1', v_dep.tbl) into v_name, v_trashed using v_dep.id;
    if coalesce(v_trashed, false) and public.trash_blocker(v_dep.tbl, v_dep.id, true) is null then
      execute format('delete from public.%I where id = $1 and deleted_at is not null', v_dep.tbl) using v_dep.id;
      get diagnostics v_rows = row_count;
      continue when v_rows = 0;
      v_done := v_done || jsonb_build_array(jsonb_build_object(
        'rank', v_dep.rank,
        'kind', case v_dep.tbl
          when 'clients' then 'client' when 'cabinets' then 'cabinet' when 'drawers' then 'drawer'
          when 'accessories' then 'accessory' when 'accessory_types' then 'accessory_type' when 'plate_categories' then 'plate_category'
          when 'worktop_categories' then 'worktop_category' when 'front_finishes' then 'front_finish' when 'offer_fronts' then 'offer_front'
          when 'services' then 'service'
        end,
        'id', v_dep.id,
        'name', v_name));
    end if;
  end loop;
  return (select coalesce(jsonb_agg(e - 'rank' order by (e->>'rank')::int), '[]'::jsonb) from jsonb_array_elements(v_done) as x(e));
end;
$$;
