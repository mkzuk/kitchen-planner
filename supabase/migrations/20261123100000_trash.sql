-- Soft delete: marked rows stay in the table, invisible to signed-in users.

do $$
declare
  t text;
begin
  foreach t in array array['quotes', 'clients', 'cabinets', 'drawers', 'accessories', 'accessory_types', 'plate_categories', 'worktop_categories', 'front_finishes', 'offer_fronts'] loop
    execute format('alter table public.%I add column deleted_at timestamptz, add column deleted_by uuid references public.profiles (id) on delete set null', t);
    execute format('create index %I on public.%I (deleted_at) where deleted_at is not null', t || '_deleted', t);
  end loop;
  foreach t in array array['quotes', 'accessories', 'accessory_types', 'drawers', 'front_finishes', 'offer_fronts', 'plate_categories', 'worktop_categories'] loop
    execute format('drop index public.%I', t || '_name_unique');
    execute format('create unique index %I on public.%I (lower(name)) where deleted_at is null', t || '_name_unique', t);
  end loop;
end;
$$;

drop index public.cabinets_name_unique;
create unique index cabinets_name_unique on public.cabinets (lower(name)) where listed and deleted_at is null;

drop policy "quotes: read" on public.quotes;
create policy "quotes: read" on public.quotes for select
  to authenticated using (deleted_at is null and ((select public.can_view_quote(created_by))));

drop policy "clients: read" on public.clients;
create policy "clients: read" on public.clients for select
  to authenticated using (deleted_at is null and ((select public.sees_client(id, created_by))));

drop policy "cabinets: read" on public.cabinets;
create policy "cabinets: read" on public.cabinets for select
  to authenticated using (deleted_at is null and ((select public.has_permission('cabinets.edit')) or (select public.has_permission('settings.view'))));

drop policy "drawers: read" on public.drawers;
create policy "drawers: read" on public.drawers for select
  to authenticated using (deleted_at is null and ((select public.has_permission('cabinets.edit')) or (select public.has_permission('settings.view'))));

drop policy "accessories: read" on public.accessories;
create policy "accessories: read" on public.accessories for select
  to authenticated using (deleted_at is null and (
    (select public.has_permission('accessories.edit'))
    or (select public.has_permission('settings.view'))
    or (select public.has_permission('cabinets.edit'))
  ));

drop policy "accessory_types: read" on public.accessory_types;
create policy "accessory_types: read" on public.accessory_types for select
  to authenticated using (deleted_at is null and (
    (select public.has_permission('accessories.edit'))
    or (select public.has_permission('settings.view'))
    or (select public.has_permission('cabinets.edit'))
  ));

drop policy "plate_categories: read" on public.plate_categories;
create policy "plate_categories: read" on public.plate_categories for select
  to authenticated using (deleted_at is null and ((select public.has_permission('settings.view'))));

drop policy "worktop_categories: read" on public.worktop_categories;
create policy "worktop_categories: read" on public.worktop_categories for select
  to authenticated using (deleted_at is null and ((select public.has_permission('settings.view'))));

drop policy "front_finishes: read" on public.front_finishes;
create policy "front_finishes: read" on public.front_finishes for select
  to authenticated using (deleted_at is null and ((select public.has_permission('settings.view'))));

drop policy "offer_fronts: read" on public.offer_fronts;
create policy "offer_fronts: read" on public.offer_fronts for select
  to authenticated using (deleted_at is null and ((select public.has_permission('settings.view'))));

drop policy "cabinet_sections: read" on public.cabinet_sections;
create policy "cabinet_sections: read" on public.cabinet_sections for select
  to authenticated using (((select public.has_permission('cabinets.edit')) or (select public.has_permission('settings.view')))
    and exists (select 1 from public.cabinets c where c.id = cabinet_id and c.deleted_at is null));

drop policy "cabinet_accessories: read" on public.cabinet_accessories;
create policy "cabinet_accessories: read" on public.cabinet_accessories for select
  to authenticated using (((select public.has_permission('cabinets.edit')) or (select public.has_permission('settings.view')))
    and exists (select 1 from public.cabinets c where c.id = cabinet_id and c.deleted_at is null));

drop policy "cabinet_door_items: read" on public.cabinet_door_items;
create policy "cabinet_door_items: read" on public.cabinet_door_items for select
  to authenticated using (((select public.has_permission('cabinets.edit')) or (select public.has_permission('settings.view')))
    and exists (select 1 from public.cabinets c where c.id = cabinet_id and c.deleted_at is null));

drop policy "drawer_accessories: read" on public.drawer_accessories;
create policy "drawer_accessories: read" on public.drawer_accessories for select
  to authenticated using (((select public.has_permission('cabinets.edit')) or (select public.has_permission('settings.view')))
    and exists (select 1 from public.drawers d where d.id = drawer_id and d.deleted_at is null));

create or replace view public.accessory_names as
  select id, name
  from public.accessories
  where is_active
    and deleted_at is null
    and exists (
      select 1 from public.profiles
      where id = auth.uid() and rola in ('stolarz', 'admin') and is_active
    );

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (to_jsonb(new)->>'deleted_at') is distinct from (to_jsonb(old)->>'deleted_at') then
    return new;
  end if;
  new.updated_at = now();
  return new;
end;
$$;

drop policy "plate_categories: insert" on public.plate_categories;
create policy "plate_categories: insert" on public.plate_categories for insert
  to authenticated with check (deleted_at is null and deleted_by is null and ((select public.has_permission('settings.edit'))));

drop policy "worktop_categories: insert" on public.worktop_categories;
create policy "worktop_categories: insert" on public.worktop_categories for insert
  to authenticated with check (deleted_at is null and deleted_by is null and ((select public.has_permission('settings.edit'))));

drop policy "front_finishes: insert" on public.front_finishes;
create policy "front_finishes: insert" on public.front_finishes for insert
  to authenticated with check (deleted_at is null and deleted_by is null and ((select public.has_permission('settings.edit'))));

drop policy "offer_fronts: insert" on public.offer_fronts;
create policy "offer_fronts: insert" on public.offer_fronts for insert
  to authenticated with check (deleted_at is null and deleted_by is null and ((select public.has_permission('settings.edit'))));

drop policy "accessories: insert" on public.accessories;
create policy "accessories: insert" on public.accessories for insert
  to authenticated with check (deleted_at is null and deleted_by is null and ((select public.has_permission('accessories.edit'))));

create function public.cabinet_is_live(p_cabinet uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.cabinets c
    where c.id = p_cabinet and c.deleted_at is null
      and (c.listed or exists (
        select 1 from public.quote_items qi join public.quotes q on q.id = qi.quote_id
        where qi.cabinet_id = c.id and q.deleted_at is null
      ))
  );
$$;

create function public.trash_blocker(p_table text, p_id uuid, p_include_trashed boolean)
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

  else
    null;
  end case;
  return null;
end;
$$;

create function public.soft_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_msg text;
begin
  -- Real delete without a signed-in user, or when the purge RPC set app.hard_delete for its transaction.
  if auth.uid() is null or current_setting('app.hard_delete', true) = 'on' then
    return old;
  end if;
  v_msg := public.trash_blocker(tg_table_name, old.id, false);
  if v_msg is not null then
    raise exception '%', v_msg using errcode = '23503';
  end if;
  execute format('update public.%I set deleted_at = now(), deleted_by = $1 where id = $2', tg_table_name) using auth.uid(), old.id;
  if tg_table_name = 'quotes' then
    update public.cabinets c set deleted_at = now(), deleted_by = auth.uid()
    where not c.listed and c.deleted_at is null
      and exists (select 1 from public.quote_items qi where qi.quote_id = old.id and qi.cabinet_id = c.id)
      and not public.cabinet_is_live(c.id);
  end if;
  return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['quotes', 'clients', 'cabinets', 'drawers', 'accessories', 'accessory_types', 'plate_categories', 'worktop_categories', 'front_finishes', 'offer_fronts'] loop
    execute format('create trigger %I before delete on public.%I for each row execute function public.soft_delete()', t || '_soft_delete', t);
  end loop;
end;
$$;

create function public.can_trash_quote(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.quotes q
    where q.id = p_id and q.status in ('active', 'completed', 'archived')
      and (public.is_admin() or (q.created_by = auth.uid() and public.has_permission('quotes.own')))
  );
$$;

drop policy "quotes: delete editable" on public.quotes;
create policy "quotes: delete trashable" on public.quotes for delete
  to authenticated using ((select public.can_trash_quote(id)));

create or replace function public.can_edit_quote(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.quotes q
    where q.id = p_id and q.deleted_at is null and q.status in ('active', 'completed')
      and (public.is_admin() or (q.created_by = auth.uid() and public.has_permission('quotes.own')))
  );
$$;

create or replace function public.lock_editable_quote(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quote public.quotes;
begin
  select * into v_quote from public.quotes where id = p_id for update;
  if not found or v_quote.deleted_at is not null or v_quote.status not in ('active', 'completed')
    or not (public.is_admin() or (v_quote.created_by = auth.uid() and public.has_permission('quotes.own'))) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.cabinet_is_live(uuid), public.trash_blocker(text, uuid, boolean), public.soft_delete() from public, anon, authenticated;
revoke all on function public.can_trash_quote(uuid) from public, anon;
grant execute on function public.can_trash_quote(uuid) to authenticated, service_role;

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
  v_extras_before := (select coalesce(jsonb_object_agg(x.accessory_id, x.n), '{}'::jsonb) from public.quote_accessory_excess(p_id) x);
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
    where a.id is null or a.deleted_at is not null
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
  if p_fields ? 'accessory_prices' and (
    jsonb_typeof(p_fields->'accessory_prices') is distinct from 'object'
    or exists (
      select 1 from jsonb_each(p_fields->'accessory_prices') as x(key, value)
      where x.key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or not exists (select 1 from public.accessories a where a.id = x.key::uuid and a.deleted_at is null)
        or jsonb_typeof(x.value) <> 'number'
        or x.value::numeric < 0 or x.value::numeric > 99999999.99
    )
  ) then
    raise exception 'accessory prices map dictionary accessories to net prices of 0–99999999.99' using errcode = '23514';
  end if;
  if p_fields ? 'accessory_prices' and not public.has_permission('quotes.override_accessory_price')
    and exists (select 1 from public.quotes q where q.id = p_id and q.accessory_prices is distinct from p_fields->'accessory_prices') then
    raise exception 'changing accessory prices in a project needs quotes.override_accessory_price' using errcode = '42501';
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
    accessory_prices = coalesce(p_fields->'accessory_prices', accessory_prices),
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
  insert into public.quote_items (quote_id, position, cabinet_id, wall, offset_mm, island_side, height_mm, host_position, materials, own_accessories, visible_sides)
  select p_id, e.ord::integer, x.cabinet_id, x.wall, x.offset_mm, x.island_side, x.height_mm, x.host_position, coalesce(x.materials, '{}'::jsonb), coalesce(x.own_accessories, false), x.visible_sides
  from jsonb_array_elements(p_items) with ordinality as e(value, ord)
  cross join lateral jsonb_to_record(e.value) as x(cabinet_id uuid, wall text, offset_mm integer, island_side text, height_mm integer, host_position integer, materials jsonb, own_accessories boolean, visible_sides text);
  insert into public.quote_item_accessories (quote_id, position, accessory_id, quantity)
  select p_id, e.ord::integer, (x.value->>'accessory_id')::uuid, (x.value->>'quantity')::integer
  from jsonb_array_elements(p_items) with ordinality as e(value, ord)
  cross join lateral jsonb_array_elements(coalesce(e.value->'extra_accessories', '[]'::jsonb)) as x(value);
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
  p_sink boolean default false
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
    where e.key not in ('bok', 'wieniec_dolny', 'wieniec_gorny', 'szpros', 'polka', 'polka_stala', 'plecy', 'dno_szuflady', 'plecy_szuflady', 'szpros_zlew', 'front')
      or jsonb_typeof(e.value) <> 'array' or jsonb_array_length(e.value) <> 2
      or exists (
        select 1 from jsonb_array_elements(e.value) as n(value)
        where jsonb_typeof(n.value) <> 'number' or (n.value)::numeric not in (0, 1, 2)
      )
  ) then
    raise exception 'edge banding must map known parts to two edge counts of 0–2' using errcode = '23514';
  end if;

  insert into public.cabinets (name, cabinet_type, width_mm, depth_mm, listed, edge_banding, labels, assembly_minutes, sink)
  values (p_name, p_cabinet_type, p_width_mm, p_depth_mm, coalesce(p_listed, true), p_edge_banding, coalesce(p_labels, '{}'), coalesce(p_assembly_minutes, 15), coalesce(p_sink, false))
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

create or replace function public.create_drawer(p_name text, p_back_height_mm integer, p_accessories jsonb)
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

  insert into public.drawers (name, back_height_mm) values (p_name, p_back_height_mm) returning id into v_id;

  insert into public.drawer_accessories (drawer_id, accessory_id, quantity)
  select v_id, x.accessory_id, x.quantity
  from jsonb_to_recordset(coalesce(p_accessories, '[]'::jsonb)) as x(accessory_id uuid, quantity integer);

  return v_id;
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
    or not exists (select 1 from public.quotes q where q.id = p_id and q.deleted_at is null and public.can_view_quote(q.created_by)) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  insert into public.quotes (
    name, client_name, client_phone, client_address, client_email, client_id, created_by, copied_from, plate_category_id, worktop_category_id,
    worktop_m, coefficient, discount_pct, lower_height_mm, upper_height_mm, room_width_mm, room_length_mm, room_height_mm,
    island_x_mm, island_y_mm, island_rotation, edge_banding_price, pvc_edge_price, panel_cutting_price, services_vat_rate,
    back_plate_id, front_plate_id, front_finish_id, group_materials, thick_banding_price, panel_gluing_price, thick_banding_m, panel_gluing_m2,
    architect_commission_pct, factory_discount_pct, installation_pct, customer_service_pct, accessory_prices, offer_mode, offer_front_id, offer_group_fronts, plinth_height_mm, material_colors
  )
  select public.copy_name(name), client_name, client_phone, client_address, client_email, client_id, auth.uid(), id, plate_category_id, worktop_category_id,
    worktop_m, coefficient, discount_pct, lower_height_mm, upper_height_mm, room_width_mm, room_length_mm, room_height_mm,
    island_x_mm, island_y_mm, island_rotation, edge_banding_price, pvc_edge_price, panel_cutting_price, services_vat_rate,
    back_plate_id, front_plate_id, front_finish_id, group_materials, thick_banding_price, panel_gluing_price, thick_banding_m, panel_gluing_m2,
    architect_commission_pct, factory_discount_pct, installation_pct, customer_service_pct, accessory_prices, offer_mode, offer_front_id, offer_group_fronts, plinth_height_mm, material_colors
  from public.quotes where id = p_id
  returning id into v_id;
  insert into public.quote_items (quote_id, position, cabinet_id, wall, offset_mm, island_side, height_mm, host_position, materials, own_accessories, visible_sides)
  select v_id, position, cabinet_id, wall, offset_mm, island_side, height_mm, host_position, materials, own_accessories, visible_sides from public.quote_items where quote_id = p_id;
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

create or replace function public.can_view_client(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.clients c
    where c.id = p_id and c.deleted_at is null and (
      public.is_admin() or public.has_permission('quotes.view_all') or c.created_by = auth.uid()
      or exists (select 1 from public.quotes q where q.client_id = c.id and q.created_by = auth.uid())
    )
  );
$$;

revoke all on function public.create_cabinet(text, text, integer, integer, jsonb, jsonb, boolean, jsonb, text[], integer, boolean) from public, anon;
grant execute on function public.create_cabinet(text, text, integer, integer, jsonb, jsonb, boolean, jsonb, text[], integer, boolean) to authenticated, service_role;
revoke all on function public.create_drawer(text, integer, jsonb) from public, anon;
grant execute on function public.create_drawer(text, integer, jsonb) to authenticated, service_role;
revoke all on function public.can_view_client(uuid) from public, anon;
grant execute on function public.can_view_client(uuid) to authenticated, service_role;

create or replace function public.can_manage_production(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.quotes q
    where q.id = p_id and q.deleted_at is null and q.status in ('completed', 'in_production', 'produced')
      and (public.is_admin() or (q.created_by = auth.uid() and public.has_permission('quotes.own')))
  );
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
  if not found or v_quote.deleted_at is not null or v_quote.status not in ('active', 'completed', 'in_production', 'produced')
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
