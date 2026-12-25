import { initDatabase } from '../src/lib/initDatabase.ts'
import { missingEnv, openTarget } from './lib/target.ts'

const missing = missingEnv()
if (missing.length > 0) {
  console.error(`Brak zmiennych w .env: ${missing.join(', ')}`)
  process.exit(1)
}

const target = openTarget()
console.log(`Cel: ${target.label}`)
try {
  const r = await initDatabase(target.db)
  console.log(
    `Init: ustawienia ${r.settingsCreated ? 'utworzono' : 'bez zmian'}, uprawnienia +${r.permissionsAdded}, katalog startowy ${r.catalogueSeeded ? 'wstawiono' : 'już był'}, blaty ${r.worktopsSeeded ? 'wstawiono' : 'już były'}, szuflady ${r.drawersSeeded ? 'wstawiono' : 'już były'}, szafki ${r.cabinetsSeeded ? 'wstawiono' : 'już były'}`,
  )
} catch (error) {
  console.error('Init bazy nie powiódł się:', error)
  process.exitCode = 1
} finally {
  await target.close()
}
