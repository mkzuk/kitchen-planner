export type EnvValues = Record<string, string>

export function parseEnv(text: string): EnvValues {
  const values: EnvValues = {}
  for (const line of text.split('\n')) {
    const match = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line)
    if (!match) continue
    const raw = match[2]
    values[match[1]] = /^'.*'$|^".*"$/.test(raw) ? raw.slice(1, -1) : raw
  }
  return values
}

// Single quotes keep JSON (AUTH_JWK) and URLs literal for `node --env-file` and dotenv.
export function formatEnv(values: EnvValues): string {
  return Object.entries(values)
    .map(([key, value]) => {
      if (value.includes("'") || value.includes('\n')) throw new Error(`${key}: value cannot be written to an env file`)
      return `${key}='${value}'`
    })
    .join('\n')
    .concat('\n')
}
