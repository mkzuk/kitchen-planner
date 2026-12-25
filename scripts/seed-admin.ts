import { parseExtraAdmins, type AdminCredentials } from '../src/lib/parseExtraAdmins.ts'
import { seedAdmin } from '../src/lib/seedAdmin.ts'
import { missingEnv, openTarget } from './lib/target.ts'

const missing = missingEnv(process.env, ['ADMIN_EMAIL', 'ADMIN_PASSWORD'])
if (missing.length > 0) {
  console.error(`Brak zmiennych w .env: ${missing.join(', ')}`)
  process.exit(1)
}

let extraAdmins: AdminCredentials[]
try {
  extraAdmins = parseExtraAdmins(process.env.EXTRA_ADMINS)
} catch (error) {
  console.error((error as Error).message)
  process.exit(1)
}
const admins = [{ email: process.env.ADMIN_EMAIL!, password: process.env.ADMIN_PASSWORD! }, ...extraAdmins]

const target = openTarget()
console.log(`Cel: ${target.label}`)
try {
  for (const { email, password } of admins) {
    try {
      const { created } = await seedAdmin(target, email, password)
      console.log(`Admin gotowy: ${email} (${created ? 'utworzono' : 'już istniał'})`)
    } catch (error) {
      console.error(`Nie udało się utworzyć admina ${email}:`, error)
      process.exitCode = 1
      break
    }
  }
} finally {
  await target.close()
}
