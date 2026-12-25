create function pg_temp.swap_accessory(p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_old uuid := (select id from public.accessories where name = p_old);
  v_new uuid := (select id from public.accessories where name = p_new);
begin
  if v_old is null or v_new is null then
    return;
  end if;
  delete from public.cabinet_accessories c where c.accessory_id = v_old
    and exists (select 1 from public.cabinet_accessories x where x.cabinet_id = c.cabinet_id and x.accessory_id = v_new);
  update public.cabinet_accessories set accessory_id = v_new where accessory_id = v_old;
  delete from public.drawer_accessories d where d.accessory_id = v_old
    and exists (select 1 from public.drawer_accessories x where x.drawer_id = d.drawer_id and x.accessory_id = v_new);
  update public.drawer_accessories set accessory_id = v_new where accessory_id = v_old;
  delete from public.quote_custom_accessories c where c.accessory_id = v_old
    and exists (select 1 from public.quote_custom_accessories x where x.custom_id = c.custom_id and x.accessory_id = v_new);
  update public.quote_custom_accessories set accessory_id = v_new where accessory_id = v_old;
  update public.quotes set frozen_prices = replace(frozen_prices::text, v_old::text, v_new::text)::jsonb
  where frozen_prices::text like '%' || v_old::text || '%';
  delete from public.accessories where id = v_old;
end;
$$;

-- Plate ids also live inside the materials JSON and the frozen prices.
create function pg_temp.swap_plate(p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_old uuid := (select id from public.plate_categories where name = p_old);
  v_new uuid := (select id from public.plate_categories where name = p_new);
begin
  if v_old is null or v_new is null then
    return;
  end if;
  update public.quotes set plate_category_id = v_new where plate_category_id = v_old;
  update public.quotes set back_plate_id = v_new where back_plate_id = v_old;
  update public.quotes set front_plate_id = v_new where front_plate_id = v_old;
  update public.quotes set group_materials = replace(group_materials::text, v_old::text, v_new::text)::jsonb
  where group_materials::text like '%' || v_old::text || '%';
  update public.quotes set frozen_prices = replace(frozen_prices::text, v_old::text, v_new::text)::jsonb
  where frozen_prices::text like '%' || v_old::text || '%';
  update public.quote_items set materials = replace(materials::text, v_old::text, v_new::text)::jsonb
  where materials::text like '%' || v_old::text || '%';
  update public.quote_custom_panels set plate_category_id = v_new where plate_category_id = v_old;
  delete from public.plate_categories where id = v_old;
end;
$$;

select pg_temp.swap_accessory('Zawias Blum 1', 'Zawias CLIP TOP standard');
select pg_temp.swap_accessory('Zawias Blum 2', 'Zawias CLIP TOP Blumotion');
select pg_temp.swap_accessory('Uchwyt', 'Uchwyt wiercony');
select pg_temp.swap_plate('Płyta laminowana 18 mm biała', 'Płyta 18 mm (45 zł/m²)');
select pg_temp.swap_plate('Płyta laminowana 18 mm dąb', 'Płyta 18 mm droższa (90 zł/m²)');

update public.quotes set worktop_category_id = (select id from public.worktop_categories where name = 'Blat 600 × 38 mm')
where worktop_category_id = (select id from public.worktop_categories where name = 'Blat laminowany 38 mm')
  and exists (select 1 from public.worktop_categories where name = 'Blat 600 × 38 mm');
delete from public.worktop_categories w
where w.name in ('Blat laminowany 38 mm', 'Blat kompaktowy 12 mm')
  and not exists (select 1 from public.quotes q where q.worktop_category_id = w.id);

update public.cabinets c set is_active = false
where c.name in ('D60 – drzwi', 'D60 – 3 szuflady', 'D80 – szuflada + drzwi', 'G60 – 2 półki', 'S60 – słupek z szufladami')
  and exists (select 1 from public.quote_items qi where qi.cabinet_id = c.id);
delete from public.cabinets c
where c.name in ('D60 – drzwi', 'D60 – 3 szuflady', 'D80 – szuflada + drzwi', 'G60 – 2 półki', 'S60 – słupek z szufladami')
  and not exists (select 1 from public.quote_items qi where qi.cabinet_id = c.id);
