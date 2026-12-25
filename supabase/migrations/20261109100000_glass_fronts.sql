alter table public.front_finishes drop constraint front_finishes_unit_check;
alter table public.front_finishes add constraint front_finishes_unit_check check (unit in ('m2', 'szt', 'glass'));

insert into public.front_finishes (name, price, unit, vat_rate)
select 'Witryna — szkło', 215, 'glass', coalesce((select vat_plates from public.furniture_settings limit 1), 23)
where not exists (select 1 from public.front_finishes where lower(name) = lower('Witryna — szkło'));

update public.front_finishes set is_active = false where name = 'Witryna — dopłata';
