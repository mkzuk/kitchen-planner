create table public.days_off (
  date date primary key,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.days_off enable row level security;
create policy "days_off: read" on public.days_off for select
  to authenticated using ((select public.module_enabled('production')));
create policy "days_off: insert" on public.days_off for insert
  to authenticated with check ((select public.module_enabled('production')) and (select public.is_admin()) and created_by = auth.uid());
create policy "days_off: rename" on public.days_off for update
  to authenticated using ((select public.module_enabled('production')) and (select public.is_admin()))
  with check ((select public.module_enabled('production')) and (select public.is_admin()));
create policy "days_off: delete" on public.days_off for delete
  to authenticated using ((select public.module_enabled('production')) and (select public.is_admin()));

revoke all on public.days_off from anon, authenticated;
grant select, delete on public.days_off to authenticated;
grant insert (date, name), update (name) on public.days_off to authenticated;
grant select, insert, update, delete on public.days_off to service_role;
