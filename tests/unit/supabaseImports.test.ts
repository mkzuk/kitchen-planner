import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { expect, test } from 'vitest'

const SRC = join(__dirname, '../../src')
const CLIENT = join(SRC, 'lib/supabase')

const ALLOWED = new Set([
  'lib/supabase.ts',
  'lib/db.ts',
  'auth/supabaseBackend.ts',
  'backend/supabase.ts',
  'backend/worker.ts',
  // Script helpers that receive a service-role client from scripts/.
  'lib/seedAdmin.ts',
  'lib/initDatabase.ts',
])

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

function importsSupabase(code: string, file: string): boolean {
  const specifiers = [...code.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*(['"`])([^'"`$]+)\1/g)].map((m) => m[2])
  return specifiers.some(
    (s) => s.startsWith('@supabase/') || (s.startsWith('.') && resolve(dirname(file), s).replace(/\.tsx?$/, '') === CLIENT),
  )
}

test('only the data and auth adapters import supabase', () => {
  const offenders = sourceFiles(SRC)
    .filter((file) => importsSupabase(readFileSync(file, 'utf8'), file))
    .map((file) => relative(SRC, file).split('\\').join('/'))
    .filter((file) => !ALLOWED.has(file))
  expect(offenders).toEqual([])
})

test('the guard recognises direct imports', () => {
  const file = join(SRC, 'admin/quotes/api.ts')
  const hits = (code: string) => importsSupabase(code, file)
  expect(hits("import { supabase } from '../../lib/supabase'")).toBe(true)
  expect(hits("import { supabase } from '../../lib/supabase.ts'")).toBe(true)
  expect(hits("import type { Session } from '@supabase/supabase-js'")).toBe(true)
  expect(hits("const m = await import('../../lib/supabase')")).toBe(true)
  expect(hits("const m = await import(`../../lib/supabase.ts`)")).toBe(true)
  expect(hits("export { supabase } from \"../../lib/supabase\"")).toBe(true)
  expect(hits("import { db } from '../../lib/db'")).toBe(false)
  expect(hits("import { x } from './supabase'")).toBe(false)
  expect(importsSupabase("import { supabase } from './supabase'", join(SRC, 'lib/db.ts'))).toBe(true)
})

function runtimeImports(file: string): string[] {
  const code = readFileSync(file, 'utf8').replace(/^\s*(?:import|export)\s+type\b[^;]*?from\s*(['"])[^'"]+\1/gm, '')
  return [...code.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*(['"`])([^'"`$]+)\1/g)].map((m) => m[2])
}

function resolveSource(from: string, specifier: string): string | null {
  if (specifier === '#backend') return join(SRC, 'backend/worker.ts')
  if (!specifier.startsWith('.')) return null
  const base = resolve(dirname(from), specifier)
  return [base, `${base}.ts`, `${base}.tsx`].find((path) => /\.tsx?$/.test(path) && existsSync(path)) ?? null
}

test('the neon build reaches no supabase-js', () => {
  const seen = new Set<string>()
  const queue = [join(SRC, 'main.tsx')]
  const offenders: string[] = []
  while (queue.length) {
    const file = queue.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    for (const specifier of runtimeImports(file)) {
      if (specifier === '@supabase/supabase-js') offenders.push(relative(SRC, file))
      const next = resolveSource(file, specifier)
      if (next) queue.push(next)
    }
  }
  expect(seen.has(join(SRC, 'lib/token.ts'))).toBe(true)
  expect(seen.has(join(SRC, 'lib/supabase.ts'))).toBe(false)
  expect(offenders).toEqual([])
})
