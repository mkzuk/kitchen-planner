create or replace function public.copy_quote(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.has_permission('quotes.own')
    or not public.has_permission('quotes.from_existing')
    or not exists (select 1 from public.quotes q where q.id = p_id and public.can_view_quote(q.created_by)) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  insert into public.quotes (
    name, client_name, client_phone, client_address, created_by, copied_from, plate_category_id, worktop_category_id,
    worktop_m, coefficient, lower_height_mm, upper_height_mm, room_width_mm, room_length_mm, room_height_mm,
    island_x_mm, island_y_mm, island_rotation
  )
  select name || ' (kopia)', client_name, client_phone, client_address, auth.uid(), id, plate_category_id, worktop_category_id,
    worktop_m, coefficient, lower_height_mm, upper_height_mm, room_width_mm, room_length_mm, room_height_mm,
    island_x_mm, island_y_mm, island_rotation
  from public.quotes where id = p_id
  returning id into v_id;
  insert into public.quote_items (quote_id, position, cabinet_id, wall, offset_mm, island_side)
  select v_id, position, cabinet_id, wall, offset_mm, island_side from public.quote_items where quote_id = p_id;
  return v_id;
end;
$$;
