import { parseArgs } from 'node:util'
import { mailConfigured, resetMail, sendMail } from '../worker/mail.ts'

const { values } = parseArgs({ options: { to: { type: 'string' }, 'env-file': { type: 'string' } } })
if (values['env-file']) process.loadEnvFile(values['env-file'])
if (!values.to) {
  console.error('Usage: npm run mail:test -- --to <email> [--env-file .env.<slug>.local]')
  process.exit(2)
}
const config = { BREVO_API_KEY: process.env.BREVO_API_KEY, MAIL_FROM: process.env.MAIL_FROM, MAIL_FROM_NAME: process.env.MAIL_FROM_NAME }
if (!mailConfigured(config)) {
  console.error('BREVO_API_KEY and MAIL_FROM must be set')
  process.exit(2)
}

try {
  const { status, messageId } = await sendMail(config, resetMail(values.to, 'https://example.invalid/haslo/nowe?token=test'), fetch)
  console.log(`HTTP ${status}, messageId ${messageId ?? '(none)'}`)
} catch (error) {
  console.error(error instanceof Error ? error.message : 'sending failed')
  process.exit(1)
}
