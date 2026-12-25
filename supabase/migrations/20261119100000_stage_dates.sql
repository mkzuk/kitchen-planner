create function public.set_stage_dates(p_id uuid, p_stages jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order constant text[] := array['cutting', 'drilling', 'banding', 'lacquer', 'assembly'];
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
    select planned_end from public.production_stages where quote_id = p_id and stage = 'assembly'
  )
  where quote_id = p_id;
end;
$$;

revoke all on function public.set_stage_dates(uuid, jsonb) from public, anon;
grant execute on function public.set_stage_dates(uuid, jsonb) to authenticated, service_role;

create function public.stage_offset_days()
returns integer
language sql
security definer
set search_path = ''
stable
as $$
  select stage_offset_days from public.furniture_settings limit 1
$$;

revoke all on function public.stage_offset_days() from public, anon;
grant execute on function public.stage_offset_days() to authenticated, service_role;
