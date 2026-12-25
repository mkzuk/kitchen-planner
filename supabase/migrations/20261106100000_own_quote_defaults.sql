create table public.user_quote_defaults (
  user_id uuid primary key references auth.users (id) on delete cascade,
  quote_coefficient numeric(6,2) check (quote_coefficient > 0),
  lower_height_mm integer check (lower_height_mm between 300 and 1200),
  upper_height_mm integer check (upper_height_mm between 200 and 1200),
  edge_banding_price numeric(10,2) check (edge_banding_price >= 0),
  pvc_edge_price numeric(10,2) check (pvc_edge_price >= 0),
  panel_cutting_price numeric(10,2) check (panel_cutting_price >= 0),
  thick_banding_price numeric(10,2) check (thick_banding_price >= 0),
  panel_gluing_price numeric(10,2) check (panel_gluing_price >= 0),
  vat_services numeric(5,2) check (vat_services between 0 and 100),
  architect_commission_pct numeric(5,2) check (architect_commission_pct between 0 and 100),
  factory_discount_pct numeric(5,2) check (factory_discount_pct between 0 and 100),
  installation_pct numeric(5,2) check (installation_pct between 0 and 100),
  customer_service_pct numeric(5,2) check (customer_service_pct between 0 and 100)
);

alter table public.user_quote_defaults enable row level security;

create policy "user_quote_defaults: own" on public.user_quote_defaults for all
  to authenticated
  using (user_id = (select auth.uid()) and (select public.has_permission('settings.own')))
  with check (user_id = (select auth.uid()) and (select public.has_permission('settings.own')));

revoke all on public.user_quote_defaults from anon, authenticated;
grant select, insert, update, delete on public.user_quote_defaults to authenticated, service_role;

drop policy "furniture_settings: read" on public.furniture_settings;
create policy "furniture_settings: read" on public.furniture_settings for select
  to authenticated using ((select public.has_permission('settings.view')) or (select public.has_permission('settings.own')));

create or replace function public.create_quote(p_name text)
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
  insert into public.quotes (
    name, created_by, coefficient, lower_height_mm, upper_height_mm, edge_banding_price, pvc_edge_price, panel_cutting_price, services_vat_rate,
    thick_banding_price, panel_gluing_price, architect_commission_pct, factory_discount_pct, installation_pct, customer_service_pct
  )
  select btrim(p_name), auth.uid(), coalesce(u.quote_coefficient, s.quote_coefficient), coalesce(u.lower_height_mm, s.lower_height_mm), coalesce(u.upper_height_mm, s.upper_height_mm),
    coalesce(u.edge_banding_price, s.edge_banding_price), coalesce(u.pvc_edge_price, s.pvc_edge_price), coalesce(u.panel_cutting_price, s.panel_cutting_price),
    coalesce(u.vat_services, s.vat_services), coalesce(u.thick_banding_price, s.thick_banding_price), coalesce(u.panel_gluing_price, s.panel_gluing_price),
    coalesce(u.architect_commission_pct, s.architect_commission_pct), coalesce(u.factory_discount_pct, s.factory_discount_pct),
    coalesce(u.installation_pct, s.installation_pct), coalesce(u.customer_service_pct, s.customer_service_pct)
  from public.furniture_settings s
  left join public.user_quote_defaults u on u.user_id = auth.uid() and public.has_permission('settings.own')
  returning id into v_id;
  if v_id is null then
    raise exception 'furniture settings missing' using errcode = '23514';
  end if;
  return v_id;
end;
$$;
