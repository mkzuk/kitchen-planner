import { loadEnv } from 'vite'
import { configDefaults, defineConfig } from 'vitest/config'
import { backendAlias } from './vite.config.ts'

const neon = process.env.TEST_BACKEND === 'neon'
const plain = process.env.TEST_BACKEND === 'plain' || neon
const LOCAL_PLAIN_ONLY = ['tests/db/migrate.test.ts', 'tests/db/copyToNeon.test.ts', 'tests/db/restoreFreshDatabase.test.ts']
const WORKER_ONLY = ['tests/db/workerAuth.test.ts', 'tests/db/workerNightly.test.ts', 'tests/db/workerPasswordReset.test.ts']
const NEON_ENV = ['PLAIN_DB_URL', 'PLAIN_WORKER_DB_URL', 'PLAIN_REST_URL', 'PLAIN_JWK']

const missing = NEON_ENV.filter((name) => !process.env[name])
if (neon && missing.length) throw new Error(`TEST_BACKEND=neon needs ${missing.join(', ')} (see docs/neon-setup.md)`)

export default defineConfig(({ mode }) => ({
  resolve: { alias: { '#backend': backendAlias('supabase') } },
  test: {
    environment: 'node',
    include: ['tests/db/**/*.test.ts'],
    exclude: [...configDefaults.exclude, ...(plain ? [] : WORKER_ONLY), ...(process.env.TEST_BACKEND === 'plain' ? [] : LOCAL_PLAIN_ONLY)],
    fileParallelism: false,
    setupFiles: ['tests/db/setup.ts'],
    // Lets src/lib/supabase.ts import; any request through it fails, so tests must use the helpers.
    env: plain ? { VITE_SUPABASE_URL: 'http://plain-backend-use-helpers.invalid', VITE_SUPABASE_ANON_KEY: 'plain-backend-use-helpers' } : loadEnv(mode, process.cwd(), ''),
  },
}))
