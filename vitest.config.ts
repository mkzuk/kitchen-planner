import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { backendAlias } from './vite.config.ts'

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '#backend': backendAlias('supabase') } },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/unit/setup.ts'],
  },
})
