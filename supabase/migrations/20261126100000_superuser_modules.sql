alter table public.profiles
  add column is_superuser boolean not null default false,
  add constraint profiles_superuser_is_admin check (not is_superuser or rola = 'admin');

create function public.is_superuser()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and rola = 'admin' and is_active and deleted_at is null and is_superuser
  );
$$;

revoke all on function public.is_superuser() from public, anon;
grant execute on function public.is_superuser() to authenticated, service_role;

create table public.app_modules (
  module text primary key check (module in ('production')),
  enabled boolean not null default true
);

insert into public.app_modules values ('production', true);

alter table public.app_modules enable row level security;

create policy "app_modules: read" on public.app_modules for select
  to authenticated using (true);
create policy "app_modules: superuser updates" on public.app_modules for update
  to authenticated using (public.is_superuser()) with check (public.is_superuser());

revoke all on public.app_modules from anon, authenticated;
grant select, update (enabled) on public.app_modules to authenticated;
grant select, insert, update, delete on public.app_modules to service_role;

create function public.module_enabled(p text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_superuser() or coalesce((select enabled from public.app_modules where module = p), true);
$$;

revoke all on function public.module_enabled(text) from public, anon;
grant execute on function public.module_enabled(text) to authenticated, service_role;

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
      and public.module_enabled('production')
  );
$$;

create or replace function public.start_production(p_id uuid, p_banding_external boolean, p_stages jsonb)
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
  if not (public.can_manage_production(p_id) and public.module_enabled('production')) then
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
    union all select 'profile', t.id, t.email, t.rola::text, '', t.deleted_at, t.deleted_by from public.profiles t where t.rola in ('admin', 'stolarz') and (not t.is_superuser or public.is_superuser())
  ) r
  left join public.profiles p on p.id = r.deleted_by
  where r.deleted_at is not null
  order by r.deleted_at desc, r.name;
end;
$$;

drop policy "productions: read" on public.productions;
drop policy "production_stages: read" on public.production_stages;
drop policy "production_progress: read" on public.production_progress;
create policy "productions: read" on public.productions for select
  to authenticated using (public.module_enabled('production') and exists (select 1 from public.quotes q where q.id = quote_id));
create policy "production_stages: read" on public.production_stages for select
  to authenticated using (public.module_enabled('production') and exists (select 1 from public.quotes q where q.id = quote_id));
create policy "production_progress: read" on public.production_progress for select
  to authenticated using (public.module_enabled('production') and exists (select 1 from public.quotes q where q.id = quote_id));

create or replace function public.lock_production(p_id uuid, p_manage boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quote public.quotes;
begin
  if not public.module_enabled('production') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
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

create or replace function public.revert_production(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (public.is_admin() and public.module_enabled('production')) then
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
