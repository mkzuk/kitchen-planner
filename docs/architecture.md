# Architecture and hosting

One codebase serves several workshops. Each company gets its own Cloudflare Worker, its own Neon project (Postgres) and its own accounts; nothing is shared between their databases.

```mermaid
flowchart LR
  B[Browser<br/>React SPA] -->|static files| W[Cloudflare Worker<br/>one per company]
  B -->|/api/auth, /api/data, /api/backups| W
  W -->|sign-in, sessions| P[(Neon Postgres<br/>RLS)]
  W -->|proxied queries + JWT| D[Neon Data API<br/>PostgREST]
  D --> P
  W -->|nightly export| S[(Object storage)]
```

| Part | Role |
|---|---|
| `src/` | React app. `src/backend/` holds two interchangeable backends picked at build time by `VITE_BACKEND` (`supabase` or `neon`) |
| `worker/` | Sign-in, sessions, password reset, account management, the data proxy, backups and the nightly job |
| `supabase/migrations/` | The whole schema: tables, RLS policies and the RPCs that hold the write rules |
| `db/bootstrap/` | What plain Postgres or Neon needs before the migrations: roles, helper functions and the `auth` schema |
| `scripts/` | Operator tools: migrate, release, create a company, restore a backup |

## Where the rules live

Access is decided in the database, not in the UI. The menu hides what a user may not open, but Postgres refuses the query either way.

- `public.profiles.rola` is `admin`, `stolarz` (carpenter) or `klient` (client). An empty role means no access, and that is what a new account gets.
- Admins see everything. A carpenter sees what their effective permissions allow (`my_permissions()`), enforced in RLS and in the RPCs.
- Writes that must stay consistent go through `security definer` RPCs with `search_path = ''`, for example `save_quote`.
- There is no public sign-up. Only the service role or an admin creates accounts.

## Tokens

The Worker signs short-lived ES256 tokens and publishes the public key at `/api/auth/jwks`; the Data API validates them against it. The session itself is a cookie held by the Worker. Repeated failed sign-ins lock the e-mail for a while.

## Environments

| | Local | Production |
|---|---|---|
| Frontend | `npm run dev` | static assets of the company's Worker |
| Worker | `npx wrangler dev` | `https://<slug>.<workersSubdomain>.workers.dev` |
| Database | `docker compose` (Postgres, PostgREST, S3 gateway) | one Neon project per company |

`companies.json` is the registry of companies. The entries in this repository are examples.

## Deploying changes

`.github/workflows/release.yml` builds and tests every push. With deploys switched on it then releases to the dev company first and, only if that passes, to the others: migrate, deploy, smoke test. A company whose migration fails keeps its previous code. Details: [neon-setup.md](neon-setup.md#releases). Never edit a migration that has already been applied; add a new one.

## Gotcha: table privileges

New tables get no default privileges, not even for `service_role`, so every migration that adds a table must grant them explicitly. A missing grant can pass on a local stack that grants by default and fail in production with `42501 permission denied`.
