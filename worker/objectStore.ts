import { AwsClient } from 'aws4fetch'

export type StorageConfig = { endpoint: string; bucket: string; keyId: string; secret: string }

export interface ObjectStore {
  put(key: string, body: ReadableStream | Uint8Array<ArrayBuffer>, length: number, contentType: string): Promise<void>
  get(key: string): Promise<Response | null>
  head(key: string, bytes: number): Promise<Uint8Array>
  delete(keys: string[]): Promise<void>
}

const regionOf = (endpoint: string) => /\.([a-z]{2}-[a-z]+-\d+)\./.exec(new URL(endpoint).hostname)?.[1] ?? 'us-east-1'

async function failure(action: string, key: string, response: Response) {
  return new Error(`object store ${action} ${key}: ${response.status} ${(await response.text()).slice(0, 300)}`)
}

// Path-style S3 with UNSIGNED-PAYLOAD, so a multi-MB body is never hashed in the Worker.
export function objectStore(config: StorageConfig, fetchImpl: typeof fetch = fetch): ObjectStore {
  const aws = new AwsClient({ accessKeyId: config.keyId, secretAccessKey: config.secret, service: 's3', region: regionOf(config.endpoint) })
  const base = `${config.endpoint.replace(/\/+$/, '')}/${encodeURIComponent(config.bucket)}`
  const objectUrl = (key: string) => `${base}/${key.split('/').map(encodeURIComponent).join('/')}`

  async function send(url: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers)
    headers.set('x-amz-content-sha256', 'UNSIGNED-PAYLOAD')
    // duplex: required by Node's fetch for a stream body, ignored by Workers.
    return fetchImpl(await aws.sign(url, { ...init, headers, duplex: 'half' } as RequestInit))
  }

  return {
    async put(key, body, length, contentType) {
      const response = await send(objectUrl(key), { method: 'PUT', body, headers: { 'Content-Type': contentType, 'Content-Length': String(length) } })
      if (!response.ok) throw await failure('PUT', key, response)
      await response.body?.cancel()
    },
    async get(key) {
      const response = await send(objectUrl(key))
      if (response.status === 404) {
        await response.body?.cancel()
        return null
      }
      if (!response.ok) throw await failure('GET', key, response)
      return response
    },
    async head(key, bytes) {
      const response = await send(objectUrl(key), { headers: { Range: `bytes=0-${bytes - 1}` } })
      if (!response.ok) throw await failure('GET', key, response)
      return new Uint8Array(await response.arrayBuffer())
    },
    async delete(keys) {
      for (const key of keys) {
        const response = await send(objectUrl(key), { method: 'DELETE' })
        if (!response.ok && response.status !== 404) throw await failure('DELETE', key, response)
        await response.body?.cancel()
      }
    },
  }
}
