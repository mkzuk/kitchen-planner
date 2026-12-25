import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'

const BACKENDS = { supabase: 'src/backend/supabase.ts', neon: 'src/backend/worker.ts' }
const WORKER_DEV = 'http://localhost:8787'

export function backendAlias(name: string | undefined): string {
  const key = name || 'supabase'
  if (!Object.hasOwn(BACKENDS, key)) throw new Error(`VITE_BACKEND must be one of ${Object.keys(BACKENDS).join(', ')}, got "${key}"`)
  return fileURLToPath(new URL(BACKENDS[key as keyof typeof BACKENDS], import.meta.url))
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '#backend': backendAlias(loadEnv(mode, process.cwd(), '').VITE_BACKEND) } },
  server: {
    proxy: {
      '/api': {
        target: WORKER_DEV,
        changeOrigin: true,
        configure: (proxy) => {
          // The Worker's CSRF check wants Origin to equal its own origin; keep it failing for foreign origins.
          proxy.on('proxyReq', (proxyReq, req) => {
            if (req.headers.origin === `http://${req.headers.host}`) proxyReq.setHeader('Origin', WORKER_DEV)
          })
        },
      },
    },
  },
}))
