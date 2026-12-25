alter table public.furniture_settings
  add column lower_height_mm integer not null default 720 check (lower_height_mm between 300 and 1200),
  add column upper_height_mm integer not null default 720 check (upper_height_mm between 200 and 1200);

create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and name <> ''),
  client_name text not null default '',
  client_phone text not null default '',
  client_address text not null default '',
  status text not null default 'active' check (status in ('active', 'archived')),
  created_by uuid not null default auth.uid() references public.profiles (id) on delete restrict,
  copied_from uuid references public.quotes (id) on delete set null,
  plate_category_id uuid references public.plate_categories (id) on delete restrict,
  worktop_category_id uuid references public.worktop_categories (id) on delete restrict,
  worktop_m numeric(7, 2) not null default 0 check (worktop_m between 0 and 1000),
  coefficient numeric(6, 2) not null check (coefficient > 0),
  lower_height_mm integer not null check (lower_height_mm between 300 and 1200),
  upper_height_mm integer not null check (upper_height_mm between 200 and 1200),
  room_width_mm integer not null default 3600 check (room_width_mm between 1000 and 20000),
  room_length_mm integer not null default 3000 check (room_length_mm between 1000 and 20000),
  room_height_mm integer not null default 2600 check (room_height_mm between 2000 and 4000),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index quotes_created_by on public.quotes (created_by);

create trigger quotes_touch_updated_at
  before update on public.quotes
  for each row execute function public.touch_updated_at();

create table public.quote_items (
  quote_id uuid not null references public.quotes (id) on delete cascade,
  position integer not null check (position > 0),
  cabinet_id uuid not null references public.cabinets (id) on delete restrict,
  wall text check (wall in ('north', 'east', 'south', 'west')),
  offset_mm integer check (offset_mm between 0 and 20000),
  primary key (quote_id, position),
  check ((wall is null) = (offset_mm is null))
);

create index quote_items_cabinet on public.quote_items (cabinet_id);

create function public.can_view_quote(p_created_by uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin()
    or public.has_permission('quotes.view_all')
    or (p_created_by = auth.uid() and public.has_permission('quotes.own'));
$$;

create function public.can_edit_quote(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.quotes q
    where q.id = p_id and q.status = 'active'
      and (public.is_admin() or (q.created_by = auth.uid() and public.has_permission('quotes.own')))
  );
$$;

alter table public.quotes enable row level security;
alter table public.quote_items enable row level security;

create policy "quotes: read" on public.quotes for select
  to authenticated using ((select public.can_view_quote(created_by)));
create policy "quotes: delete active" on public.quotes for delete
  to authenticated using (status = 'active' and (select public.can_edit_quote(id)));
create policy "quote_items: read" on public.quote_items for select
  to authenticated using (exists (select 1 from public.quotes q where q.id = quote_id));

revoke all on public.quotes, public.quote_items from anon, authenticated;
grant select, delete on public.quotes to authenticated;
grant select on public.quote_items to authenticated;
grant select, insert, update, delete on public.quotes, public.quote_items to service_role;
revoke all on function public.can_view_quote(uuid), public.can_edit_quote(uuid) from public, anon;
grant execute on function public.can_view_quote(uuid), public.can_edit_quote(uuid) to authenticated, service_role;

create function public.create_quote(p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.has_permission('quotes.own') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  insert into public.quotes (name, created_by, coefficient, lower_height_mm, upper_height_mm)
  select btrim(p_name), auth.uid(), s.quote_coefficient, s.lower_height_mm, s.upper_height_mm
  from public.furniture_settings s
  returning id into v_id;
  if v_id is null then
    raise exception 'furniture settings missing' using errcode = '23514';
  end if;
  return v_id;
end;
$$;

create function public.lock_editable_quote(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quote public.quotes;
begin
  select * into v_quote from public.quotes where id = p_id for update;
  if not found or v_quote.status <> 'active'
    or not (public.is_admin() or (v_quote.created_by = auth.uid() and public.has_permission('quotes.own'))) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
end;
$$;

create function public.save_quote(p_id uuid, p_fields jsonb, p_items jsonb)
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
    room_height_mm = (p_fields->>'room_height_mm')::integer
  where id = p_id;

  delete from public.quote_items where quote_id = p_id;
  insert into public.quote_items (quote_id, position, cabinet_id, wall, offset_mm)
  select p_id, e.ord::integer, x.cabinet_id, x.wall, x.offset_mm
  from jsonb_array_elements(p_items) with ordinality as e(value, ord)
  cross join lateral jsonb_to_record(e.value) as x(cabinet_id uuid, wall text, offset_mm integer);
end;
$$;

create function public.archive_quote(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.lock_editable_quote(p_id);
  update public.quotes set status = 'archived', archived_at = now() where id = p_id;
end;
$$;

create function public.copy_quote(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.has_permission('quotes.own')
    or not exists (select 1 from public.quotes q where q.id = p_id and public.can_view_quote(q.created_by)) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  insert into public.quotes (
    name, client_name, client_phone, client_address, created_by, copied_from, plate_category_id, worktop_category_id,
    worktop_m, coefficient, lower_height_mm, upper_height_mm, room_width_mm, room_length_mm, room_height_mm
  )
  select name || ' (kopia)', client_name, client_phone, client_address, auth.uid(), id, plate_category_id, worktop_category_id,
    worktop_m, coefficient, lower_height_mm, upper_height_mm, room_width_mm, room_length_mm, room_height_mm
  from public.quotes where id = p_id
  returning id into v_id;
  insert into public.quote_items (quote_id, position, cabinet_id, wall, offset_mm)
  select v_id, position, cabinet_id, wall, offset_mm from public.quote_items where quote_id = p_id;
  return v_id;
end;
$$;

revoke all on function public.lock_editable_quote(uuid) from public, anon, authenticated;
revoke all on function public.create_quote(text), public.save_quote(uuid, jsonb, jsonb), public.archive_quote(uuid), public.copy_quote(uuid) from public, anon;
grant execute on function public.create_quote(text), public.save_quote(uuid, jsonb, jsonb), public.archive_quote(uuid), public.copy_quote(uuid)
  to authenticated, service_role;
