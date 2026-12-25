import { spawnSync } from 'node:child_process'
import { LOCAL_PLAIN_DB_URL, LOCAL_PLAIN_REST_URL, plainKeys } from '../tests/db/plainBackend.ts'
import { migrate } from './migrate.ts'

function compose(args: string[]): void {
  const result = spawnSync('docker', ['compose', ...args], { stdio: 'inherit' })
  if (result.status !== 0) throw new Error(`docker compose ${args[0]} failed`)
}

async function waitForRest(): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt++) {
    const response = await fetch(`${LOCAL_PLAIN_REST_URL}/furniture_settings?limit=0`, { headers: { Authorization: `Bearer ${plainKeys.service}` } }).catch(() => null)
    if (response?.ok) return
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`PostgREST at ${LOCAL_PLAIN_REST_URL} did not serve the migrated schema`)
}

async function up(): Promise<void> {
  compose(['up', '-d', '--wait'])
  await migrate(LOCAL_PLAIN_DB_URL)
  await waitForRest()
  console.log(`Plain Postgres ready: PostgREST ${LOCAL_PLAIN_REST_URL}`)
}

const command = process.argv[2]
if (command === 'up') await up()
else if (command === 'reset') {
  compose(['down', '-v'])
  await up()
} else if (command === 'down') compose(['down', '-v'])
else {
  console.error('Usage: tsx scripts/plain-db.ts up|reset|down')
  process.exit(1)
}
