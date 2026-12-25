create type public.rola as enum ('admin', 'stolarz', 'klient');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  rola public.rola,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles: read own"
  on public.profiles for select
  to authenticated
  using (id = auth.uid());

revoke insert, update, delete on public.profiles from anon, authenticated;

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
