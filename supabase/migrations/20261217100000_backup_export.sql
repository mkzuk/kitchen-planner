-- One statement builds the whole document, so every table comes from the same snapshot.
create function public.backup_export(p_email text)
returns json
language plpgsql
security definer
set search_path = ''
set timezone = 'UTC'
as $$
declare
  v_tables text;
  v_document json;
begin
  select string_agg(
    format(
      'select %s as ord, %L as name, coalesce((select json_agg(backup_row order by %s) from public.%I backup_row), ''[]''::json) as rows',
      k.ord,
      k.table_name,
      (select string_agg(format('backup_row.%I', c), ', ') from unnest(k.key_columns) as c),
      k.table_name
    ),
    ' union all ' order by k.ord
  )
  into v_tables
  from public.backup_table_keys() with ordinality as k(table_name, key_columns, ord);

  execute format(
    'with d as (%s)
     select json_build_object(
       ''meta'', json_build_object(
         ''created_at'', now(),
         ''created_by_email'', $1,
         ''migration'', public.latest_migration(),
         ''app'', ''furniture-planner'',
         ''tables'', (select json_object_agg(name, json_array_length(rows) order by ord) from d)
       ),
       ''data'', (select json_object_agg(name, rows order by ord) from d)
     )',
    v_tables
  )
  into v_document
  using p_email;

  return v_document;
end;
$$;

revoke all on function public.backup_export(text) from public, anon, authenticated;
grant execute on function public.backup_export(text) to service_role;

-- The Worker checks the caller as a service_role member with the caller's claims set.
grant execute on function public.is_admin() to service_role;
