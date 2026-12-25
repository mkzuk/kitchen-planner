do $$
declare
  v_old uuid := (select id from public.accessories where name = 'Prowadnica Blum 2');
  v_new uuid := (select id from public.accessories where name = 'Blum Tandem 250–600 Blumotion');
begin
  if v_old is null or v_new is null then
    return;
  end if;
  delete from public.drawer_accessories d where d.accessory_id = v_old
    and exists (select 1 from public.drawer_accessories x where x.drawer_id = d.drawer_id and x.accessory_id = v_new);
  update public.drawer_accessories set accessory_id = v_new where accessory_id = v_old;
  delete from public.cabinet_accessories c where c.accessory_id = v_old
    and exists (select 1 from public.cabinet_accessories x where x.cabinet_id = c.cabinet_id and x.accessory_id = v_new);
  update public.cabinet_accessories set accessory_id = v_new where accessory_id = v_old;
  delete from public.quote_custom_accessories c where c.accessory_id = v_old
    and exists (select 1 from public.quote_custom_accessories x where x.custom_id = c.custom_id and x.accessory_id = v_new);
  update public.quote_custom_accessories set accessory_id = v_new where accessory_id = v_old;
  delete from public.accessories where id = v_old;
end;
$$;
