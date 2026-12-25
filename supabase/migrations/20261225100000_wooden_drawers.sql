alter table public.drawers
  add column kind text not null default 'box' check (kind in ('box', 'wooden')),
  add column slide text check (slide in ('tandem', 'movento', 'ball', 'roller')),
  add constraint drawers_slide_only_for_wooden check ((kind = 'wooden') = (slide is not null));

drop function public.create_drawer(text, integer, jsonb);

create function public.create_drawer(p_name text, p_back_height_mm integer, p_accessories jsonb, p_kind text default 'box', p_slide text default null)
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
    where a.id is null or a.deleted_at is not null or not a.is_active
  ) then
    raise exception 'accessory missing or inactive' using errcode = '23514';
  end if;

  insert into public.drawers (name, back_height_mm, kind, slide) values (p_name, p_back_height_mm, coalesce(p_kind, 'box'), p_slide) returning id into v_id;

  insert into public.drawer_accessories (drawer_id, accessory_id, quantity)
  select v_id, x.accessory_id, x.quantity
  from jsonb_to_recordset(coalesce(p_accessories, '[]'::jsonb)) as x(accessory_id uuid, quantity integer);

  return v_id;
end;
$$;

revoke all on function public.create_drawer(text, integer, jsonb, text, text) from public, anon;
grant execute on function public.create_drawer(text, integer, jsonb, text, text) to authenticated, service_role;

create or replace function public.create_cabinet(
  p_name text,
  p_cabinet_type text,
  p_width_mm integer,
  p_depth_mm integer,
  p_sections jsonb,
  p_accessories jsonb,
  p_listed boolean default true,
  p_edge_banding jsonb default '{}'::jsonb,
  p_labels text[] default '{}',
  p_assembly_minutes integer default 15,
  p_sink boolean default false,
  p_hanger_setback_mm integer default 15
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_accessories jsonb := coalesce(p_accessories, '[]'::jsonb);
  v_legs integer[];
  v_hangers integer[];
  v_valid boolean;
begin
  if not (public.has_permission('cabinets.edit') or (select public.jwt_role()) = 'service_role') then
    raise exception 'permission denied' using errcode = '42501';
  end if;

  if coalesce(p_sink, false) and p_cabinet_type <> 'lower' then
    raise exception 'only a lower cabinet can be a sink cabinet' using errcode = '23514';
  end if;

  if p_cabinet_type = 'dishwasher' then
    if p_sections is distinct from '[]'::jsonb then
      raise exception 'a dishwasher has no sections' using errcode = '23514';
    end if;
  elsif jsonb_typeof(p_sections) is distinct from 'array' or jsonb_array_length(p_sections) not between 1 and 30 then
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
    where d.id is null or d.deleted_at is not null or not d.is_active
  ) then
    raise exception 'drawer missing or inactive' using errcode = '23514';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(v_accessories) as x(accessory_id uuid, quantity integer)
    left join public.accessories a on a.id = x.accessory_id
    where a.id is null or a.deleted_at is not null or not a.is_active
  ) or exists (
    select 1 from jsonb_to_recordset(v_accessories) as x(accessory_id uuid) group by x.accessory_id having count(*) > 1
  ) then
    raise exception 'accessory missing, inactive or listed twice' using errcode = '23514';
  end if;

  select
    coalesce(array_agg(x.quantity) filter (where t.code = 'legs'), array[]::integer[]),
    coalesce(array_agg(x.quantity) filter (where t.code = 'hanger'), array[]::integer[])
  into v_legs, v_hangers
  from jsonb_to_recordset(v_accessories) as x(accessory_id uuid, quantity integer)
  join public.accessories a on a.id = x.accessory_id
  join public.accessory_types t on t.id = a.type_id;

  if p_cabinet_type in ('lower', 'tall') then
    v_valid := v_legs in (array[2], array[4]) and cardinality(v_hangers) = 0;
  elsif p_cabinet_type in ('upper', 'overhead') then
    v_valid := v_hangers = array[1] and cardinality(v_legs) = 0;
  else
    v_valid := cardinality(v_legs) = 0 and cardinality(v_hangers) = 0;
  end if;
  if not v_valid then
    raise exception 'lower and tall cabinets need 2 or 4 legs, upper and overhead ones one set of hangers, toppers and dishwashers neither' using errcode = '23514';
  end if;

  p_edge_banding := coalesce(p_edge_banding, '{}'::jsonb);
  if jsonb_typeof(p_edge_banding) <> 'object' or exists (
    select 1 from jsonb_each(p_edge_banding) as e(key, value)
    where e.key not in ('bok', 'wieniec_dolny', 'wieniec_gorny', 'szpros', 'polka', 'polka_stala', 'plecy', 'dno_szuflady', 'plecy_szuflady', 'bok_skrzynki', 'przod_skrzynki', 'tyl_skrzynki', 'dno_skrzynki', 'szpros_zlew', 'front')
      or jsonb_typeof(e.value) <> 'array' or jsonb_array_length(e.value) <> 2
      or exists (
        select 1 from jsonb_array_elements(e.value) as n(value)
        where jsonb_typeof(n.value) <> 'number' or (n.value)::numeric not in (0, 1, 2)
      )
  ) then
    raise exception 'edge banding must map known parts to two edge counts of 0–2' using errcode = '23514';
  end if;

  insert into public.cabinets (name, cabinet_type, width_mm, depth_mm, listed, edge_banding, labels, assembly_minutes, sink, hanger_setback_mm)
  values (p_name, p_cabinet_type, p_width_mm, p_depth_mm, coalesce(p_listed, true), p_edge_banding, coalesce(p_labels, '{}'), coalesce(p_assembly_minutes, 15), coalesce(p_sink, false), coalesce(p_hanger_setback_mm, 15))
  returning id into v_id;

  insert into public.cabinet_sections (cabinet_id, position, kind, drawer_id, leaf_count, appliance, niche_height_mm, has_front)
  select v_id, e.ord::integer, s.kind,
    case when s.kind = 'drawer' then s.drawer_id end,
    case when s.kind = 'door' then s.leaf_count end,
    case when s.kind = 'niche' then s.appliance end,
    case when s.kind = 'niche' then s.niche_height_mm end,
    case when s.kind = 'niche' then s.has_front end
  from jsonb_array_elements(p_sections) with ordinality as e(value, ord)
  cross join lateral jsonb_to_record(e.value) as s(kind text, drawer_id uuid, leaf_count integer, appliance text, niche_height_mm integer, has_front boolean);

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

create or replace function public.valid_item_materials(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'object' and not exists (
    select 1 from jsonb_each(p) as r(key, value)
    where r.key not in ('carcass', 'back', 'front', 'drawer', 'finish', 'parts', 'part_finishes', 'side_color', 'edges', 'back_mount', 'panels', 'panels_frozen')
      or (r.key not in ('parts', 'part_finishes', 'edges', 'panels', 'panels_frozen') and jsonb_typeof(r.value) <> 'string')
      or (r.key = 'panels_frozen' and r.value <> 'true'::jsonb)
      or (r.key = 'side_color' and (r.value #>> '{}') !~ '^#[0-9a-f]{6}$')
      or (r.key = 'back_mount' and (r.value #>> '{}') not in ('overlay', 'inset'))
      or (r.key in ('parts', 'part_finishes') and (jsonb_typeof(r.value) <> 'object'
        or (select count(*) from jsonb_object_keys(r.value)) > 100
        or exists (select 1 from jsonb_each(r.value) as x(key, value) where jsonb_typeof(x.value) <> 'string')))
      or (r.key = 'edges' and (jsonb_typeof(r.value) <> 'object'
        or exists (
          select 1 from jsonb_each(r.value) as e(key, value)
          where e.key not in ('bok', 'wieniec_dolny', 'wieniec_gorny', 'szpros', 'polka', 'polka_stala', 'plecy', 'dno_szuflady', 'plecy_szuflady', 'bok_skrzynki', 'przod_skrzynki', 'tyl_skrzynki', 'dno_skrzynki', 'szpros_zlew', 'front')
            or jsonb_typeof(e.value) <> 'array' or jsonb_array_length(e.value) <> 2
            or exists (
              select 1 from jsonb_array_elements(e.value) as n(value)
              where jsonb_typeof(n.value) <> 'number' or (n.value)::numeric not in (0, 1, 2)
            )
        )))
      or (r.key = 'panels' and case
        when jsonb_typeof(r.value) <> 'object' then true
        when (select count(*) from jsonb_object_keys(r.value)) > 100 then true
        else exists (
          select 1 from jsonb_each(r.value) as x(key, value)
          where case
            when jsonb_typeof(x.value) <> 'object' then true
            when x.value - 'dims' <> '{}'::jsonb then true
            when jsonb_typeof(x.value->'dims') is distinct from 'array' then true
            when jsonb_array_length(x.value->'dims') <> 2 then true
            else exists (
              select 1 from jsonb_array_elements(x.value->'dims') as n(value)
              where case when jsonb_typeof(n.value) <> 'number' then true else (n.value)::numeric not between 1 and 5000 or (n.value)::numeric <> trunc((n.value)::numeric) end
            )
          end
        )
      end)
  );
$$;
