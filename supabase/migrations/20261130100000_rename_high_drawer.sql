update public.drawers
set name = 'Szuflada wysoka Blum'
where name = 'Szuflada wysoka Blum 2'
  and not exists (select 1 from public.drawers d where lower(d.name) = lower('Szuflada wysoka Blum'));
