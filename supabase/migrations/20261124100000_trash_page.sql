-- Trash page: administrator-only RPCs over the soft-deleted rows.

create function public.trash_list()
returns table (kind text, id uuid, name text, detail text, status text, deleted_at timestamptz, deleted_by_email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  return query
  select r.kind, r.id, r.name, r.detail, r.status, r.deleted_at, coalesce(p.email, '')
  from (
    select 'quote'::text as kind, t.id, t.name, coalesce(t.client_name, '') as detail, t.status::text as status, t.deleted_at, t.deleted_by from public.quotes t
    union all select 'client', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.clients t
    union all select 'cabinet', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.cabinets t where t.listed
    union all select 'drawer', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.drawers t
    union all select 'accessory', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.accessories t
    union all select 'accessory_type', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.accessory_types t
    union all select 'plate_category', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.plate_categories t
    union all select 'worktop_category', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.worktop_categories t
    union all select 'front_finish', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.front_finishes t
    union all select 'offer_front', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.offer_fronts t
  ) r
  left join public.profiles p on p.id = r.deleted_by
  where r.deleted_at is not null
  order by r.deleted_at desc, r.name;
end;
$$;

revoke all on function public.trash_list() from public, anon;
grant execute on function public.trash_list() to authenticated, service_role;

create function public.trash_refs(p_table text, p_id uuid)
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
  union select 'accessories', a.accessory_id from public.cabinet_accessories a where p_table = 'cabinets' and a.cabinet_id = p_id
  union select 'drawers', s.drawer_id from public.cabinet_sections s where p_table = 'cabinets' and s.cabinet_id = p_id and s.drawer_id is not null
  union select 'drawers', d.drawer_id from public.cabinet_door_items d where p_table = 'cabinets' and d.cabinet_id = p_id and d.drawer_id is not null
  union select 'accessories', a.accessory_id from public.drawer_accessories a where p_table = 'drawers' and a.drawer_id = p_id
  union select 'accessory_types', a.type_id from public.accessories a where p_table = 'accessories' and a.id = p_id and a.type_id is not null;
$$;

revoke all on function public.trash_refs(text, uuid) from public, anon, authenticated;
grant execute on function public.trash_refs(text, uuid) to service_role;

create function public.trash_restore_row(p_table text, p_id uuid, p_done jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_trashed boolean;
  v_check boolean := p_table <> 'clients';
  v_clash boolean;
  v_dep record;
  v_rows int;
begin
  execute format('select name, deleted_at is not null from public.%I where id = $1', p_table) into v_name, v_trashed using p_id;
  if not coalesce(v_trashed, false) then
    return p_done;
  end if;

  -- What the row needs comes back first, so it is live again before the row itself.
  for v_dep in
    select r.tbl, r.id from public.trash_refs(p_table, p_id) r
  loop
    p_done := public.trash_restore_row(v_dep.tbl, v_dep.id, p_done);
  end loop;

  if p_table = 'cabinets' then
    select c.listed into v_check from public.cabinets c where c.id = p_id;
  end if;
  if v_check then
    execute format('select exists (select 1 from public.%I where lower(name) = lower($1) and deleted_at is null and id <> $2%s)',
      p_table, case when p_table = 'cabinets' then ' and listed' else '' end)
      into v_clash using v_name, p_id;
    if v_clash then
      raise exception 'Istnieje już % o nazwie „%” — zmień jego nazwę i spróbuj ponownie.',
        case p_table
          when 'quotes' then 'projekt' when 'cabinets' then 'szafka' when 'drawers' then 'szuflada'
          when 'accessories' then 'akcesorium' when 'accessory_types' then 'typ akcesorium'
          when 'plate_categories' then 'kategoria płyt' when 'worktop_categories' then 'kategoria blatów'
          when 'front_finishes' then 'wykończenie frontu' when 'offer_fronts' then 'front w ofercie'
        end, v_name
        using errcode = '23505';
    end if;
  end if;

  execute format('update public.%I set deleted_at = null, deleted_by = null where id = $1 and deleted_at is not null', p_table) using p_id;
  get diagnostics v_rows = row_count;
  if v_rows = 0 or (p_table = 'cabinets' and not v_check) then
    return p_done;
  end if;
  return p_done || jsonb_build_array(jsonb_build_object(
    'kind', case p_table
      when 'quotes' then 'quote' when 'clients' then 'client' when 'cabinets' then 'cabinet' when 'drawers' then 'drawer'
      when 'accessories' then 'accessory' when 'accessory_types' then 'accessory_type' when 'plate_categories' then 'plate_category'
      when 'worktop_categories' then 'worktop_category' when 'front_finishes' then 'front_finish' when 'offer_fronts' then 'offer_front'
    end,
    'id', p_id,
    'name', v_name));
end;
$$;

revoke all on function public.trash_restore_row(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.trash_restore_row(text, uuid, jsonb) to service_role;

create function public.trash_restore(p_kind text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table text;
  v_name text;
  v_trashed boolean;
  v_done jsonb;
begin
  if not public.is_admin() then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  v_table := case p_kind
    when 'quote' then 'quotes' when 'client' then 'clients' when 'cabinet' then 'cabinets' when 'drawer' then 'drawers'
    when 'accessory' then 'accessories' when 'accessory_type' then 'accessory_types' when 'plate_category' then 'plate_categories'
    when 'worktop_category' then 'worktop_categories' when 'front_finish' then 'front_finishes' when 'offer_front' then 'offer_fronts'
  end;
  if v_table is not null then
    execute format('select name, deleted_at is not null from public.%I where id = $1%s', v_table, case when v_table = 'cabinets' then ' and listed' else '' end)
      into v_name, v_trashed using p_id;
  end if;
  if not coalesce(v_trashed, false) then
    raise exception 'not in the trash' using errcode = 'P0002';
  end if;
  v_done := public.trash_restore_row(v_table, p_id, '[]'::jsonb);
  if v_done -> -1 ->> 'id' is distinct from p_id::text then
    raise exception 'not in the trash' using errcode = 'P0002';
  end if;
  return jsonb_build_array(v_done -> -1) || (v_done - (jsonb_array_length(v_done) - 1));
end;
$$;

revoke all on function public.trash_restore(text, uuid) from public, anon;
grant execute on function public.trash_restore(text, uuid) to authenticated, service_role;

create function public.trash_purge_quote(p_quote uuid, p_with_dependencies boolean)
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
      array['cabinets', 'drawers', 'accessories', 'accessory_types', 'plate_categories', 'worktop_categories', 'front_finishes', 'offer_fronts', 'clients'], d.tbl)), '[]'::jsonb)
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
        end,
        'id', v_dep.id,
        'name', v_name));
    end if;
  end loop;
  return (select coalesce(jsonb_agg(e - 'rank' order by (e->>'rank')::int), '[]'::jsonb) from jsonb_array_elements(v_done) as x(e));
end;
$$;

revoke all on function public.trash_purge_quote(uuid, boolean) from public, anon, authenticated;
grant execute on function public.trash_purge_quote(uuid, boolean) to service_role;

drop function if exists public.trash_purge(text, uuid, boolean);

create function public.trash_purge(p_kind text, p_id uuid, p_with_dependencies boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table text;
  v_name text;
  v_trashed boolean;
  v_msg text;
  v_done jsonb := '[]'::jsonb;
  v_rows int;
begin
  if not public.is_admin() then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  v_table := case p_kind
    when 'quote' then 'quotes' when 'client' then 'clients' when 'cabinet' then 'cabinets' when 'drawer' then 'drawers'
    when 'accessory' then 'accessories' when 'accessory_type' then 'accessory_types' when 'plate_category' then 'plate_categories'
    when 'worktop_category' then 'worktop_categories' when 'front_finish' then 'front_finishes' when 'offer_front' then 'offer_fronts'
  end;
  if v_table is not null then
    execute format('select name, deleted_at is not null from public.%I where id = $1%s', v_table, case when v_table = 'cabinets' then ' and listed' else '' end)
      into v_name, v_trashed using p_id;
  end if;
  if not coalesce(v_trashed, false) then
    raise exception 'not in the trash' using errcode = 'P0002';
  end if;
  if v_table = 'quotes' then
    v_done := public.trash_purge_quote(p_id, p_with_dependencies);
  else
    v_msg := public.trash_blocker(v_table, p_id, true);
    if v_msg is not null then
      raise exception '%', v_msg using errcode = '23503';
    end if;
    perform set_config('app.hard_delete', 'on', true);
    execute format('delete from public.%I where id = $1 and deleted_at is not null', v_table) using p_id;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      raise exception 'not in the trash' using errcode = 'P0002';
    end if;
  end if;
  perform set_config('app.hard_delete', 'off', true);
  return jsonb_build_array(jsonb_build_object('kind', p_kind, 'id', p_id, 'name', v_name)) || v_done;
end;
$$;

revoke all on function public.trash_purge(text, uuid, boolean) from public, anon;
grant execute on function public.trash_purge(text, uuid, boolean) to authenticated, service_role;

create function public.trash_purge_candidates(p_quote uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if not exists (select 1 from public.quotes q where q.id = p_quote and q.deleted_at is not null) then
    raise exception 'not in the trash' using errcode = 'P0002';
  end if;
  -- A dry run of the purge, rolled back, so the list matches exactly what it would delete.
  begin
    v_result := public.trash_purge_quote(p_quote, true);
    raise exception 'dry run' using errcode = 'TPDRY';
  exception when sqlstate 'TPDRY' then
    null;
  end;
  return v_result;
end;
$$;

revoke all on function public.trash_purge_candidates(uuid) from public, anon;
grant execute on function public.trash_purge_candidates(uuid) to authenticated, service_role;
