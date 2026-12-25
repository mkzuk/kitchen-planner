create table public.accessory_types (
  id uuid primary key default gen_random_uuid(),
  code text unique check (code in ('legs', 'hinge', 'handle', 'runner', 'hanger')),
  name text not null check (name = btrim(name) and name <> ''),
  created_at timestamptz not null default now()
);

create unique index accessory_types_name_unique on public.accessory_types (lower(name));

insert into public.accessory_types (code, name) values
  ('legs', 'Nogi'),
  ('hinge', 'Zawias'),
  ('handle', 'Uchwyt'),
  ('runner', 'Prowadnica'),
  ('hanger', 'Zawieszka');

alter table public.accessory_types enable row level security;

create policy "accessory_types: read" on public.accessory_types for select
  to authenticated using (
    (select public.has_permission('accessories.edit'))
    or (select public.has_permission('settings.view'))
    or (select public.has_permission('cabinets.edit'))
  );
create policy "accessory_types: add" on public.accessory_types for insert
  to authenticated with check ((select public.has_permission('accessories.edit')) and code is null);
create policy "accessory_types: delete own" on public.accessory_types for delete
  to authenticated using ((select public.has_permission('accessories.edit')) and code is null);

revoke all on public.accessory_types from anon, authenticated;
grant select, delete on public.accessory_types to authenticated;
grant insert (name) on public.accessory_types to authenticated;
grant select, insert, update, delete on public.accessory_types to service_role;

alter table public.accessories add column type_id uuid references public.accessory_types (id) on delete restrict;

update public.accessories a set type_id = t.id
from public.accessory_types t
where t.code = case
  when a.name ilike 'zawias%' then 'hinge'
  when a.name ilike 'prowadnic%' then 'runner'
  when a.name ilike 'n_g%' or a.name ilike 'nó%k%' or a.name ilike 'nozk%' then 'legs'
  when a.name ilike 'uchwyt%' then 'handle'
  when a.name ilike 'zawiesz%' then 'hanger'
end;

insert into public.accessory_types (name)
select 'Inne' where exists (select 1 from public.accessories where type_id is null)
on conflict do nothing;

update public.accessories set type_id = (select id from public.accessory_types where lower(name) = 'inne')
where type_id is null;

alter table public.accessories alter column type_id set not null;
create index accessories_type on public.accessories (type_id);

grant update (type_id) on public.accessories to authenticated;

create function public.accessory_type_locked_when_used()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.type_id is distinct from old.type_id
    and exists (select 1 from public.cabinet_accessories where accessory_id = new.id) then
    raise exception 'accessory type cannot change while cabinets use it' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger accessories_type_locked_when_used
  before update of type_id on public.accessories
  for each row execute function public.accessory_type_locked_when_used();

insert into public.accessories (name, price, vat_rate, type_id)
select s.name, s.price, (select vat_accessories from public.furniture_settings limit 1), t.id
from (values ('Nóżka', 4, 'legs'), ('Zawieszka', 6, 'hanger'), ('Uchwyt', 15, 'handle')) as s(name, price, code)
join public.accessory_types t on t.code = s.code
where not exists (select 1 from public.accessories a where a.type_id = t.id)
  and not exists (select 1 from public.accessories a where lower(a.name) = lower(s.name))
  and exists (select 1 from public.furniture_settings);

alter table public.cabinets drop constraint cabinets_cabinet_type_check;
alter table public.cabinets add constraint cabinets_cabinet_type_check check (cabinet_type in ('upper', 'lower', 'tall', 'topper'));

-- Existing cabinets get the parts their type now requires; archived quotes price them at 0 so their totals stay.
with required as (
  select c.id as cabinet_id,
    (select a.id from public.accessories a join public.accessory_types t on t.id = a.type_id
      where t.code = case when c.cabinet_type = 'upper' then 'hanger' else 'legs' end
      order by a.is_active desc, a.created_at limit 1) as accessory_id,
    case when c.cabinet_type = 'upper' then 2 else 4 end as quantity
  from public.cabinets c
  where c.cabinet_type in ('lower', 'tall', 'upper')
    and not exists (
      select 1 from public.cabinet_accessories ca
      join public.accessories a on a.id = ca.accessory_id
      join public.accessory_types t on t.id = a.type_id
      where ca.cabinet_id = c.id and t.code = case when c.cabinet_type = 'upper' then 'hanger' else 'legs' end
    )
)
insert into public.cabinet_accessories (cabinet_id, accessory_id, quantity)
select cabinet_id, accessory_id, quantity from required where accessory_id is not null;

update public.quotes q
set frozen_prices = jsonb_set(
  coalesce(q.frozen_prices, jsonb_build_object('accessories', '{}'::jsonb, 'plate', null, 'worktop', null)),
  '{accessories}',
  coalesce(q.frozen_prices->'accessories', '{}'::jsonb) || coalesce((
    select jsonb_object_agg(a.id, 0)
    from public.accessories a
    join public.accessory_types t on t.id = a.type_id
    where t.code in ('legs', 'hanger')
      and not (coalesce(q.frozen_prices->'accessories', '{}'::jsonb) ? a.id::text)
  ), '{}'::jsonb)
)
where q.status = 'archived';

create or replace function public.create_cabinet(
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
  elsif p_cabinet_type = 'upper' then
    v_valid := v_hangers = array[2] and cardinality(v_legs) = 0;
  else
    v_valid := cardinality(v_legs) = 0 and cardinality(v_hangers) = 0;
  end if;
  if not v_valid then
    raise exception 'lower and tall cabinets need 2 or 4 legs, upper ones 2 hangers, toppers neither' using errcode = '23514';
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
