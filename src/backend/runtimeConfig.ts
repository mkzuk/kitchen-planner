export type RuntimeConfig = { dataApiUrl: string; passwordReset: boolean }

let pending: Promise<RuntimeConfig> | null = null

async function fetchConfig(): Promise<RuntimeConfig> {
  const response = await fetch('/api/config', { credentials: 'same-origin' })
  const body: unknown = await response.json().catch(() => null)
  const config = response.ok && body && typeof body === 'object' ? (body as Partial<RuntimeConfig>) : {}
  const { dataApiUrl } = config
  if (typeof dataApiUrl !== 'string' || !dataApiUrl) throw new Error(`/api/config failed: ${response.status}`)
  return { dataApiUrl: dataApiUrl.replace(/\/+$/, ''), passwordReset: config.passwordReset === true }
}

export function runtimeConfig(): Promise<RuntimeConfig> {
  pending ??= fetchConfig().catch((error: unknown) => {
    pending = null
    throw error
  })
  return pending
}
