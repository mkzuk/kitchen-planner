alter table public.profiles
  add column deleted_at timestamptz,
  add column deleted_by uuid references public.profiles (id) on delete set null;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and rola = 'admin' and is_active and deleted_at is null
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
      when pr.deleted_at is not null then false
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

create or replace function public.trash_list()
returns table (kind text, id uuid, name text, detail text, status text, deleted_at timestamptz, deleted_by_email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  return query
  select r.kind, r.id, r.name, r.detail, r.status, r.deleted_at, coalesce(p.email, '')
  from (
    select 'quote'::text as kind, t.id, t.name, coalesce(t.client_name, '') as detail, t.status::text as status, t.deleted_at, t.deleted_by from public.quotes t
    union all select 'client', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.clients t
    union all select 'cabinet', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.cabinets t where t.listed
    union all select 'drawer', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.drawers t
    union all select 'accessory', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.accessories t
    union all select 'accessory_type', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.accessory_types t
    union all select 'plate_category', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.plate_categories t
    union all select 'worktop_category', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.worktop_categories t
    union all select 'front_finish', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.front_finishes t
    union all select 'offer_front', t.id, t.name, '', '', t.deleted_at, t.deleted_by from public.offer_fronts t
    union all select 'profile', t.id, t.email, t.rola::text, '', t.deleted_at, t.deleted_by from public.profiles t where t.rola in ('admin', 'stolarz')
  ) r
  left join public.profiles p on p.id = r.deleted_by
  where r.deleted_at is not null
  order by r.deleted_at desc, r.name;
end;
$$;

create or replace view public.accessory_names as
  select id, name
  from public.accessories
  where is_active
    and deleted_at is null
    and exists (
      select 1 from public.profiles
      where id = auth.uid() and rola in ('stolarz', 'admin') and is_active and deleted_at is null
    );
