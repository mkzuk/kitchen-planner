insert into public.accessory_types (name)
select v.name from (values ('Podnośnik'), ('System szuflad'), ('Oświetlenie'), ('Inne')) as v(name)
on conflict do nothing;

insert into public.accessories (type_id, name, price, vat_rate)
select t.id, v.name, v.price, coalesce((select vat_accessories from public.furniture_settings limit 1), 23)
from (values
  ('handle', 'Uchwyt wiercony', 14),
  ('handle', 'Uchwyt krawędziowy przykręcany', 14),
  ('handle', 'TIP-ON', 30),
  ('handle', 'Uchwyt listwowy PEKA (listwa Schüco)', 55),
  ('handle', 'Uchwyt frezowany w MDF mat', 20),
  ('handle', 'Uchwyt frezowany w MDF połysk', 25),
  ('Inne', 'Wiercenie pod uchwyty (1–2 otwory)', 7),
  ('hinge', 'Zawias CLIP TOP Blumotion', 20),
  ('hinge', 'Zawias CLIP TOP standard', 6),
  ('hinge', 'Zawias CLIP TOP równoległy Blumotion', 30),
  ('hinge', 'Zawias CLIP TOP równoległy standard', 20),
  ('hinge', 'Zawias do ramek alu', 20),
  ('hinge', 'Zawias CLIP TOP 155° Blumotion', 35),
  ('hinge', 'Zawias CLIP TOP 155° standard', 25),
  ('hinge', 'Zawias GTV ze spowalniaczem', 6),
  ('hinge', 'Zawias KIMANA', 40),
  ('Podnośnik', 'Blum Aventos HK-XS', 30),
  ('Podnośnik', 'Blum Aventos HK-S', 85),
  ('Podnośnik', 'Blum Aventos HK top', 345),
  ('Podnośnik', 'Blum Aventos HF top', 495),
  ('Podnośnik', 'Blum Aventos HL top', 415),
  ('System szuflad', 'Blum Tandembox piekarnikowy', 170),
  ('System szuflad', 'Blum Tandembox niski', 165),
  ('System szuflad', 'Blum Tandembox wysoki', 160),
  ('System szuflad', 'Tandembox — dopłata do szuflady wewnętrznej', 90),
  ('System szuflad', 'Tandembox — dopłata do TIP-ON Blumotion', 60),
  ('System szuflad', 'Blum Merivobox niski', 120),
  ('System szuflad', 'Blum Merivobox średni K', 265),
  ('System szuflad', 'Blum Merivobox wysoki z relingiem', 255),
  ('System szuflad', 'Blum Merivobox wysoki z BoxCap', 135),
  ('System szuflad', 'Blum Merivobox wysoki ze szkłem', 310),
  ('System szuflad', 'Merivobox — dopłata do szuflady wewnętrznej', 190),
  ('System szuflad', 'Merivobox — dopłata do TIP-ON', 60),
  ('System szuflad', 'Blum Legrabox piekarnikowy N', 280),
  ('System szuflad', 'Blum Legrabox M', 160),
  ('System szuflad', 'Blum Legrabox K (bok 128 mm)', 260),
  ('System szuflad', 'Blum Legrabox C (bok 177 mm)', 345),
  ('System szuflad', 'Blum Legrabox F', 465),
  ('System szuflad', 'Blum Legrabox C Free (bok szklany)', 285),
  ('System szuflad', 'Legrabox — dopłata do szuflady wewnętrznej', 185),
  ('System szuflad', 'Legrabox — dopłata do TIP-ON', 60),
  ('System szuflad', 'Hafele Matrix 64', 95),
  ('System szuflad', 'Hafele Matrix 84', 105),
  ('System szuflad', 'Hafele Matrix 135', 105),
  ('System szuflad', 'Hafele Matrix 167', 95),
  ('System szuflad', 'Hafele Matrix 199', 150),
  ('System szuflad', 'Matrix — dopłata do szuflady wewnętrznej', 55),
  ('runner', 'Blum Tandem 250–600 Blumotion', 80),
  ('runner', 'Blum Tandem 250–600 TIP-ON', 130),
  ('runner', 'Blum Movento 270–600 Blumotion', 135),
  ('runner', 'Blum Movento 650–750 Blumotion', 210),
  ('runner', 'Movento — dopłata do TIP-ON', 85),
  ('runner', 'Prowadnica kulkowa FGV', 8),
  ('runner', 'GTV Modern Slide 3D', 35),
  ('hanger', 'Zawieszki Camar 806 (2 szt. + zaślepki)', 9),
  ('hanger', 'Zawieszki Camar 807 (2 szt. + zaślepki)', 25),
  ('Oświetlenie', 'Zasilacz LED 16 W', 20),
  ('Oświetlenie', 'Zasilacz LED 33 W', 40),
  ('Oświetlenie', 'Zasilacz LED 54 W', 75),
  ('Oświetlenie', 'Wyłącznik indukcyjny DL z zasilaczem', 45),
  ('Oświetlenie', 'Wyłącznik palcowy Hafele', 80),
  ('Oświetlenie', 'Włącznik w listwie LED', 45),
  ('Oświetlenie', 'Taśma LED z profilem — typ 1 (mb)', 35),
  ('Oświetlenie', 'Taśma LED z profilem — typ 2 (mb)', 40),
  ('Oświetlenie', 'Taśma LED z profilem — typ 3 (mb)', 60),
  ('Oświetlenie', 'Taśma LED z profilem — typ 4 (mb)', 35),
  ('Oświetlenie', 'Taśma LED z profilem — typ 5 (mb)', 25),
  ('Oświetlenie', 'Taśma LED z profilem — typ 6 (mb)', 35),
  ('Inne', 'Drążek czarny Italy (mb)', 75),
  ('Inne', 'Rozeta czarna Italy', 30),
  ('Inne', 'Drążek chromowany (mb)', 7),
  ('Inne', 'Rozeta chromowana', 18),
  ('Inne', 'Wkład na sztućce', 105),
  ('legs', 'Nóżki AXILO (60–200 mm)', 6),
  ('legs', 'Nóżki Würth', 1)
) as v(type_key, name, price)
join public.accessory_types t on t.code = v.type_key or (t.code is null and lower(t.name) = lower(v.type_key))
on conflict do nothing;

insert into public.worktop_categories (name, price, vat_rate)
select v.name, v.price, coalesce((select vat_worktops from public.furniture_settings limit 1), 23)
from (values
  ('Blat 600 × 38 mm', 155),
  ('Blat 920 × 38 mm', 155),
  ('Blat dębowy 40 × 600 mm', 265)
) as v(name, price)
on conflict do nothing;

insert into public.plate_categories (name, price, vat_rate)
select v.name, v.price, coalesce((select vat_plates from public.furniture_settings limit 1), 23)
from (values
  ('Płyta 18 mm (25 zł/m²)', 25 * 2.8 * 2070 / 1000),
  ('Płyta 18 mm (45 zł/m²)', 45 * 2.8 * 2070 / 1000),
  ('Płyta 18 mm (55 zł/m²)', 55 * 2.8 * 2070 / 1000),
  ('Płyta 16 mm (38 zł/m²)', 38 * 2.8 * 2070 / 1000),
  ('Płyta 18 mm droższa (75 zł/m²)', 75 * 2.8 * 2070 / 1000),
  ('Płyta 18 mm droższa (90 zł/m²)', 90 * 2.8 * 2070 / 1000)
) as v(name, price)
on conflict do nothing;
