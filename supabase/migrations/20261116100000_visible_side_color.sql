create or replace function public.valid_item_materials(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'object' and not exists (
    select 1 from jsonb_each(p) as r(key, value)
    where r.key not in ('carcass', 'back', 'front', 'finish', 'parts', 'part_finishes', 'side_color')
      or (r.key not in ('parts', 'part_finishes') and jsonb_typeof(r.value) <> 'string')
      or (r.key = 'side_color' and (r.value #>> '{}') !~ '^#[0-9a-f]{6}$')
      or (r.key in ('parts', 'part_finishes') and (jsonb_typeof(r.value) <> 'object'
        or (select count(*) from jsonb_object_keys(r.value)) > 100
        or exists (select 1 from jsonb_each(r.value) as x(key, value) where jsonb_typeof(x.value) <> 'string')))
  );
$$;
