create or replace view public.accessory_names as
  select id, name
  from public.accessories
  where is_active
    and exists (
      select 1 from public.profiles
      where id = auth.uid() and rola in ('stolarz', 'admin') and is_active
    );
