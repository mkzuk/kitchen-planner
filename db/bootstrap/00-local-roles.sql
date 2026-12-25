-- Local only: on Neon the Data API creates these roles.

create role authenticated nologin noinherit;
create role authenticator login noinherit password 'postgres';
grant authenticated to authenticator;
-- On Neon 20-auth.sql creates it without login; docs/neon-setup.md sets the password.
create role worker_api login bypassrls password 'worker_api';
