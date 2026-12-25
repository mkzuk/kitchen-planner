-- create_cabinet accepts the service role; migrations have no signed-in user.
select set_config('request.jwt.claims', '{"role": "service_role"}', true);

do $$
declare
  v_hinge uuid := (select id from public.accessories where name = 'Zawias CLIP TOP Blumotion' and is_active);
  v_legs uuid := (select id from public.accessories where name = 'Nóżki AXILO (60–200 mm)' and is_active);
  v_cabinets jsonb := jsonb_build_array(
    jsonb_build_object('name', 'D110 – narożna, 2 fronty, 1 półka', 'type', 'lower', 'width', 1100, 'depth', 510, 'hinges', 4,
      'sections', '[{"kind": "door", "leaf_count": 2, "items": [{"kind": "shelf", "shelf_count": 1}]}]'::jsonb),
    jsonb_build_object('name', 'S45 – słupek na kominie, 6 półek', 'type', 'tall', 'width', 450, 'depth', 350, 'hinges', 6,
      'sections', '[{"kind": "door", "leaf_count": 1, "items": [{"kind": "shelf", "shelf_count": 3}]}, {"kind": "door", "leaf_count": 1, "items": [{"kind": "shelf", "shelf_count": 3}]}]'::jsonb),
    jsonb_build_object('name', 'S60 – lodówkowy, 2 półki', 'type', 'tall', 'width', 600, 'depth', 510, 'hinges', 6,
      'sections', '[{"kind": "door", "leaf_count": 1, "items": [{"kind": "shelf", "shelf_count": 2}]}, {"kind": "door", "leaf_count": 1, "items": []}]'::jsonb)
  );
  v_c jsonb;
begin
  if v_hinge is null or v_legs is null then
    raise notice 'special cabinets skipped: the price list accessories are missing';
    return;
  end if;
  for v_c in select * from jsonb_array_elements(v_cabinets) loop
    if not exists (select 1 from public.cabinets where lower(name) = lower(v_c->>'name')) then
      perform public.create_cabinet(
        v_c->>'name', v_c->>'type', (v_c->>'width')::integer, (v_c->>'depth')::integer, v_c->'sections',
        jsonb_build_array(jsonb_build_object('accessory_id', v_hinge, 'quantity', (v_c->>'hinges')::integer), jsonb_build_object('accessory_id', v_legs, 'quantity', 4))
      );
    end if;
  end loop;
end;
$$;

select set_config('request.jwt.claims', '', true);
