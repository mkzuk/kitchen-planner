create table public.company_profile (
  id boolean primary key default true check (id),
  company_name text not null default '',
  owner_name text not null default '',
  address text not null default '',
  phone text not null default '',
  email text not null default '',
  nip text not null default '',
  website text not null default '',
  -- 410000 chars fit a base64 data URL of a 300 KB file.
  logo text default 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNDAiIGhlaWdodD0iNjQiIHZpZXdCb3g9IjAgMCAyNDAgNjQiPjxyZWN0IHg9IjIiIHk9IjEwIiB3aWR0aD0iNDQiIGhlaWdodD0iNDQiIHJ4PSI2IiBmaWxsPSIjOGE1YTJiIi8+PHBhdGggZD0iTTEyIDIyaDI0TTEyIDMyaDI0TTEyIDQyaDI0IiBzdHJva2U9IiNmNWVjZGYiIHN0cm9rZS13aWR0aD0iNCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIi8+PHRleHQgeD0iNTgiIHk9IjM0IiBmb250LWZhbWlseT0iR2VvcmdpYSwgc2VyaWYiIGZvbnQtc2l6ZT0iMjIiIGZvbnQtd2VpZ2h0PSJib2xkIiBmaWxsPSIjNGEzMjIwIj5Ud29qYSBGaXJtYTwvdGV4dD48dGV4dCB4PSI1OCIgeT0iNTIiIGZvbnQtZmFtaWx5PSJBcmlhbCwgc2Fucy1zZXJpZiIgZm9udC1zaXplPSIxMSIgbGV0dGVyLXNwYWNpbmc9IjIiIGZpbGw9IiM4YTVhMmIiPk1FQkxFIE5BIFdZTUlBUjwvdGV4dD48L3N2Zz4K'
    check (logo is null or (length(logo) <= 410000 and logo ~ '^data:image/(png|jpeg|webp|svg\+xml);base64,')),
  updated_at timestamptz not null default now()
);

insert into public.company_profile default values;

create trigger company_profile_touch_updated_at
  before update on public.company_profile
  for each row execute function public.touch_updated_at();

alter table public.company_profile enable row level security;

create policy "company_profile: read" on public.company_profile for select
  to authenticated using (
    (select public.has_permission('quotes.own'))
    or (select public.has_permission('quotes.view_all'))
    or (select public.has_permission('quotes.print_own'))
  );
create policy "company_profile: update" on public.company_profile for update
  to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

revoke all on public.company_profile from anon, authenticated;
grant select, update on public.company_profile to authenticated;
grant select, insert, update, delete on public.company_profile to service_role;
