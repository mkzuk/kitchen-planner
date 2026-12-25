# Backups and restore

## What a backup is

Backups are for managers (the `admin` role) only: a backup contains all data (every project, every account e-mail, superuser flags), so the page and the `backups` edge function are closed to carpenters whatever permissions they hold. A manager creates a backup on the **Kopia zapasowa** page. The `backups` edge function writes one JSON file:

```json
{
  "meta": { "created_at": "…", "created_by_email": "…", "migration": "20261128100000", "app": "furniture-planner", "tables": { "quotes": 615, "…": 0 } },
  "data": { "quotes": [ { "id": "…", "…": "…" } ], "…": [] }
}
```

- `data` holds every row of every table in the `public` schema, discovered at run time, so new tables are included automatically. That covers projects, clients, the catalogue and its price history, settings, company data, permissions, modules and account profiles (role, superuser, active and trash flags).
- `meta.migration` is the latest migration applied to the database when the backup was made. A backup can only be restored into a database with that migration or a newer one.
- **Not included:** passwords and other `auth` data (Supabase does not export password hashes through the API), the `backups` table itself and the files in Storage.
- On the Worker (Neon) the whole document comes from `public.backup_export()`, one statement and one snapshot. The Supabase edge function reads tables one after another; if someone edits data while it runs, a few rows may point at records that changed in between, and such a backup no longer restores (see step 5 below).

## Where backups live

- Supabase Storage, private bucket `backups`, objects `<id>.json`. Only the service role can read it; the app hands out short-lived download links.
- Table `public.backups` lists them (who, when, size, migration). The newest 30 are kept; creating the 31st deletes the oldest file and row.
- „Pobierz” on the page downloads a copy as `kopia-YYYY-MM-DD-HHmm.json`. **Keep a recent copy outside Supabase too** (e.g. on a laptop or a cloud drive): if the project itself is lost, so is the bucket.

## The restore script

```sh
npm run db:restore -- <file> [--db-url <postgres url>] [--data-api-url <url> | --supabase-url <url> --service-key <key>] [--force] [--set-admin-password]
```

`npm run db:restore` reads `.env` (`VITE_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, optional `SUPABASE_DB_URL`); flags override it. With `DATA_API_URL` (or `--data-api-url`) it restores into Neon or plain Postgres instead: the database is `DATABASE_URL` (the owner connection string), see `neon-setup.md`. For another env file run `npx tsx --env-file=<file> scripts/restore-backup.ts <file> …`. Against the local stack `--db-url` defaults to `postgresql://postgres:postgres@127.0.0.1:54322/postgres`.

What it does:
1. Prints the database and the Supabase project (or Data API) it resolved, and refuses unless both point at the same project (`127.0.0.1`/`localhost` = `local`, `db.<ref>.supabase.co` or pooler user `postgres.<ref>` = `<ref>`, Neon hosts `ep-<name>[-pooler].….neon.tech` and the Data API host `ep-<name>.apirest.….neon.tech` = `ep-<name>`; any other database host is refused). A `SUPABASE_DB_URL` exported in your shell wins over the env file, so this check matters.
2. Checks the file is a backup of this app and that the target's latest migration is not older than `meta.migration`.
3. Refuses a target that already has accounts (`profiles` rows) and prints its row counts. With `--force` it asks you to type the project ref (`local` for the local stack) and then replaces the app data. Rows that migrations seed into an unused project (the starter catalogue, modules, company profile) do not count; they are replaced by the backup.
4. Creates an auth user for every profile in the backup with the **same id and e-mail** and a random password (on Neon: no password at all, inserted into `auth.users` inside the transaction of step 5). Accounts that already exist with that id keep their password. Inactive or trashed accounts are blocked and the others unblocked, as the app does. An e-mail that already belongs to an account with a different id stops the restore before anything changes.
5. In one transaction over a direct Postgres connection, with the user triggers of every backed-up table disabled (`alter table … disable trigger user`, so insert-time triggers such as the initial price history do not add rows; re-enabled before commit): deletes the rows of every backed-up table, inserts the backup's rows in foreign-key order and moves identity/serial sequences past the restored ids. Foreign keys stay enforced, so a backup with rows pointing at missing records aborts with the constraint name and changes nothing.
6. With `--set-admin-password`, sets the password of the restored account `ADMIN_EMAIL` to `ADMIN_PASSWORD` (both from the env file), so the first admin can sign in.
7. Prints the accounts that still need a password, and the login accounts in the target that are not in the backup: after a `--force` restore they can still sign in to Supabase but have no profile, so the app gives them no access. Delete them in the dashboard if they are not needed.

It connects with the `pg` driver; no `psql` is needed.

## Disaster procedure: restore into a new Supabase project

1. **Create a new Supabase project** (Dashboard → New project). Save the database password. In the project's API settings turn **"Automatically expose new tables" off**, like the old project (see `architecture.md`). Under Authentication turn **"Allow new users to sign up" off** and set the Site URL to the app's URL.
2. **Link the repo:** `npx supabase link --project-ref <new-ref>`.
3. **Create the schema:** `npx supabase db push`.
4. **Deploy the functions:** `npx supabase functions deploy admin-users backups`. When shipping changes to backups, keep the order `db push` → `functions deploy backups` → merge.
5. **Get a backup:** from the old app („Kopia zapasowa” → „Pobierz”), from the old project's Storage bucket `backups` if the project still opens, or from your offline copy.
6. **Restore:** put the new project's values in an env file such as `.env.restore.local`: `VITE_SUPABASE_URL=https://<new-ref>.supabase.co`, `SUPABASE_SERVICE_ROLE_KEY` (Project Settings → API), `SUPABASE_DB_URL` (Project Settings → Database → Connection string, session pooler, with the database password), and `ADMIN_EMAIL`/`ADMIN_PASSWORD` for your own admin account from the backup. Then run
   ```sh
   npx tsx --env-file=.env.restore.local scripts/restore-backup.ts kopia-YYYY-MM-DD-HHmm.json --set-admin-password
   ```
   Do not run `db-init` or `seed-admin` before it: the backup brings its own catalogue, settings and accounts, and any account in the target makes the restore refuse.
7. **Set passwords.** Every other restored account has a random password. Sign in as the manager from step 6 and use „Ustaw nowe hasło” on the Managerowie and Stolarze pages for each account the script listed, then give the owners their new passwords; they can change them under „Zmień hasło” on their account page. (`seed-admin` cannot do this: it does not change the password of an existing account. Superuser accounts are visible only to a superuser.)
8. **Point the app at the new project:** in Cloudflare → the Worker → Settings → Build → Variables and secrets set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the new project's legacy `anon` key), then redeploy (the values are baked in at build time). Update the ref in `architecture.md`.
9. **Verify:** sign in as an admin and a carpenter, open a few projects and check the totals, the catalogue prices and their history, clients, production and the Moduły page. Create a new backup and download it.

## Restoring into the local stack

1. `npm run db:start`; if the schema is behind, `npm run db:reset` (this also empties the database).
2. Into an empty local database: `npm run db:restore -- kopia-….json`.
3. Into a local database that already has data: `npm run db:restore -- kopia-….json --force` and type `local`. Auth users that already exist with the same id keep their passwords.
4. Set a password for an account through the app, or with the service role: `supabase.auth.admin.updateUserById(id, { password })`. Local e-mails can also be read in Mailpit (http://127.0.0.1:54324).

Backups taken before migration `20261206100000` (plate prices per sheet) are refused by the restore script: plate prices changed to per m² and the data would be read wrongly. Restore from a backup taken after that migration.
