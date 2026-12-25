create table public.init_markers (
  key text primary key,
  applied_at timestamptz not null default now()
);

alter table public.init_markers enable row level security;

revoke all on public.init_markers from anon, authenticated;
grant select, insert, update, delete on public.init_markers to service_role;
