create function public.reopen_production(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quote public.quotes;
begin
  if not (public.is_admin() and public.module_enabled('production')) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  select * into v_quote from public.quotes where id = p_id for update;
  if not found or v_quote.deleted_at is not null or v_quote.status <> 'produced' then
    raise exception 'only a produced project can be reopened' using errcode = '23514';
  end if;
  update public.quotes set status = 'in_production', produced_at = null where id = p_id;
end;
$$;

revoke all on function public.reopen_production(uuid) from public, anon;
grant execute on function public.reopen_production(uuid) to authenticated, service_role;

create or replace function public.set_stage_progress(p_id uuid, p_stage text, p_done integer)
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
  if p_done > v_stage.done and p_done = v_stage.total then
    perform public.mark_produced_if_done(p_id);
  end if;
end;
$$;

create or replace function public.set_external_dates(p_id uuid, p_stage text, p_promised_date date, p_handed_over_at date, p_returned_at date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stage public.production_stages;
begin
  perform public.lock_production(p_id, false);
  select * into v_stage from public.production_stages where quote_id = p_id and stage = p_stage and kind = 'external' for update;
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
  if v_stage.returned_at is null and p_returned_at is not null then
    perform public.mark_produced_if_done(p_id);
  end if;
end;
$$;
