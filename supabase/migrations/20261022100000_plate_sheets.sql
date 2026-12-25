alter table public.plate_categories
  add column sheet_length_mm integer not null default 2800 check (sheet_length_mm between 100 and 6000),
  add column sheet_width_mm integer not null default 2070 check (sheet_width_mm between 100 and 6000);

-- Migrated sheet prices need more than two decimals to keep every price per m² exact.
alter table public.plate_categories alter column price type numeric(14, 6);
alter table public.plate_prices alter column price type numeric(14, 6);

update public.plate_categories set price = price * sheet_length_mm * sheet_width_mm / 1e6;
update public.plate_prices p set price = p.price * c.sheet_length_mm * c.sheet_width_mm / 1e6
from public.plate_categories c where c.id = p.item_id;

comment on column public.plate_categories.price is 'Initial net price per sheet only; the price on a date comes from public.plate_prices.';
comment on column public.plate_prices.price is 'Net price per sheet.';

create function public.plate_m2_price_on(p_item uuid, p_date date)
returns numeric
language sql
stable
set search_path = ''
as $$
  select public.plate_prices_on(c.id, p_date) / (c.sheet_length_mm * c.sheet_width_mm / 1e6)
  from public.plate_categories c where c.id = p_item;
$$;

revoke all on function public.plate_m2_price_on(uuid, date) from public, anon;
grant execute on function public.plate_m2_price_on(uuid, date) to authenticated, service_role;

grant update (sheet_length_mm, sheet_width_mm) on public.plate_categories to authenticated;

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
          union
          select qa.accessory_id from public.quote_custom_cabinets qc
          join public.quote_custom_accessories qa on qa.custom_id = qc.id where qc.quote_id = p_id
          union
          select da.accessory_id from public.quote_custom_cabinets qc
          join public.quote_custom_drawers qd on qd.custom_id = qc.id
          join public.drawer_accessories da on da.drawer_id = qd.drawer_id where qc.quote_id = p_id
        ) a
      ), '{}'::jsonb),
      'plate', case when q.plate_category_id is null then null else public.plate_m2_price_on(q.plate_category_id, q.price_date) end,
      'worktop', case when q.worktop_category_id is null then null else public.worktop_prices_on(q.worktop_category_id, q.price_date) end,
      'plates', coalesce((
        select jsonb_object_agg(p.plate_category_id, public.plate_m2_price_on(p.plate_category_id, q.price_date))
        from (
          select distinct qp.plate_category_id from public.quote_custom_cabinets qc
          join public.quote_custom_panels qp on qp.custom_id = qc.id where qc.quote_id = p_id
        ) p
      ), '{}'::jsonb)
    )
  where q.id = p_id;
end;
$$;
