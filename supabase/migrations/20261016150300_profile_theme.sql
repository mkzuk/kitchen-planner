alter table public.profiles
  add column theme text not null default 'stolarz' check (theme in ('stolarz', 'white', 'dark'));

grant update (theme) on public.profiles to authenticated;

create policy "profiles: update own theme" on public.profiles for update
  to authenticated using (id = auth.uid()) with check (id = auth.uid());
