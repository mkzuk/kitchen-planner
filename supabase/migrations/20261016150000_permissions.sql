create table public.role_permissions (
  permission text primary key check (permission in ('carpenters.manage', 'quotes.view_all', 'cabinets.edit', 'accessories.edit', 'settings.edit', 'settings.view', 'quotes.own', 'quotes.custom_cabinet', 'quotes.extra_accessories', 'quotes.margin_discount', 'quotes.print_own', 'quotes.from_existing', 'quotes.override_accessory_price', 'settings.own')),
  enabled boolean not null
);

create table public.user_permissions (
  user_id uuid not null references public.profiles (id) on delete cascade,
  permission text not null check (permission in ('carpenters.manage', 'quotes.view_all', 'cabinets.edit', 'accessories.edit', 'settings.edit', 'settings.view', 'quotes.own', 'quotes.custom_cabinet', 'quotes.extra_accessories', 'quotes.margin_discount', 'quotes.print_own', 'quotes.from_existing', 'quotes.override_accessory_price', 'settings.own')),
  enabled boolean not null,
  primary key (user_id, permission)
);

create function public.has_permission(p text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
      when pr.rola = 'admin' then true
      when pr.rola = 'stolarz' then coalesce(
        (select up.enabled from public.user_permissions up where up.user_id = pr.id and up.permission = p),
        (select rp.enabled from public.role_permissions rp where rp.permission = p),
        false)
      else false
    end
    from public.profiles pr
    where pr.id = auth.uid()
  ), false);
$$;

create function public.my_permissions()
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select k from unnest(array['carpenters.manage', 'quotes.view_all', 'cabinets.edit', 'accessories.edit', 'settings.edit', 'settings.view', 'quotes.own', 'quotes.custom_cabinet', 'quotes.extra_accessories', 'quotes.margin_discount', 'quotes.print_own', 'quotes.from_existing', 'quotes.override_accessory_price', 'settings.own']) as k where public.has_permission(k);
$$;

revoke all on function public.has_permission(text) from public, anon;
revoke all on function public.my_permissions() from public, anon;
grant execute on function public.has_permission(text) to authenticated, service_role;
grant execute on function public.my_permissions() to authenticated, service_role;

alter table public.role_permissions enable row level security;
alter table public.user_permissions enable row level security;

create policy "role_permissions: admin only" on public.role_permissions for all
  to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "user_permissions: admin only" on public.user_permissions for all
  to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

revoke all on public.role_permissions, public.user_permissions from anon, authenticated;
grant select, insert, update, delete on public.role_permissions, public.user_permissions to authenticated, service_role;

create policy "profiles: admin reads all" on public.profiles for select
  to authenticated using ((select public.is_admin()));
