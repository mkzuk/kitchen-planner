alter table public.cabinets add column assembly_minutes integer not null default 15 check (assembly_minutes between 1 and 1440);

drop function public.create_cabinet(text, text, integer, integer, jsonb, jsonb, boolean, jsonb, text[]);

create function public.create_cabinet(
  p_name text,
  p_cabinet_type text,
  p_width_mm integer,
  p_depth_mm integer,
  p_sections jsonb,
  p_accessories jsonb,
  p_listed boolean default true,
  p_edge_banding jsonb default '{}'::jsonb,
  p_labels text[] default '{}',
  p_assembly_minutes integer default 15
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
    where d.id is null or not d.is_active
  ) then
    raise exception 'drawer missing or inactive' using errcode = '23514';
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
    raise exception 'lower and tall cabinets need 2 or 4 legs, upper and overhead ones one set of hangers, toppers neither' using errcode = '23514';
  end if;

  p_edge_banding := coalesce(p_edge_banding, '{}'::jsonb);
  if jsonb_typeof(p_edge_banding) <> 'object' or exists (
    select 1 from jsonb_each(p_edge_banding) as e(key, value)
    where e.key not in ('bok', 'wieniec_dolny', 'wieniec_gorny', 'szpros', 'polka', 'polka_stala', 'plecy', 'dno_szuflady', 'plecy_szuflady')
      or jsonb_typeof(e.value) <> 'array' or jsonb_array_length(e.value) <> 2
      or exists (
        select 1 from jsonb_array_elements(e.value) as n(value)
        where jsonb_typeof(n.value) <> 'number' or (n.value)::numeric not in (0, 1, 2)
      )
  ) then
    raise exception 'edge banding must map known parts to two edge counts of 0–2' using errcode = '23514';
  end if;

  insert into public.cabinets (name, cabinet_type, width_mm, depth_mm, listed, edge_banding, labels, assembly_minutes)
  values (p_name, p_cabinet_type, p_width_mm, p_depth_mm, coalesce(p_listed, true), p_edge_banding, coalesce(p_labels, '{}'), coalesce(p_assembly_minutes, 15))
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

revoke all on function public.create_cabinet(text, text, integer, integer, jsonb, jsonb, boolean, jsonb, text[], integer) from public, anon;
grant execute on function public.create_cabinet(text, text, integer, integer, jsonb, jsonb, boolean, jsonb, text[], integer) to authenticated, service_role;

alter table public.front_finishes add column needs_lacquer boolean not null default false;
update public.front_finishes set needs_lacquer = true where name ilike 'Lakier %';
grant update (needs_lacquer) on public.front_finishes to authenticated;

alter table public.furniture_settings
  add column cutting_per_day integer not null default 40 check (cutting_per_day > 0),
  add column drilling_per_day integer not null default 40 check (drilling_per_day > 0),
  add column banding_m_per_day numeric(6,2) not null default 60 check (banding_m_per_day > 0),
  add column assembly_hours_per_day numeric(4,2) not null default 8 check (assembly_hours_per_day > 0),
  add column custom_assembly_minutes integer not null default 15 check (custom_assembly_minutes > 0),
  add column external_banding_days integer not null default 5 check (external_banding_days > 0),
  add column lacquer_days integer not null default 7 check (lacquer_days > 0),
  add column stage_offset_days integer not null default 1 check (stage_offset_days between 0 and 30),
  add column banding_external_default boolean not null default false;

alter table public.quotes drop constraint quotes_status_check;
alter table public.quotes add constraint quotes_status_check check (status in ('active', 'completed', 'in_production', 'produced', 'archived'));
alter table public.quotes add column production_started_at timestamptz, add column produced_at timestamptz;

create table public.productions (
  quote_id uuid primary key references public.quotes (id) on delete cascade,
  started_at timestamptz not null default now(),
  banding_external boolean not null,
  promised_end date not null,
  planned_end date not null
);

create table public.production_stages (
  quote_id uuid not null references public.productions (quote_id) on delete cascade,
  stage text not null check (stage in ('cutting', 'drilling', 'banding', 'lacquer', 'assembly')),
  kind text not null check (kind in ('workshop', 'external')),
  total integer not null check (total >= 0),
  total_minutes integer check (total_minutes >= 0),
  done integer not null default 0,
  planned_start date not null,
  planned_end date not null,
  promised_start date not null,
  promised_end date not null,
  promised_date date,
  handed_over_at date,
  returned_at date,
  actual_end date,
  primary key (quote_id, stage),
  check (done >= 0 and done <= total),
  check (planned_end >= planned_start),
  check (returned_at is null or (handed_over_at is not null and returned_at >= handed_over_at))
);

create table public.production_progress (
  id bigserial primary key,
  quote_id uuid not null,
  stage text not null,
  delta integer not null,
  done_after integer not null,
  at timestamptz not null default now(),
  by_email text not null,
  foreign key (quote_id, stage) references public.production_stages (quote_id, stage) on delete cascade
);

create index production_progress_stage on public.production_progress (quote_id, stage, at);

alter table public.productions enable row level security;
alter table public.production_stages enable row level security;
alter table public.production_progress enable row level security;

create policy "productions: read" on public.productions for select
  to authenticated using (exists (select 1 from public.quotes q where q.id = quote_id));
create policy "production_stages: read" on public.production_stages for select
  to authenticated using (exists (select 1 from public.quotes q where q.id = quote_id));
create policy "production_progress: read" on public.production_progress for select
  to authenticated using (exists (select 1 from public.quotes q where q.id = quote_id));

revoke all on public.productions, public.production_stages, public.production_progress from anon, authenticated;
grant select on public.productions, public.production_stages, public.production_progress to authenticated;
grant select, insert, update, delete on public.productions, public.production_stages, public.production_progress to service_role;
revoke all on sequence public.production_progress_id_seq from anon, authenticated;
grant usage, select on sequence public.production_progress_id_seq to service_role;

create function public.frozen_prices_of(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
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
    'offer_fronts', coalesce((
      select jsonb_object_agg(x.id, public.offer_front_prices_on(x.id, q.price_date))
      from (
        select q.offer_front_id as id where q.offer_front_id is not null
        union
        select g.value::uuid from jsonb_each_text(q.offer_group_fronts) g
      ) x join public.offer_fronts f on f.id = x.id
    ), '{}'::jsonb),
    'plates', coalesce((
      select jsonb_object_agg(p.plate_id, public.plate_m2_price_on(p.plate_id, q.price_date))
      from (select distinct x.plate_id from public.quote_plate_ids(p_id) as x(plate_id) join public.plate_categories c on c.id = x.plate_id) p
    ), '{}'::jsonb)
  )
  from public.quotes q
  where q.id = p_id;
$$;

create or replace function public.archive_quote(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quote public.quotes;
begin
  select * into v_quote from public.quotes where id = p_id for update;
  if not found or v_quote.status not in ('active', 'completed', 'in_production', 'produced')
    or not (public.is_admin() or (v_quote.created_by = auth.uid() and public.has_permission('quotes.own'))) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  update public.quotes set
    status = 'archived',
    archived_at = now(),
    frozen_prices = coalesce(frozen_prices, public.frozen_prices_of(id))
  where id = p_id;
end;
$$;

create function public.can_manage_production(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.quotes q
    where q.id = p_id and q.status in ('completed', 'in_production', 'produced')
      and (public.is_admin() or (q.created_by = auth.uid() and public.has_permission('quotes.own')))
  );
$$;

create function public.lock_production(p_id uuid, p_manage boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quote public.quotes;
begin
  if p_manage and not public.can_manage_production(p_id) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  select * into v_quote from public.quotes where id = p_id for update;
  if not found or not public.can_view_quote(v_quote.created_by) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if v_quote.status <> 'in_production' then
    raise exception 'the project is not in production' using errcode = '23514';
  end if;
end;
$$;

create function public.mark_produced_if_done(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.quotes set status = 'produced', produced_at = now()
  where id = p_id and status = 'in_production'
    and exists (select 1 from public.production_stages s where s.quote_id = p_id and s.stage = 'assembly' and s.done = s.total)
    and not exists (select 1 from public.production_stages s where s.quote_id = p_id and s.kind = 'external' and s.returned_at is null);
  return found;
end;
$$;

create function public.start_production(p_id uuid, p_banding_external boolean, p_stages jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_external boolean := coalesce(p_banding_external, false);
  v_keys text[];
  v_end date;
begin
  if not public.can_manage_production(p_id) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  perform 1 from public.quotes where id = p_id and status = 'completed' for update;
  if not found then
    raise exception 'only a completed project can go into production' using errcode = '23514';
  end if;

  if jsonb_typeof(p_stages) is distinct from 'array' or jsonb_array_length(p_stages) not in (4, 5)
    or exists (select 1 from jsonb_array_elements(p_stages) as e(value) where jsonb_typeof(e.value) <> 'object') then
    raise exception 'stages must be a list of four or five' using errcode = '23514';
  end if;

  select array_agg(e.value->>'stage' order by e.ord) into v_keys
  from jsonb_array_elements(p_stages) with ordinality as e(value, ord);
  if not coalesce(v_keys in (array['cutting', 'drilling', 'banding', 'assembly'], array['cutting', 'drilling', 'banding', 'lacquer', 'assembly']), false) then
    raise exception 'stages must be cutting, drilling, banding, optional lacquer and assembly, in this order' using errcode = '23514';
  end if;

  if exists (
    select 1 from (
      select s.*, lag(s.planned_start) over w as prev_start, lag(s.planned_end) over w as prev_end
      from jsonb_array_elements(p_stages) with ordinality as e(value, ord)
      cross join lateral jsonb_to_record(e.value) as s(stage text, kind text, total integer, total_minutes integer, planned_start date, planned_end date)
      window w as (order by e.ord)
    ) x
    where x.kind is distinct from case
        when x.stage = 'lacquer' or (x.stage = 'banding' and v_external) then 'external'
        else 'workshop'
      end
      or x.total is null or x.total < 0 or x.total_minutes < 0
      or x.planned_start is null or x.planned_end is null or x.planned_end < x.planned_start
      or x.planned_start < x.prev_start or x.planned_end < x.prev_end
  ) then
    raise exception 'stage kinds, totals or dates are invalid' using errcode = '23514';
  end if;

  if (not exists (select 1 from public.quote_items where quote_id = p_id)
      and not exists (select 1 from public.quote_custom_cabinets where quote_id = p_id))
    or (select sum((e.value->>'total')::integer) from jsonb_array_elements(p_stages) as e(value)) = 0
    or (select (e.value->>'total')::integer from jsonb_array_elements(p_stages) as e(value) where e.value->>'stage' = 'assembly') = 0 then
    raise exception 'a production needs cabinets and panels' using errcode = '23514';
  end if;

  select (e.value->>'planned_end')::date into v_end
  from jsonb_array_elements(p_stages) as e(value) where e.value->>'stage' = 'assembly';

  insert into public.productions (quote_id, banding_external, promised_end, planned_end)
  values (p_id, v_external, v_end, v_end);

  insert into public.production_stages (quote_id, stage, kind, total, total_minutes, planned_start, planned_end, promised_start, promised_end, promised_date)
  select p_id, s.stage, s.kind, s.total, s.total_minutes, s.planned_start, s.planned_end, s.planned_start, s.planned_end,
    case when s.kind = 'external' then s.planned_end end
  from jsonb_to_recordset(p_stages) as s(stage text, kind text, total integer, total_minutes integer, planned_start date, planned_end date);

  update public.quotes set
    status = 'in_production',
    production_started_at = now(),
    frozen_prices = public.frozen_prices_of(p_id)
  where id = p_id;
end;
$$;

create function public.set_stage_progress(p_id uuid, p_stage text, p_done integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stage public.production_stages;
begin
  perform public.lock_production(p_id, false);
  select * into v_stage from public.production_stages where quote_id = p_id and stage = p_stage for update;
  if not found or v_stage.kind <> 'workshop' then
    raise exception 'progress is recorded only for workshop stages' using errcode = '23514';
  end if;
  if p_done is null or p_done < 0 or p_done > v_stage.total then
    raise exception 'progress must be between 0 and the stage total' using errcode = '23514';
  end if;
  if p_done <> v_stage.done then
    update public.production_stages set
      done = p_done,
      actual_end = case when p_done = total then (now() at time zone 'Europe/Warsaw')::date end
    where quote_id = p_id and stage = p_stage;
    insert into public.production_progress (quote_id, stage, delta, done_after, by_email)
    values (p_id, p_stage, p_done - v_stage.done, p_done, coalesce(auth.email(), ''));
  end if;
  perform public.mark_produced_if_done(p_id);
end;
$$;

create function public.set_external_dates(p_id uuid, p_stage text, p_promised_date date, p_handed_over_at date, p_returned_at date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.lock_production(p_id, false);
  perform 1 from public.production_stages where quote_id = p_id and stage = p_stage and kind = 'external' for update;
  if not found then
    raise exception 'dates are recorded only for external stages' using errcode = '23514';
  end if;
  if p_promised_date is null then
    raise exception 'an external stage needs a promised date' using errcode = '23514';
  end if;
  if p_returned_at is not null and (p_handed_over_at is null or p_returned_at < p_handed_over_at) then
    raise exception 'a stage returns on or after the day it was handed over' using errcode = '23514';
  end if;
  update public.production_stages set
    promised_date = p_promised_date,
    handed_over_at = p_handed_over_at,
    returned_at = p_returned_at,
    actual_end = p_returned_at
  where quote_id = p_id and stage = p_stage;
  perform public.mark_produced_if_done(p_id);
end;
$$;

create function public.set_banding_external(p_id uuid, p_external boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_external boolean := coalesce(p_external, false);
begin
  perform public.lock_production(p_id, true);
  update public.production_stages set
    kind = case when v_external then 'external' else 'workshop' end,
    promised_date = case when v_external then planned_end end
  where quote_id = p_id and stage = 'banding' and done = 0 and handed_over_at is null;
  if not found then
    raise exception 'banding has already started' using errcode = '23514';
  end if;
  update public.productions set banding_external = v_external where quote_id = p_id;
end;
$$;

create function public.finish_production(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.lock_production(p_id, true);
  if not public.mark_produced_if_done(p_id) then
    raise exception 'assembly or an external stage is not finished' using errcode = '23514';
  end if;
end;
$$;

create function public.revert_production(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  update public.quotes set status = 'completed', production_started_at = null, produced_at = null, frozen_prices = null
  where id = p_id and status in ('in_production', 'produced');
  if not found then
    raise exception 'only a project in production can be reverted' using errcode = '23514';
  end if;
  delete from public.productions where quote_id = p_id;
end;
$$;

revoke all on function public.frozen_prices_of(uuid), public.lock_production(uuid, boolean), public.mark_produced_if_done(uuid) from public, anon, authenticated;
revoke all on function
  public.can_manage_production(uuid), public.start_production(uuid, boolean, jsonb), public.set_stage_progress(uuid, text, integer),
  public.set_external_dates(uuid, text, date, date, date), public.set_banding_external(uuid, boolean),
  public.finish_production(uuid), public.revert_production(uuid)
from public, anon;
grant execute on function
  public.can_manage_production(uuid), public.start_production(uuid, boolean, jsonb), public.set_stage_progress(uuid, text, integer),
  public.set_external_dates(uuid, text, date, date, date), public.set_banding_external(uuid, boolean),
  public.finish_production(uuid), public.revert_production(uuid)
to authenticated, service_role;
