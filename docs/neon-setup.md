# Neon setup

How to build a Neon project that serves the app's schema through the Neon Data API. Requires Node 22 and `npx neonctl` logged in (`npx neonctl auth`).

## Provisioning order

The order matters: `data-api create` creates the roles `authenticated`, `anonymous` and `authenticator` and fails when `authenticated` already exists, so the Data API comes before the schema.

```bash
# 1. Project (note the project id; add --org-id when the account has several organisations)
npx neonctl projects create --name <name> --region-id aws-eu-central-1 --pg-version 17
npx neonctl connection-string --project-id <project-id>     # → DATABASE_URL

# 2. Data API, validating our own ES256 tokens (prints the REST URL)
npx neonctl data-api create --project-id <project-id> --database neondb \
  --auth-provider external --jwks-url <jwks-url> --jwt-audience furniture-data \
  --skip-auth-schema --db-schemas public

# 3. Schema: bootstrap (db/bootstrap, without 00-local-roles) and every file of supabase/migrations
DATABASE_URL='<connection string>' npm run db:migrate

# 4. Login for the Worker's role (created by 20-auth.sql without one)
psql '<connection string>' -c "alter role worker_api login password '<generated password>'"
```

The Worker's `DATABASE_URL` secret is the connection string with `worker_api` and that password instead of `neondb_owner`: the role can read and write `auth.*` and, through `service_role`, every table, but cannot change the schema.

`db:migrate` is safe to repeat: it bootstraps only when `supabase_migrations` is missing, re-applies the idempotent bootstrap files from `20-` on every run, and applies only migration files without a version row. The Data API ignores `notify pgrst`, so on a Neon host `db:migrate` ends with `neonctl data-api refresh-schema` (neonctl's login or `NEON_API_KEY`). `pg` warns about `sslmode=require` in Neon connection strings; the warning is harmless.

- The Data API caches the JWKS for a long time: rotate keys by publishing the new key under a new `kid`.
- Every token must carry `aud: furniture-data`; service tokens (`role: service_role`) must not carry `sub`.

## Worker and frontend configuration

One Neon build serves every company: `VITE_BACKEND=neon npm run build` needs no other build variable. The SPA asks the Worker once at startup for `GET /api/config` → `{ "dataApiUrl": … }` (the Worker's `DATA_API_URL`, cached by the browser for 5 minutes) and sends every Data API request there. Without `DATA_API_URL` the route answers 503 `not_configured` and the app shows „Nie udało się uruchomić aplikacji” with a retry button. `VITE_DATA_API_URL` is no longer read; a leftover build variable of that name is harmless.

| Worker variable | |
|---|---|
| `DATABASE_URL`, `AUTH_JWK` | sign-in and sessions |
| `DATA_API_URL` | the REST URL printed by `data-api create`, served by `/api/config`, also used by the backup export |
| `AUTH_ISSUER` | optional; unset, the `iss` of user tokens is the request origin. The Data API checks only the audience, so leave it unset |
| `STORAGE_*`, `NEON_API_KEY`, `NEON_PROJECT_ID` | backups, see below |
| `BREVO_API_KEY`, `MAIL_FROM`, `MAIL_FROM_NAME` | optional e-mail password reset, see below |

Locally: `npm run db:plain:reset`, copy `.dev.vars.example` to `.dev.vars` (`AUTH_JWK` = `db/local/dev-jwk.json` on one line), `npx wrangler dev`, then `VITE_BACKEND=neon npm run dev`; Vite proxies `/api` to the Worker on port 8787.

## Password reset by e-mail

Without mail secrets `/api/config` answers `passwordReset: false`: „Nie pamiętam hasła” shows „Poproś kierownika o ustawienie nowego hasła.” and a manager sets the password. With `BREVO_API_KEY` and `MAIL_FROM` it answers `true` and the page sends a link.

- `POST /api/auth/reset-request` `{ email }` always answers 200 `{ ok: true }`. For an active, unbanned account outside the trash it stores the SHA-256 of a random token in `auth.password_resets` (valid 60 minutes, at most 3 per account per hour) and mails `<origin>/haslo/nowe?token=…` through the Brevo transactional API. A failed mail is logged and still answers 200.
- `POST /api/auth/reset` `{ token, new_password }` sets the password, marks the token and the account's other open links used, ends all its sessions and clears its sign-in lockout. Errors: 400 `invalid_token` (unknown, used or expired), 400 `weak_password` (under 8 characters).

Enable it for a company (Brevo account → **SMTP & API** → **API Keys** → generate a v3 key; the sender address or its domain must be verified under **Senders, Domains & Dedicated IPs**):

```bash
# 1. Add to .env.<slug>.local (MAIL_FROM_NAME is optional, default „Furniture Planner”)
BREVO_API_KEY=xkeysib-…
MAIL_FROM=hasla@<verified domain>
MAIL_FROM_NAME=<company name>

# 2. Check the key and sender: prints the HTTP status and Brevo's messageId only
npm run mail:test -- --env-file .env.<slug>.local --to <your address>

# 3. Upload the secrets to the Worker (the Worker secrets step sees the new fingerprint and redeploys)
npm run company:create -- <slug> --name "<Display name>" --admin-email <e-mail>
```

Without `company:create`: `npx wrangler secret put BREVO_API_KEY --name <worker>` and the same for `MAIL_FROM` (and `MAIL_FROM_NAME`). To switch it off again, `npx wrangler secret delete BREVO_API_KEY --name <worker>`. `/api/config` is cached for 5 minutes, so browsers see the change within that time.

## Operator scripts: seed-admin, db-init, restore

`seed-admin`, `db-init` and `restore-backup` work on either backend. `DATA_API_URL` in the environment selects Neon; without it they use Supabase as before (`VITE_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, for the restore also `SUPABASE_DB_URL`).

| Variable | Neon value |
|---|---|
| `DATA_API_URL` | the REST URL printed by `data-api create` (ends in `/rest/v1`) |
| `DATABASE_URL` | the owner (`neondb_owner`) connection string, not `worker_api`: the restore disables triggers, which only the table owner may do |
| `AUTH_JWK` | the Worker's private signing key (the `AUTH_JWK` secret); `seed-admin` and `db-init` sign 2-minute service tokens with it for the Data API |
| `AUTH_ISSUER` | optional, the `iss` of those tokens (default `furniture-scripts`) |

Keep them in an untracked env file such as `.env.neon.local`, never in `.env`. Variables already exported in the shell win over the file.

```bash
# Starter settings, permissions and catalogue (safe to repeat; a second run changes nothing)
npx tsx --env-file=.env.neon.local scripts/db-init.ts

# ADMIN_EMAIL / ADMIN_PASSWORD and EXTRA_ADMINS (safe to repeat)
npx tsx --env-file=.env.neon.local scripts/seed-admin.ts

# Restore an app backup (see docs/backup-restore.md); --force replaces existing data after typing the endpoint id
npx tsx --env-file=.env.neon.local scripts/restore-backup.ts kopia-YYYY-MM-DD-HHmm.json [--force] [--set-admin-password]
```

- `seed-admin` creates the account in `auth.users` (e-mail trimmed and lowercased, bcrypt cost 10, confirmed); the `on_auth_user_created` trigger adds the profile, which is then set to `admin`, active and out of the trash through the Data API. An existing account (any case of the e-mail) keeps its password and is unbanned and promoted.
- `restore-backup` on Neon checks that `DATABASE_URL` and `DATA_API_URL` name the same compute endpoint (`ep-…`) and asks for that id with `--force`.
- **Accounts on restore.** A backup holds profiles, not password hashes. Accounts already in `auth.users` with the backup's id keep their hash, so their passwords keep working (accounts copied by `copy:neon` are such accounts). An account missing from the target is inserted with the same id and e-mail and **no password**: it cannot sign in until a manager sets one („Ustaw nowe hasło”); the script lists these accounts. `--set-admin-password` sets `ADMIN_PASSWORD` for `ADMIN_EMAIL` in the same transaction. Inactive or trashed profiles get `banned_until = infinity` and lose their sessions, the others are unbanned. An e-mail that belongs to another id stops the restore before anything changes; accounts that are not in the backup stay and are listed.

## Backups

The Worker serves the in-app backups (`POST /api/backups`, `GET /api/backups/file`) and a nightly cron (`0 1 * * *` UTC in `wrangler.jsonc`). The nightly run does two independent parts; each logs and fails on its own, and each is skipped when its secrets are missing:

- **Export:** `backup_export()` through the Data API, streamed into the bucket as `<id>.json`, with a `public.backups` row without an author. Manual and nightly backups share one limit: the newest 30 are kept.
- **Branch:** a Neon branch `nightly-YYYY-MM-DD` without a compute endpoint; branches named exactly `nightly-YYYY-MM-DD` beyond the newest 3 are deleted. No other branch is ever touched.

Owner steps for a project (the commands print secrets once; paste them straight into `wrangler secret put`):

```bash
# 1. Schema: adds backup_export() (Supabase gets the same file through `supabase db push`)
DATABASE_URL='<owner connection string>' npm run db:migrate

# 2. Bucket on the default branch (private)
npx neonctl buckets create backups --project-id <project-id> --branch main

# 3. Storage credential for that branch: token_id → STORAGE_KEY_ID, s3_secret_access_key → STORAGE_SECRET
npx neonctl credentials create --project-id <project-id> --branch main --name worker-backups \
  --scope storage:read --scope storage:write -o json

# 4. Project-scoped API key for the nightly branch → NEON_API_KEY
npx neonctl api-keys create --name furniture-nightly --project-id <project-id> -o json

# 5. Worker secrets
npx wrangler secret put STORAGE_ENDPOINT   # https://<main branch id>.storage.<cell>.<region>.aws.neon.tech
npx wrangler secret put STORAGE_BUCKET     # backups
npx wrangler secret put STORAGE_KEY_ID
npx wrangler secret put STORAGE_SECRET
npx wrangler secret put NEON_API_KEY
npx wrangler secret put NEON_PROJECT_ID    # <project-id>
```

- `STORAGE_ENDPOINT`: the branch id comes from `npx neonctl branches list --project-id <project-id>` (the `main` row, `br-…`); cell and region come from the compute host of the connection string (`ep-cool-sun-x.c-8.eu-central-1.aws.neon.tech` → `c-8.eu-central-1`). Example: `https://br-cool-sun-a1b2c3d4.storage.c-8.eu-central-1.aws.neon.tech`. Requests are path-style, signed with SigV4 for the region in the host.
- The storage credential never expires unless created with an expiry, and works on `main` and the branches created from it; `neonctl credentials reveal <token id>` shows it again, `credentials rotate` replaces it.
- The API key can reach only this project, but inside it can change and delete anything (Neon has no narrower key): keep it only in the Worker secret.
- The export also needs `DATABASE_URL`, `AUTH_JWK` and `DATA_API_URL` (already set for sign-in and the data endpoint).
- Check after the first night: one backup without an author on the backups page and one `nightly-*` branch in `npx neonctl branches list`.

Locally `docker compose` runs an S3 gateway (`versity/versitygw`; MinIO no longer publishes images) on port 55439 with the bucket `backups`; `.dev.vars.example` has its keys, and `npx wrangler dev --test-scheduled` then `curl 'http://localhost:8787/__scheduled?cron=0+1+*+*+*'` runs the nightly job.

## Running the DB tests against Neon

```bash
export PLAIN_DB_URL='<connection string>'
export PLAIN_WORKER_DB_URL='<connection string as worker_api>'
export PLAIN_REST_URL='<REST URL printed by data-api create, ending in /rest/v1>'
export PLAIN_JWK='<private JWK JSON with kid, whose public half is served at the JWKS URL>'
npm run test:db:neon
```

Backup tests write files to the local S3 gateway unless `PLAIN_STORAGE_ENDPOINT`, `PLAIN_STORAGE_BUCKET`, `PLAIN_STORAGE_KEY_ID` and `PLAIN_STORAGE_SECRET` point at a scratch bucket.

Test sign-ins go through the Worker's handler in-process, so they use the `neon()` HTTP driver against `PLAIN_WORKER_DB_URL`. This runs the plain-mode DB suite (the same files `test:db:plain` skips are skipped, plus `migrate.test.ts`, which needs the local stack). The tests write test data, so use a scratch project, never production.

## Copy production data

`npm run copy:neon` copies every account (with its password hash, so passwords stay the same) and all app data from the Supabase database into a Neon database built by `db:migrate`, in one transaction, then compares row counts per table and exits non-zero on any difference.

1. Freeze writes on Supabase first (maintenance build, revoke `insert, update, delete` from `authenticated`), so nothing changes during or after the copy.
2. Get the Supabase connection string: Dashboard → **Connect** → **Session pooler** (the direct connection is IPv6-only), with the database password from the dashboard (reset it there if unknown). Never commit it or put it in `.env`.
3. Run with the Neon owner connection string as the target, first as a dry run:

```bash
npm run copy:neon -- --from '<Supabase session pooler URL>' --to '<Neon owner connection string>' --dry-run
CHECK_PASSWORD='<a known password>' npm run copy:neon -- --from '<Supabase URL>' --to '<Neon URL>' --check-email <that account's e-mail>
```

- It refuses a target without `supabase_migrations`, a target whose latest migration differs from the source, and a target that already has accounts unless `--force` is given (a re-run with `--force` replaces the target's data again).
- Tables or columns present on one side only stop the copy; `--allow-diff` copies the common columns only.
- Every `public` table on the target is emptied first, including the seed rows the migrations inserted, so the target equals the source. User triggers are disabled during the load (the profile trigger does not fire; profiles come from the copy) and re-enabled before commit. Sequences take the source's values. `supabase_migrations` is not copied.
- `public.backups` rows are copied, but the backup files stay in Supabase Storage; download any you need before Supabase is deleted.

## Create a company

`npm run company:create` does every step above for one company: its own Neon project, Data API, Worker and admin account. Each step first looks at Neon, Cloudflare, GitHub and the company's env file and acts only when something is missing, so the same command resumes after a failure and a second run changes nothing.

Once per laptop: Node 22, `npx neonctl auth`, `npx wrangler login`, and `gh` logged in as the repository owner (`export GH_TOKEN=$(gh auth token --user <owner>)` when `gh` holds several accounts). The script uses the operator's neonctl login; no account-level Neon key is ever stored.

```bash
VITE_BACKEND=neon npm run build      # the Worker is deployed with the current dist/
npm run company:create -- <slug> --name "<Display name>" --admin-email <e-mail> --dry-run   # plan: done/todo per step, changes nothing
npm run company:create -- <slug> --name "<Display name>" --admin-email <e-mail> [--region aws-eu-central-1] [--no-cron] [--preview] [--adopt]
```

| Step | Done when |
|---|---|
| Neon project `furniture-<slug>` (a slug starting with `furniture-` is used as is), PG 17 | the env file's project exists; a project found only by name needs `--adopt` |
| owner connection string, signing key `AUTH_JWK` (ES256, `kid` `<slug>-YYYY-MM`) | in the env file (the owner URL must connect) |
| Worker `<slug>` deployed with `AUTH_JWK` only | `https://<slug>.<workersSubdomain>.workers.dev/api/auth/jwks` serves the kid; an existing Worker that does not needs `--adopt` |
| Data API (external JWKS = that URL, audience `furniture-data`, `--skip-auth-schema`, CORS = the Worker origin; unrestricted for `--preview`) | `data-api get` answers; a different JWKS URL stops the run |
| `db:migrate`, then a fresh `worker_api` login password | every migration has a version row; the stored `WORKER_DATABASE_URL` connects |
| with cron only: bucket `backups`, storage credential `worker-backups` (revealed if it exists), project key `furniture-nightly` | present in Neon and the env file; the key still works |
| `db-init`, `seed-admin` for `--admin-email` with a generated password, the platform owner (`--owner-email`, else `OWNER_EMAIL` in the env file, else the default in `scripts/lib/companies.ts`) as superuser admin (listed only to superusers) (generated `OWNER_PASSWORD` in the env file; an existing account keeps its password), demo quotes for `--preview` | init markers, an active admin, an active superuser admin for the owner, quotes named `Demo: …` |
| Worker deployed with all secrets (`DATABASE_URL` = `worker_api`, `AUTH_JWK`, `DATA_API_URL`, `BREVO_API_KEY`/`MAIL_FROM`/`MAIL_FROM_NAME` when the env file has them, with cron also `STORAGE_*`, `NEON_API_KEY`, `NEON_PROJECT_ID`); cron trigger only with cron | the Worker has the names and the env file's fingerprint of the uploaded values matches |
| project key `furniture-release`; GitHub repository secrets `NEON_DB_URL_<SLUG>` (owner URL) and `NEON_API_KEY_<SLUG>` (that key, for `data-api refresh-schema` after a migration) | key works; secrets exist and match the fingerprint |
| entry in `companies.json` | equal to the expected entry; commit it |

`<SLUG>` is the slug in upper case with `-` → `_` (`furniture-dev` → `NEON_DB_URL_FURNITURE_DEV`). The project keys reach only that project but can change anything inside it.

- `--no-cron` (the dev company): no cron trigger, no bucket, credential or nightly key. Free accounts have 5 cron triggers; keep them for real companies. Without `--cron`/`--no-cron` a registered company keeps its registry value.
- The env file `.env.<slug>.local` (mode 600, git-ignored by `*.local`) is written after every step. It holds `NEON_PROJECT_ID`, `DATABASE_URL` (owner), `DATA_API_URL`, `AUTH_JWK`, `WORKER_DATABASE_URL`, `RELEASE_NEON_API_KEY`, `ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD`, with cron the `STORAGE_*` and `NEON_API_KEY` values, and two fingerprints. The operator scripts read it directly: `npx tsx --env-file=.env.<slug>.local scripts/db-init.ts`. Deleting a value re-issues it on the next run (a new password, key or JWK; a new `AUTH_JWK` needs a new `kid`, see above).
- The initial admin password is printed once, when the account is created. After any step ran, the script signs in as that admin, reads the profile through the Data API and signs out.
- Secrets never go through argv or logs: neonctl output is captured, `gh secret set` reads stdin, Worker secrets go through a temporary `--secrets-file`.
- `companies.json` holds non-secret facts only. The entries in this repository are examples. An entry with `renamePending: true` is left alone by the script and by releases.

## Releases

With the repository variable `DEPLOY_ENABLED` set to `true`, `.github/workflows/release.yml` ships every merge to `main` to every company in `companies.json`, and gives every pull request a preview on the dev company.

### On a merge to `main` (and on `workflow_dispatch`)

1. **build**: `npm ci`, `oxlint`, unit tests, `VITE_BACKEND=neon npm run build`, `wrangler deploy --dry-run`; uploads `dist/` as the artifact every later job deploys. `release.ts plan` splits the registry: preview companies (`furniture-dev`) form the canary, the rest the company matrix, and `renamePending` companies are skipped.
2. **dev**: `release.ts migrate` → `deploy` → `smoke` for `furniture-dev`. A failure here ends the run before any company.
3. **companies** (matrix, `fail-fast: false`, 3 at a time): the same three steps per company. A failed migration skips that company's deploy, so it keeps its previous code and schema; the others continue; the run ends red and GitHub mails the owner.

- `migrate` runs `db:migrate` with the company's owner URL; the project-scoped key refreshes the Data API schema afterwards. The job summary lists each company's latest migration.
- `deploy` runs `wrangler deploy --name <workerName ?? slug>` with the company's cron setting. It uploads code only: Worker secrets stay as `company:create` set them.
- `smoke` waits until `GET /api/config` returns the registry's `dataApiUrl` and `/api/auth/jwks` serves a key.
- Runs share the concurrency group `release` and never cancel each other, so two runs never migrate one database at once.
- A migration must work with the previous code for the seconds between migrate and deploy: add first, remove in a later merge. Code rollback: `npx wrangler rollback --name <worker>`; the schema is forward-only.

### Retrying a failed company

Fix the cause, then either:
- GitHub → Actions → Release → **Run workflow** → `only` = the slug (empty = every company). `db:migrate` is idempotent; finished migrations are not repeated.
- From the laptop: `npm run release -- --only <slug>` (below).

### From the laptop

```bash
npm run release -- --dry-run                 # pending migrations and live check per company; changes nothing
npm run release -- [--only <slug>] [--skip-build]
```

It does what the workflow does, one company after the other (dev first; a dev failure stops the run), with `DATABASE_URL` and `RELEASE_NEON_API_KEY` from `.env.<slug>.local` and the operator's `wrangler login`. It builds `dist/` with `VITE_BACKEND=neon` unless `--skip-build` is given, and exits non-zero when any company failed.

### Previews

Every pull request runs **build** and **preview**: `wrangler versions upload --name furniture-dev --preview-alias pr-<n>` (a version, not a deployment) → `https://pr-<n>-furniture-dev.<workersSubdomain>.workers.dev`, printed in the job summary. Previews use the dev company's secrets and database, never a company's. The PR's migrations are **not** applied to dev (they would outlive an abandoned PR); test them on the local plain stack. Pull requests without secrets (forks, Dependabot) build without a preview.

### Secrets (GitHub → repository → Settings → Secrets and variables → Actions → Repository secrets)

| Secret | Value | Written by |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | API token, see below | owner, once |
| `CLOUDFLARE_ACCOUNT_ID` | the account id | owner, once |
| `NEON_DB_URL_<SLUG>` | the company's owner connection string | `company:create` |
| `NEON_API_KEY_<SLUG>` | project-scoped key `furniture-release` | `company:create` |

Secrets reach only the migrate (Neon) and deploy (Cloudflare) steps, never `npm ci` or the build. Actions are pinned by commit SHA; the workflow token has `contents: read` only.

Owner steps, once:
1. Cloudflare dashboard → profile icon → **My Profile** → **API Tokens** → **Create Token** → template **Edit Cloudflare Workers** → **Use template**.
2. **Account Resources**: Include → the account that holds the Workers (only that one). **Zone Resources**: All zones from that account (the app uses no zones; the template needs a value). Leave Client IP filtering and TTL empty → **Continue to summary** → **Create Token** → copy the token (shown once).
3. Account id: Workers & Pages → Overview → **Account ID** in the right column (or `npx wrangler whoami`).
4. GitHub `<owner>/<repo>` → Settings → Secrets and variables → Actions → **New repository secret**: `CLOUDFLARE_API_TOKEN` = the token, then `CLOUDFLARE_ACCOUNT_ID` = the id. Or: `gh secret set CLOUDFLARE_API_TOKEN -R <owner>/<repo>` (paste at the prompt) and the same for `CLOUDFLARE_ACCOUNT_ID`.
5. Check: GitHub → Actions → Release → **Run workflow** with `only` = `furniture-dev`; the run is green and the summary shows `furniture-dev: released`.

The template grants Workers Scripts Edit (deploy, versions upload), Account Settings Read and a few read/edit rights on other Workers products (KV, R2, Pages, routes). Rotate the token on any doubt: create a new one, update the secret, delete the old one.
