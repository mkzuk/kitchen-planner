alter table public.role_permissions drop constraint role_permissions_permission_check;
alter table public.role_permissions add constraint role_permissions_permission_check check (permission in ('carpenters.manage', 'quotes.view_all', 'cabinets.edit', 'accessories.edit', 'settings.edit', 'settings.view', 'quotes.own', 'quotes.custom_cabinet', 'quotes.extra_accessories', 'quotes.margin_discount', 'quotes.print_own', 'quotes.from_existing', 'quotes.override_accessory_price', 'settings.own', 'services.edit'));
alter table public.user_permissions drop constraint user_permissions_permission_check;
alter table public.user_permissions add constraint user_permissions_permission_check check (permission in ('carpenters.manage', 'quotes.view_all', 'cabinets.edit', 'accessories.edit', 'settings.edit', 'settings.view', 'quotes.own', 'quotes.custom_cabinet', 'quotes.extra_accessories', 'quotes.margin_discount', 'quotes.print_own', 'quotes.from_existing', 'quotes.override_accessory_price', 'settings.own', 'services.edit'));

create or replace function public.my_permissions()
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select k from unnest(array['carpenters.manage', 'quotes.view_all', 'cabinets.edit', 'accessories.edit', 'settings.edit', 'settings.view', 'quotes.own', 'quotes.custom_cabinet', 'quotes.extra_accessories', 'quotes.margin_discount', 'quotes.print_own', 'quotes.from_existing', 'quotes.override_accessory_price', 'settings.own', 'services.edit']) as k where public.has_permission(k);
$$;

insert into public.role_permissions (permission, enabled) values ('services.edit', false) on conflict (permission) do nothing;

create table public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and name <> ''),
  description text not null default '',
  unit text not null default 'szt' check (unit in ('szt', 'mb', 'm2', 'godz')),
  price numeric(10, 2) not null check (price >= 0),
  vat_rate numeric(5, 2) not null check (vat_rate between 0 and 100),
  minutes_per_unit integer not null default 0 check (minutes_per_unit between 0 and 1440),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id) on delete set null
);

create unique index services_name_unique on public.services (lower(name)) where deleted_at is null;
create index services_deleted on public.services (deleted_at) where deleted_at is not null;

create trigger services_touch_updated_at
  before update on public.services
  for each row execute function public.touch_updated_at();

create trigger services_soft_delete
  before delete on public.services
  for each row execute function public.soft_delete();

alter table public.services enable row level security;
create policy "services: read" on public.services for select
  to authenticated using (deleted_at is null and (
    (select public.has_permission('services.edit'))
    or (select public.has_permission('settings.view'))
    or (select public.has_permission('quotes.own'))
  ));
create policy "services: insert" on public.services for insert
  to authenticated with check (deleted_at is null and deleted_by is null and ((select public.has_permission('services.edit'))));
create policy "services: update" on public.services for update to authenticated using ((select public.has_permission('services.edit'))) with check ((select public.has_permission('services.edit')));
create policy "services: delete" on public.services for delete to authenticated using ((select public.has_permission('services.edit')));

revoke all on public.services from anon, authenticated;
grant select, insert, delete on public.services to authenticated;
grant update (name, description, unit, vat_rate, minutes_per_unit, is_active) on public.services to authenticated;
grant select, insert, update, delete on public.services to service_role;

create table public.service_prices (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.services (id) on delete cascade,
  price numeric(10, 2) not null check (price >= 0),
  valid_from date not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index service_prices_one_active_per_day on public.service_prices (item_id, valid_from) where is_active;

-- Before the first entry the earliest active price applies.
create function public.service_prices_on(p_item uuid, p_date date)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select p.price from public.service_prices p where p.item_id = p_item and p.is_active and p.valid_from <= p_date order by p.valid_from desc limit 1),
    (select p.price from public.service_prices p where p.item_id = p_item and p.is_active order by p.valid_from limit 1)
  );
$$;

create function public.current_price(public.services)
returns numeric
language sql
stable
set search_path = ''
as $$
  select public.service_prices_on($1.id, (now() at time zone 'Europe/Warsaw')::date);
$$;

create function public.service_prices_initial()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.service_prices (item_id, price, valid_from) values (new.id, new.price, date '2000-01-01');
  return new;
end;
$$;

create trigger services_initial_price
  after insert on public.services
  for each row execute function public.service_prices_initial();

create function public.service_prices_keep_current()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.is_active and not new.is_active and coalesce(current_setting('furniture.replacing_price', true), '') <> 'on' then
    perform pg_advisory_xact_lock(hashtext('service_prices:' || new.item_id::text));
    if not exists (
      select 1 from public.service_prices p
      where p.item_id = new.item_id and p.is_active and p.id <> new.id and p.valid_from <= (now() at time zone 'Europe/Warsaw')::date
    ) then
      raise exception 'an item must keep an active price valid today' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger service_prices_keep_current
  before update on public.service_prices
  for each row execute function public.service_prices_keep_current();

create function public.service_prices_replace_same_day()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_active then
    perform set_config('furniture.replacing_price', 'on', true);
    update public.service_prices set is_active = false where item_id = new.item_id and valid_from = new.valid_from and is_active;
    perform set_config('furniture.replacing_price', '', true);
  end if;
  return new;
end;
$$;

create trigger service_prices_replace_same_day
  before insert on public.service_prices
  for each row execute function public.service_prices_replace_same_day();

alter table public.service_prices enable row level security;
create policy "service_prices: read" on public.service_prices for select
  to authenticated using (
    (select public.has_permission('services.edit'))
    or (select public.has_permission('settings.view'))
    or (select public.has_permission('quotes.own'))
  );
create policy "service_prices: add" on public.service_prices for insert to authenticated with check ((select public.has_permission('services.edit')));
create policy "service_prices: archive" on public.service_prices for update to authenticated using ((select public.has_permission('services.edit'))) with check ((select public.has_permission('services.edit')));

revoke all on public.service_prices from anon, authenticated;
grant select, insert on public.service_prices to authenticated;
grant update (is_active) on public.service_prices to authenticated;
grant select, insert, update, delete on public.service_prices to service_role;
revoke all on function public.current_price(public.services), public.service_prices_on(uuid, date) from public, anon;
grant execute on function public.current_price(public.services), public.service_prices_on(uuid, date) to authenticated, service_role;

create or replace function public.trash_list()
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
    union all select 'service', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.services t
    union all select 'profile', t.id, t.email, t.rola::text, '', t.deleted_at, t.deleted_by from public.profiles t where t.rola in ('admin', 'stolarz') and (not t.is_superuser or public.is_superuser())
  ) r
  left join public.profiles p on p.id = r.deleted_by
  where r.deleted_at is not null
  order by r.deleted_at desc, r.name;
end;
$$;

create or replace function public.trash_restore_row(p_table text, p_id uuid, p_done jsonb)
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
          when 'services' then 'usługa'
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
      when 'services' then 'service'
    end,
    'id', p_id,
    'name', v_name));
end;
$$;

create or replace function public.trash_restore(p_kind text, p_id uuid)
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
    when 'service' then 'services'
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

create or replace function public.trash_purge(p_kind text, p_id uuid, p_with_dependencies boolean default false)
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
    when 'service' then 'services'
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
