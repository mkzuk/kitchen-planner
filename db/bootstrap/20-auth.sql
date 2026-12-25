-- Worker-owned auth tables and the Worker's database role; never applied to Supabase. Idempotent.

create table if not exists auth.sessions (
  token_hash text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists sessions_user_id_idx on auth.sessions (user_id);

create table if not exists auth.sign_in_attempts (
  email text not null,
  attempted_at timestamptz not null default now()
);
create index if not exists sign_in_attempts_email_idx on auth.sign_in_attempts (email, attempted_at);

create table if not exists auth.password_resets (
  token_hash text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create index if not exists password_resets_user_id_idx on auth.password_resets (user_id, created_at);

-- Login and password are set per environment.
do $$
begin
  if not exists (select from pg_roles where rolname = 'worker_api') then
    create role worker_api nologin bypassrls;
  end if;
end
$$;

grant service_role to worker_api;
grant usage on schema auth, extensions to worker_api;
grant select, insert, update, delete on all tables in schema auth to worker_api;
alter default privileges in schema auth grant select, insert, update, delete on tables to worker_api;
