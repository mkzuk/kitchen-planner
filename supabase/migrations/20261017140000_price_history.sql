create table public.accessory_prices (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.accessories (id) on delete cascade,
  price numeric(10, 2) not null check (price >= 0),
  valid_from date not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index accessory_prices_one_active_per_day on public.accessory_prices (item_id, valid_from) where is_active;

insert into public.accessory_prices (item_id, price, valid_from) select id, price, date '2000-01-01' from public.accessories;

comment on column public.accessories.price is 'Initial price only; the price on a date comes from public.accessory_prices.';

-- Before the first entry the earliest active price applies.
create function public.accessory_prices_on(p_item uuid, p_date date)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select p.price from public.accessory_prices p where p.item_id = p_item and p.is_active and p.valid_from <= p_date order by p.valid_from desc limit 1),
    (select p.price from public.accessory_prices p where p.item_id = p_item and p.is_active order by p.valid_from limit 1)
  );
$$;

create function public.current_price(public.accessories)
returns numeric
language sql
stable
set search_path = ''
as $$
  select public.accessory_prices_on($1.id, (now() at time zone 'Europe/Warsaw')::date);
$$;

create function public.accessory_prices_initial()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.accessory_prices (item_id, price, valid_from) values (new.id, new.price, date '2000-01-01');
  return new;
end;
$$;

create trigger accessories_initial_price
  after insert on public.accessories
  for each row execute function public.accessory_prices_initial();

create function public.accessory_prices_keep_current()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.is_active and not new.is_active and coalesce(current_setting('furniture.replacing_price', true), '') <> 'on' then
    perform pg_advisory_xact_lock(hashtext('accessory_prices:' || new.item_id::text));
    if not exists (
      select 1 from public.accessory_prices p
      where p.item_id = new.item_id and p.is_active and p.id <> new.id and p.valid_from <= (now() at time zone 'Europe/Warsaw')::date
    ) then
      raise exception 'an item must keep an active price valid today' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger accessory_prices_keep_current
  before update on public.accessory_prices
  for each row execute function public.accessory_prices_keep_current();

create function public.accessory_prices_replace_same_day()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_active then
    perform set_config('furniture.replacing_price', 'on', true);
    update public.accessory_prices set is_active = false where item_id = new.item_id and valid_from = new.valid_from and is_active;
    perform set_config('furniture.replacing_price', '', true);
  end if;
  return new;
end;
$$;

create trigger accessory_prices_replace_same_day
  before insert on public.accessory_prices
  for each row execute function public.accessory_prices_replace_same_day();

alter table public.accessory_prices enable row level security;
create policy "accessory_prices: read" on public.accessory_prices for select to authenticated using ((select public.has_permission('accessories.edit')) or (select public.has_permission('settings.view')) or (select public.has_permission('cabinets.edit')));
create policy "accessory_prices: add" on public.accessory_prices for insert to authenticated with check ((select public.has_permission('accessories.edit')));
create policy "accessory_prices: archive" on public.accessory_prices for update to authenticated using ((select public.has_permission('accessories.edit'))) with check ((select public.has_permission('accessories.edit')));

revoke all on public.accessory_prices from anon, authenticated;
grant select, insert on public.accessory_prices to authenticated;
grant update (is_active) on public.accessory_prices to authenticated;
grant select, insert, update, delete on public.accessory_prices to service_role;
revoke all on function public.current_price(public.accessories), public.accessory_prices_on(uuid, date) from public, anon;
grant execute on function public.current_price(public.accessories), public.accessory_prices_on(uuid, date) to authenticated, service_role;

revoke update on public.accessories from authenticated;
grant update (name, vat_rate, is_active) on public.accessories to authenticated;

create table public.plate_prices (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.plate_categories (id) on delete cascade,
  price numeric(10, 2) not null check (price >= 0),
  valid_from date not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index plate_prices_one_active_per_day on public.plate_prices (item_id, valid_from) where is_active;

insert into public.plate_prices (item_id, price, valid_from) select id, price, date '2000-01-01' from public.plate_categories;

comment on column public.plate_categories.price is 'Initial price only; the price on a date comes from public.plate_prices.';

-- Before the first entry the earliest active price applies.
create function public.plate_prices_on(p_item uuid, p_date date)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select p.price from public.plate_prices p where p.item_id = p_item and p.is_active and p.valid_from <= p_date order by p.valid_from desc limit 1),
    (select p.price from public.plate_prices p where p.item_id = p_item and p.is_active order by p.valid_from limit 1)
  );
$$;

create function public.current_price(public.plate_categories)
returns numeric
language sql
stable
set search_path = ''
as $$
  select public.plate_prices_on($1.id, (now() at time zone 'Europe/Warsaw')::date);
$$;

create function public.plate_prices_initial()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.plate_prices (item_id, price, valid_from) values (new.id, new.price, date '2000-01-01');
  return new;
end;
$$;

create trigger plate_categories_initial_price
  after insert on public.plate_categories
  for each row execute function public.plate_prices_initial();

create function public.plate_prices_keep_current()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.is_active and not new.is_active and coalesce(current_setting('furniture.replacing_price', true), '') <> 'on' then
    perform pg_advisory_xact_lock(hashtext('plate_prices:' || new.item_id::text));
    if not exists (
      select 1 from public.plate_prices p
      where p.item_id = new.item_id and p.is_active and p.id <> new.id and p.valid_from <= (now() at time zone 'Europe/Warsaw')::date
    ) then
      raise exception 'an item must keep an active price valid today' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger plate_prices_keep_current
  before update on public.plate_prices
  for each row execute function public.plate_prices_keep_current();

create function public.plate_prices_replace_same_day()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_active then
    perform set_config('furniture.replacing_price', 'on', true);
    update public.plate_prices set is_active = false where item_id = new.item_id and valid_from = new.valid_from and is_active;
    perform set_config('furniture.replacing_price', '', true);
  end if;
  return new;
end;
$$;

create trigger plate_prices_replace_same_day
  before insert on public.plate_prices
  for each row execute function public.plate_prices_replace_same_day();

alter table public.plate_prices enable row level security;
create policy "plate_prices: read" on public.plate_prices for select to authenticated using ((select public.has_permission('settings.view')));
create policy "plate_prices: add" on public.plate_prices for insert to authenticated with check ((select public.has_permission('settings.edit')));
create policy "plate_prices: archive" on public.plate_prices for update to authenticated using ((select public.has_permission('settings.edit'))) with check ((select public.has_permission('settings.edit')));

revoke all on public.plate_prices from anon, authenticated;
grant select, insert on public.plate_prices to authenticated;
grant update (is_active) on public.plate_prices to authenticated;
grant select, insert, update, delete on public.plate_prices to service_role;
revoke all on function public.current_price(public.plate_categories), public.plate_prices_on(uuid, date) from public, anon;
grant execute on function public.current_price(public.plate_categories), public.plate_prices_on(uuid, date) to authenticated, service_role;

revoke update on public.plate_categories from authenticated;
grant update (name, vat_rate, is_active) on public.plate_categories to authenticated;

create table public.worktop_prices (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.worktop_categories (id) on delete cascade,
  price numeric(10, 2) not null check (price >= 0),
  valid_from date not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index worktop_prices_one_active_per_day on public.worktop_prices (item_id, valid_from) where is_active;

insert into public.worktop_prices (item_id, price, valid_from) select id, price, date '2000-01-01' from public.worktop_categories;

comment on column public.worktop_categories.price is 'Initial price only; the price on a date comes from public.worktop_prices.';

-- Before the first entry the earliest active price applies.
create function public.worktop_prices_on(p_item uuid, p_date date)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select p.price from public.worktop_prices p where p.item_id = p_item and p.is_active and p.valid_from <= p_date order by p.valid_from desc limit 1),
    (select p.price from public.worktop_prices p where p.item_id = p_item and p.is_active order by p.valid_from limit 1)
  );
$$;

create function public.current_price(public.worktop_categories)
returns numeric
language sql
stable
set search_path = ''
as $$
  select public.worktop_prices_on($1.id, (now() at time zone 'Europe/Warsaw')::date);
$$;

create function public.worktop_prices_initial()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.worktop_prices (item_id, price, valid_from) values (new.id, new.price, date '2000-01-01');
  return new;
end;
$$;

create trigger worktop_categories_initial_price
  after insert on public.worktop_categories
  for each row execute function public.worktop_prices_initial();

create function public.worktop_prices_keep_current()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.is_active and not new.is_active and coalesce(current_setting('furniture.replacing_price', true), '') <> 'on' then
    perform pg_advisory_xact_lock(hashtext('worktop_prices:' || new.item_id::text));
    if not exists (
      select 1 from public.worktop_prices p
      where p.item_id = new.item_id and p.is_active and p.id <> new.id and p.valid_from <= (now() at time zone 'Europe/Warsaw')::date
    ) then
      raise exception 'an item must keep an active price valid today' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger worktop_prices_keep_current
  before update on public.worktop_prices
  for each row execute function public.worktop_prices_keep_current();

create function public.worktop_prices_replace_same_day()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_active then
    perform set_config('furniture.replacing_price', 'on', true);
    update public.worktop_prices set is_active = false where item_id = new.item_id and valid_from = new.valid_from and is_active;
    perform set_config('furniture.replacing_price', '', true);
  end if;
  return new;
end;
$$;

create trigger worktop_prices_replace_same_day
  before insert on public.worktop_prices
  for each row execute function public.worktop_prices_replace_same_day();

alter table public.worktop_prices enable row level security;
create policy "worktop_prices: read" on public.worktop_prices for select to authenticated using ((select public.has_permission('settings.view')));
create policy "worktop_prices: add" on public.worktop_prices for insert to authenticated with check ((select public.has_permission('settings.edit')));
create policy "worktop_prices: archive" on public.worktop_prices for update to authenticated using ((select public.has_permission('settings.edit'))) with check ((select public.has_permission('settings.edit')));

revoke all on public.worktop_prices from anon, authenticated;
grant select, insert on public.worktop_prices to authenticated;
grant update (is_active) on public.worktop_prices to authenticated;
grant select, insert, update, delete on public.worktop_prices to service_role;
revoke all on function public.current_price(public.worktop_categories), public.worktop_prices_on(uuid, date) from public, anon;
grant execute on function public.current_price(public.worktop_categories), public.worktop_prices_on(uuid, date) to authenticated, service_role;

revoke update on public.worktop_categories from authenticated;
grant update (name, vat_rate, is_active) on public.worktop_categories to authenticated;

alter table public.quotes
  add column price_date date not null default (now() at time zone 'Europe/Warsaw')::date check (price_date between date '2000-01-01' and date '2100-12-31'),
  add column frozen_prices jsonb;

create or replace function public.save_quote(p_id uuid, p_fields jsonb, p_items jsonb)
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
    room_height_mm = (p_fields->>'room_height_mm')::integer,
    price_date = coalesce((p_fields->>'price_date')::date, price_date)
  where id = p_id;

  delete from public.quote_items where quote_id = p_id;
  insert into public.quote_items (quote_id, position, cabinet_id, wall, offset_mm)
  select p_id, e.ord::integer, x.cabinet_id, x.wall, x.offset_mm
  from jsonb_array_elements(p_items) with ordinality as e(value, ord)
  cross join lateral jsonb_to_record(e.value) as x(cabinet_id uuid, wall text, offset_mm integer);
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
        ) a
      ), '{}'::jsonb),
      'plate', case when q.plate_category_id is null then null else public.plate_prices_on(q.plate_category_id, q.price_date) end,
      'worktop', case when q.worktop_category_id is null then null else public.worktop_prices_on(q.worktop_category_id, q.price_date) end
    )
  where q.id = p_id;
end;
$$;
