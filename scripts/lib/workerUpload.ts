import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

export type UploadOptions = {
  cron: boolean
  secrets?: Record<string, string>
  // Uploads a version under this alias instead of deploying it.
  previewAlias?: string
  previewUrls?: boolean
}

export function wranglerConfig({ cron, previewUrls }: Pick<UploadOptions, 'cron' | 'previewUrls'>): Record<string, unknown> {
  const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8')) as Record<string, unknown> & { assets: Record<string, unknown> }
  delete config.$schema
  return {
    ...config,
    main: resolve(config.main as string),
    assets: { ...config.assets, directory: resolve(config.assets.directory as string) },
    triggers: cron ? config.triggers : { crons: [] },
    ...(previewUrls === undefined ? {} : { preview_urls: previewUrls }),
  }
}

export function wranglerArgs(worker: string, configPath: string, { previewAlias, secretsPath }: { previewAlias?: string; secretsPath?: string }): string[] {
  const command = previewAlias ? ['versions', 'upload', '--preview-alias', previewAlias] : ['deploy']
  return ['wrangler', ...command, '--config', configPath, '--name', worker, ...(secretsPath ? ['--secrets-file', secretsPath] : [])]
}

// Deploys (or uploads a preview of) the current dist/ to a Worker; the config file and secrets live in a temp dir.
export function uploadWorker(worker: string, options: UploadOptions): void {
  if (!existsSync('dist/index.html')) throw new Error('dist/ has no build; run VITE_BACKEND=neon npm run build first')
  const dir = mkdtempSync(join(tmpdir(), 'furniture-deploy-'))
  try {
    const config = join(dir, 'wrangler.json')
    writeFileSync(config, JSON.stringify(wranglerConfig(options)))
    let secretsPath: string | undefined
    if (options.secrets) {
      secretsPath = join(dir, 'secrets.json')
      writeFileSync(secretsPath, JSON.stringify(options.secrets), { mode: 0o600 })
    }
    const result = spawnSync('npx', wranglerArgs(worker, config, { previewAlias: options.previewAlias, secretsPath }), { stdio: 'inherit' })
    if (result.status !== 0) throw new Error(`wrangler ${options.previewAlias ? 'versions upload' : 'deploy'} --name ${worker} failed`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
