alter table public.furniture_settings
  add column packing_minutes numeric(5,2) not null default 5 check (packing_minutes between 0.1 and 120);

alter table public.production_stages drop constraint production_stages_stage_check;
alter table public.production_stages
  add constraint production_stages_stage_check check (stage in ('cutting', 'drilling', 'banding', 'lacquer', 'assembly', 'packing'));

insert into public.production_stages (quote_id, stage, kind, total, done, planned_start, planned_end, promised_start, promised_end, actual_end)
select a.quote_id, 'packing', 'workshop', a.total, case when q.status = 'produced' then a.total else 0 end,
  a.planned_end, a.planned_end, a.promised_end, a.promised_end, case when q.status = 'produced' then a.actual_end end
from public.production_stages a
join public.quotes q on q.id = a.quote_id
where a.stage = 'assembly'
on conflict (quote_id, stage) do nothing;

create or replace function public.mark_produced_if_done(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.quotes set status = 'produced', produced_at = now()
  where id = p_id and status = 'in_production'
    and exists (select 1 from public.production_stages s where s.quote_id = p_id and s.stage = 'packing' and s.done = s.total)
    and not exists (select 1 from public.production_stages s where s.quote_id = p_id and s.kind = 'external' and s.returned_at is null);
  return found;
end;
$$;

revoke all on function public.mark_produced_if_done(uuid) from public, anon, authenticated;

create or replace function public.finish_production(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.lock_production(p_id, true);
  if not public.mark_produced_if_done(p_id) then
    raise exception 'packing or an external stage is not finished' using errcode = '23514';
  end if;
end;
$$;

revoke all on function public.finish_production(uuid) from public, anon;
grant execute on function public.finish_production(uuid) to authenticated, service_role;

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

  if jsonb_typeof(p_stages) is distinct from 'array' or jsonb_array_length(p_stages) not in (5, 6)
    or exists (select 1 from jsonb_array_elements(p_stages) as e(value) where jsonb_typeof(e.value) <> 'object') then
    raise exception 'stages must be a list of five or six' using errcode = '23514';
  end if;

  select array_agg(e.value->>'stage' order by e.ord) into v_keys
  from jsonb_array_elements(p_stages) with ordinality as e(value, ord);
  if not coalesce(v_keys in (array['cutting', 'banding', 'drilling', 'assembly', 'packing'], array['cutting', 'banding', 'drilling', 'lacquer', 'assembly', 'packing']), false) then
    raise exception 'stages must be cutting, banding, drilling, optional lacquer, assembly and packing, in this order' using errcode = '23514';
  end if;

  if exists (
    select 1 from (
      select s.*, lag(s.planned_start) over w as prev_start, lag(s.planned_end) over w as prev_end
      from jsonb_array_elements(p_stages) with ordinality as e(value, ord)
      cross join lateral jsonb_to_record(e.value) as s(stage text, kind text, total integer, total_minutes integer, planned_start date, planned_end date)
      window w as (order by e.ord)
    ) x
    where x.kind is distinct from case
        when x.stage = 'lacquer' or (x.stage in ('cutting', 'banding') and v_external) then 'external'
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
    or (select (e.value->>'total')::integer from jsonb_array_elements(p_stages) as e(value) where e.value->>'stage' = 'assembly') = 0
    or (select (e.value->>'total')::integer from jsonb_array_elements(p_stages) as e(value) where e.value->>'stage' = 'packing')
      is distinct from (select (e.value->>'total')::integer from jsonb_array_elements(p_stages) as e(value) where e.value->>'stage' = 'assembly') then
    raise exception 'a production needs cabinets and panels' using errcode = '23514';
  end if;

  select (e.value->>'planned_end')::date into v_end
  from jsonb_array_elements(p_stages) as e(value) where e.value->>'stage' = 'packing';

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

revoke all on function public.start_production(uuid, boolean, jsonb) from public, anon;
grant execute on function public.start_production(uuid, boolean, jsonb) to authenticated, service_role;

create or replace function public.set_stage_dates(p_id uuid, p_stages jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order constant text[] := array['cutting', 'banding', 'drilling', 'lacquer', 'assembly', 'packing'];
begin
  perform public.lock_production(p_id, false);

  if jsonb_typeof(p_stages) is distinct from 'array'
    or exists (select 1 from jsonb_array_elements(p_stages) as e(value) where jsonb_typeof(e.value) <> 'object') then
    raise exception 'stages must be a list' using errcode = '23514';
  end if;

  if (select array_agg(e.value->>'stage' order by e.ord) from jsonb_array_elements(p_stages) with ordinality as e(value, ord))
    is distinct from (select array_agg(s.stage order by array_position(v_order, s.stage)) from public.production_stages s where s.quote_id = p_id) then
    raise exception 'dates must cover exactly the production stages, in order' using errcode = '23514';
  end if;

  if exists (
    select 1 from (
      select x.*, lag(x.planned_start) over w as prev_start, lag(x.planned_end) over w as prev_end
      from jsonb_array_elements(p_stages) with ordinality as e(value, ord)
      cross join lateral jsonb_to_record(e.value) as x(stage text, planned_start date, planned_end date)
      window w as (order by e.ord)
    ) d
    where d.planned_start is null or d.planned_end is null or d.planned_end < d.planned_start
      or d.planned_start < d.prev_start or d.planned_end < d.prev_end
  ) then
    raise exception 'stage dates are invalid' using errcode = '23514';
  end if;

  update public.production_stages s set planned_start = x.planned_start, planned_end = x.planned_end
  from jsonb_to_recordset(p_stages) as x(stage text, planned_start date, planned_end date)
  where s.quote_id = p_id and s.stage = x.stage;

  update public.productions set planned_end = (
    select planned_end from public.production_stages where quote_id = p_id and stage = 'packing'
  )
  where quote_id = p_id;
end;
$$;

revoke all on function public.set_stage_dates(uuid, jsonb) from public, anon;
grant execute on function public.set_stage_dates(uuid, jsonb) to authenticated, service_role;
