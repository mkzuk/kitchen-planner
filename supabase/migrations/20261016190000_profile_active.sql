alter table public.profiles add column is_active boolean not null default true;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and rola = 'admin' and is_active
  );
$$;

create or replace function public.has_permission(p text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
      when not pr.is_active then false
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
