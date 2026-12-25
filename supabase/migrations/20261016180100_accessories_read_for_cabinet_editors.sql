drop policy "accessories: read" on public.accessories;

create policy "accessories: read" on public.accessories for select
  to authenticated using (
    (select public.has_permission('accessories.edit'))
    or (select public.has_permission('settings.view'))
    or (select public.has_permission('cabinets.edit'))
  );
