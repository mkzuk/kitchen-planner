create temp table del_acc on commit drop as select id from public.accessories where name in ('Prowadnica Blum 1', 'Zawieszka');
create temp table del_drw on commit drop as select distinct drawer_id as id from public.drawer_accessories where accessory_id in (select id from del_acc);
create temp table del_cab on commit drop as
  select cabinet_id as id from public.cabinet_accessories where accessory_id in (select id from del_acc)
  union select cabinet_id from public.cabinet_sections where drawer_id in (select id from del_drw)
  union select cabinet_id from public.cabinet_door_items where drawer_id in (select id from del_drw);
create temp table del_quo on commit drop as
  select quote_id as id from public.quote_items where cabinet_id in (select id from del_cab)
  union select qc.quote_id from public.quote_custom_cabinets qc join public.quote_custom_accessories qa on qa.custom_id = qc.id where qa.accessory_id in (select id from del_acc)
  union select qc.quote_id from public.quote_custom_cabinets qc join public.quote_custom_drawers qd on qd.custom_id = qc.id where qd.drawer_id in (select id from del_drw);

delete from public.quotes where id in (select id from del_quo);
delete from public.cabinets where id in (select id from del_cab);
delete from public.drawers where id in (select id from del_drw);
delete from public.accessories where id in (select id from del_acc);
