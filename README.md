# Kitchen Planner

A quoting and production-planning app for custom furniture workshops. A carpenter lays out a kitchen from a cabinet dictionary, and the app works out the panels, edge banding, hardware and price, prints the client offer and schedules the work in the shop.

The user interface is in Polish, because its users are Polish workshops.

> This is a cleaned snapshot of a private repository, published as a code sample. Company names, prices and project ids are made up, and the commit history is not included.

![Room plan and 3D view of a kitchen](docs/images/room.png)

![Cost summary: panels, backs, fronts, accessories, plinth and worktop](docs/images/summary.png)

## What it does

- **Quotes**: cabinets on a room plan with a 3D preview, materials per project, cabinet group or single part, a cut list, price history and a printable offer.
- **Production**: stages planned from workshop norms (minutes per panel, metres of banding per hour), a Gantt chart, a calendar and days off.
- **Administration**: roles and per-user permissions, dictionaries with prices over time, a trash with restore, in-app backups.

## Architecture

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, three.js |
| API | Cloudflare Worker: sign-in, sessions, data proxy, backups, nightly job |
| Database | Postgres with row-level security, served through PostgREST (Neon Data API or Supabase) |
| Delivery | GitHub Actions, one Worker and one database per company |

Design choices worth a look:

- **Permissions live in Postgres.** RLS and `security definer` RPCs decide what a user may read or write; the UI only mirrors them. See `supabase/migrations/` and `tests/db/`.
- **One database per company**, created by a script that can be re-run after a failure ([`scripts/create-company.ts`](scripts/create-company.ts)).
- **Canary releases.** The pipeline migrates, deploys and smoke-tests a dev company first, then the others. A failed migration leaves that company on its previous code ([`release.yml`](.github/workflows/release.yml)).
- **Backups with a tested restore**, plus a nightly database branch ([docs/backup-restore.md](docs/backup-restore.md)).

More in [docs/architecture.md](docs/architecture.md) and [docs/neon-setup.md](docs/neon-setup.md).

## Run it locally

You need Node 22 and Docker.

```bash
npm install
npm run db:plain:reset      # Postgres, PostgREST and an S3 gateway in Docker, with all migrations

# Worker settings: the local-only signing key from db/local goes into .dev.vars on one line
JWK=$(node -p "JSON.stringify(JSON.parse(fs.readFileSync('db/local/dev-jwk.json')))")
sed "s|^AUTH_JWK=.*|AUTH_JWK=$JWK|" .dev.vars.example > .dev.vars

# Default settings and an admin account
export DATA_API_URL=http://127.0.0.1:55433 AUTH_JWK="$JWK"
export DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55432/postgres
export ADMIN_EMAIL=demo@example.com ADMIN_PASSWORD=demo-password-1
npx tsx scripts/db-init.ts
npx tsx scripts/seed-admin.ts

VITE_BACKEND=neon npm run build
npx wrangler dev                    # the API, on port 8787
VITE_BACKEND=neon npm run dev       # in a second terminal: http://localhost:5173
```

Sign in with the admin e-mail and password above. `npm run db:plain:down` removes the containers and their data.

## Tests

```bash
npm test                    # about 1,100 unit and screen tests, no database needed
npm run test:db:plain       # about 450 tests of the schema, RLS and Worker on the Docker stack (run db-init first)
npm run lint
```
