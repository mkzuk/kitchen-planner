import { neon } from '@neondatabase/serverless'
import pg from 'pg'

export type Row = Record<string, unknown>
export type Statement = { text: string; params?: unknown[] }

export interface Sql {
  query<R extends Row = Row>(text: string, params?: unknown[]): Promise<R[]>
  transaction(statements: Statement[]): Promise<Row[][]>
}

export type OpenSql = (url: string) => Sql

function neonSql(url: string): Sql {
  const sql = neon(url)
  return {
    query: async <R extends Row>(text: string, params: unknown[] = []) => (await sql.query(text, params)) as R[],
    transaction: async (statements) => (await sql.transaction(statements.map((s) => sql.query(s.text, s.params ?? [])))) as Row[][],
  }
}

// One client per call: Workers cannot reuse a TCP socket across requests.
function pgSql(url: string): Sql {
  async function withClient<T>(run: (client: pg.Client) => Promise<T>): Promise<T> {
    const client = new pg.Client({ connectionString: url })
    await client.connect()
    try {
      return await run(client)
    } finally {
      await client.end()
    }
  }
  return {
    query: <R extends Row>(text: string, params: unknown[] = []) => withClient(async (c) => (await c.query<R>(text, params)).rows),
    transaction: (statements) =>
      withClient(async (c) => {
        await c.query('begin')
        try {
          const results: Row[][] = []
          for (const s of statements) results.push((await c.query(s.text, s.params ?? [])).rows)
          await c.query('commit')
          return results
        } catch (error) {
          await c.query('rollback')
          throw error
        }
      }),
  }
}

export const openSql: OpenSql = (url) => (new URL(url).hostname.endsWith('.neon.tech') ? neonSql(url) : pgSql(url))
