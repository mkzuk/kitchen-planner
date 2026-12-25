alter table public.app_modules drop constraint app_modules_module_check;
alter table public.app_modules add constraint app_modules_module_check check (module in ('production', 'backups'));
insert into public.app_modules values ('backups', true);

create table public.backups (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  size_bytes bigint not null check (size_bytes >= 0),
  migration text not null,
  path text not null unique
);

create index backups_created_at_idx on public.backups (created_at desc);

alter table public.backups enable row level security;

create policy "backups: read" on public.backups for select
  to authenticated using ((select public.is_admin()) and (select public.module_enabled('backups')));

revoke all on public.backups from anon, authenticated;
grant select on public.backups to authenticated;
grant select, insert, update, delete on public.backups to service_role;

insert into storage.buckets (id, name, public) values ('backups', 'backups', false) on conflict do nothing;

create function public.backup_tables()
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select table_name::text from information_schema.tables
  where table_schema = 'public' and table_type = 'BASE TABLE' and table_name <> 'backups'
  order by table_name;
$$;

create function public.backup_table_keys()
returns table (table_name text, key_columns text[])
language sql
stable
security definer
set search_path = ''
as $$
  select t, coalesce(
    (select array_agg(a.attname::text order by k.ord)
     from pg_catalog.pg_index i
     cross join unnest(i.indkey) with ordinality as k(attnum, ord)
     join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
     where i.indrelid = format('public.%I', t)::regclass and i.indisprimary),
    (select array_agg(c.column_name::text order by c.ordinal_position)
     from information_schema.columns c where c.table_schema = 'public' and c.table_name = t))
  from public.backup_tables() as t;
$$;

create function public.latest_migration()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select max(version) from supabase_migrations.schema_migrations;
$$;

revoke all on function public.backup_tables() from public, anon, authenticated;
revoke all on function public.backup_table_keys() from public, anon, authenticated;
revoke all on function public.latest_migration() from public, anon, authenticated;
grant execute on function public.backup_tables() to service_role;
grant execute on function public.backup_table_keys() to service_role;
grant execute on function public.latest_migration() to service_role;
