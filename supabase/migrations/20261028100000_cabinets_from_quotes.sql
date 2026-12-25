-- create_cabinet accepts the service role; migrations have no signed-in user.
select set_config('request.jwt.claims', '{"role": "service_role"}', true);

create function pg_temp.accessory(p_name text)
returns uuid
language sql
as $$ select id from public.accessories where name = p_name and is_active $$;

create function pg_temp.add_cabinet(p_name text, p_type text, p_width integer, p_depth integer, p_sections jsonb, p_accessories jsonb)
returns void
language plpgsql
as $$
begin
  if exists (select 1 from public.cabinets where lower(name) = lower(p_name)) then
    return;
  end if;
  perform public.create_cabinet(p_name, p_type, p_width, p_depth, p_sections, p_accessories);
end;
$$;

do $$
declare
  v_hinge uuid := pg_temp.accessory('Zawias CLIP TOP Blumotion');
  v_legs uuid := pg_temp.accessory('Nóżki AXILO (60–200 mm)');
  v_hanger uuid := pg_temp.accessory('Zawieszki Camar 806 (2 szt. + zaślepki)');
  v_lift uuid := pg_temp.accessory('Blum Aventos HK top');
  v_drawer uuid := (select id from public.drawers where name = 'Szuflada wysoka Blum 2' and is_active);
  v_width integer;
  door1 jsonb := '{"kind": "door", "leaf_count": 1, "items": [{"kind": "shelf", "shelf_count": 1}]}';
  door2 jsonb := '{"kind": "door", "leaf_count": 2, "items": [{"kind": "shelf", "shelf_count": 1}]}';
begin
  if v_hinge is null or v_legs is null or v_hanger is null or v_lift is null then
    raise notice 'starter cabinets skipped: the price list accessories are missing';
    return;
  end if;
  perform pg_temp.add_cabinet('D60 – 1 front, 1 półka', 'lower', 600, 510, jsonb_build_array(door1),
    jsonb_build_array(jsonb_build_object('accessory_id', v_hinge, 'quantity', 2), jsonb_build_object('accessory_id', v_legs, 'quantity', 4)));
  perform pg_temp.add_cabinet('D60 – 2 fronty, 1 półka', 'lower', 600, 510, jsonb_build_array(door2),
    jsonb_build_array(jsonb_build_object('accessory_id', v_hinge, 'quantity', 4), jsonb_build_object('accessory_id', v_legs, 'quantity', 4)));
  perform pg_temp.add_cabinet('D60 – zlewowa', 'lower', 600, 510, '[{"kind": "door", "leaf_count": 2, "items": []}]',
    jsonb_build_array(jsonb_build_object('accessory_id', v_hinge, 'quantity', 4), jsonb_build_object('accessory_id', v_legs, 'quantity', 4)));
  if v_drawer is not null then
    perform pg_temp.add_cabinet('D60 – 2 szuflady wysokie', 'lower', 600, 510,
      jsonb_build_array(jsonb_build_object('kind', 'drawer', 'drawer_id', v_drawer), jsonb_build_object('kind', 'drawer', 'drawer_id', v_drawer)),
      jsonb_build_array(jsonb_build_object('accessory_id', v_legs, 'quantity', 4)));
    perform pg_temp.add_cabinet('D60 – 3 szuflady wysokie', 'lower', 600, 510,
      jsonb_build_array(jsonb_build_object('kind', 'drawer', 'drawer_id', v_drawer), jsonb_build_object('kind', 'drawer', 'drawer_id', v_drawer), jsonb_build_object('kind', 'drawer', 'drawer_id', v_drawer)),
      jsonb_build_array(jsonb_build_object('accessory_id', v_legs, 'quantity', 4)));
  end if;

  foreach v_width in array array[200, 250, 500, 650, 700, 750] loop
    perform pg_temp.add_cabinet(
      format('G%s – %s, 2 półki', v_width / 10, case when v_width <= 500 then '1 front' else '2 fronty' end), 'upper', v_width, 350,
      jsonb_build_array(jsonb_build_object('kind', 'door', 'leaf_count', case when v_width <= 500 then 1 else 2 end, 'items', '[{"kind": "shelf", "shelf_count": 2}]'::jsonb)),
      jsonb_build_array(jsonb_build_object('accessory_id', v_hinge, 'quantity', case when v_width <= 500 then 2 else 4 end), jsonb_build_object('accessory_id', v_hanger, 'quantity', 2)));
  end loop;
  foreach v_width in array array[500, 650, 700, 750] loop
    perform pg_temp.add_cabinet(format('G%s – front podnoszony, 1 półka', v_width / 10), 'upper', v_width, 350, jsonb_build_array(door1),
      jsonb_build_array(jsonb_build_object('accessory_id', v_lift, 'quantity', 1), jsonb_build_object('accessory_id', v_hanger, 'quantity', 2)));
  end loop;

  perform pg_temp.add_cabinet('N60 – 1 front', 'topper', 600, 400, '[{"kind": "door", "leaf_count": 1, "items": []}]',
    jsonb_build_array(jsonb_build_object('accessory_id', v_hinge, 'quantity', 2)));
  perform pg_temp.add_cabinet('N60 – front podnoszony', 'topper', 600, 400, '[{"kind": "door", "leaf_count": 1, "items": []}]',
    jsonb_build_array(jsonb_build_object('accessory_id', v_lift, 'quantity', 1)));

  foreach v_width in array array[450, 600, 800] loop
    perform pg_temp.add_cabinet(format('S%s – %s, półki', v_width / 10, case when v_width < 800 then '2 fronty' else '4 fronty' end), 'tall', v_width, 560,
      jsonb_build_array(
        jsonb_build_object('kind', 'door', 'leaf_count', case when v_width < 800 then 1 else 2 end, 'items', '[{"kind": "shelf", "shelf_count": 3}]'::jsonb),
        jsonb_build_object('kind', 'door', 'leaf_count', case when v_width < 800 then 1 else 2 end, 'items', '[{"kind": "shelf", "shelf_count": 2}]'::jsonb)),
      jsonb_build_array(jsonb_build_object('accessory_id', v_hinge, 'quantity', case when v_width < 800 then 6 else 12 end), jsonb_build_object('accessory_id', v_legs, 'quantity', 4)));
  end loop;
  perform pg_temp.add_cabinet('S60 – lodówkowy', 'tall', 600, 560,
    '[{"kind": "door", "leaf_count": 1, "items": []}, {"kind": "door", "leaf_count": 1, "items": []}]',
    jsonb_build_array(jsonb_build_object('accessory_id', v_hinge, 'quantity', 6), jsonb_build_object('accessory_id', v_legs, 'quantity', 4)));
end;
$$;

select set_config('request.jwt.claims', '', true);
