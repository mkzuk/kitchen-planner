export const NEON_API = 'https://console.neon.tech/api/v2'

export type Branch = { id: string; name: string; default?: boolean; protected?: boolean }

export type NeonApiOptions = { fetchImpl?: typeof fetch; retryDelayMs?: number }

const LOCKED_RETRIES = 5

export class NeonApiError extends Error {
  readonly status: number
  readonly code: string | undefined
  constructor(status: number, code: string | undefined, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function neonApi(apiKey: string, projectId: string, { fetchImpl = fetch, retryDelayMs = 2000 }: NeonApiOptions = {}) {
  const branches = `${NEON_API}/projects/${encodeURIComponent(projectId)}/branches`

  async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const response = await fetchImpl(url, {
        method,
        headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      // 423: another operation on the project (e.g. the branch just created) is still running.
      if (response.status === 423 && attempt < LOCKED_RETRIES) {
        await response.body?.cancel()
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs))
        continue
      }
      const payload = (await response.json().catch(() => null)) as { code?: string; message?: string } | null
      if (!response.ok) throw new NeonApiError(response.status, payload?.code, `Neon API ${method} ${url}: ${response.status} ${payload?.message ?? ''}`)
      return payload as T
    }
  }

  return {
    listBranches: async () => (await call<{ branches: Branch[] }>('GET', branches)).branches,
    createBranch: async (name: string) => (await call<{ branch: Branch }>('POST', branches, { branch: { name } })).branch,
    deleteBranch: async (id: string) => {
      await call('DELETE', `${branches}/${encodeURIComponent(id)}`)
    },
  }
}
