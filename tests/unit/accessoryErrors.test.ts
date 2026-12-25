import { expect, test } from 'vitest'
import { accessoryErrorMessage } from '../../src/admin/accessories/errors'

test('accessoryErrorMessage maps database errors', () => {
  expect(accessoryErrorMessage({ code: '23505' })).toBe('Akcesorium o tej nazwie już istnieje')
  expect(accessoryErrorMessage({ code: '23503' })).toBe('To akcesorium jest używane — możesz je tylko wycofać.')
  expect(accessoryErrorMessage({ code: '23514', message: 'accessory type cannot change while cabinets use it' })).toBe(
    'Nie można zmienić typu akcesorium, które jest już w szafkach.',
  )
  expect(accessoryErrorMessage({ code: '23514', message: 'new row violates check constraint "accessories_price_check"' })).toBe(
    'Nie udało się zapisać zmian. Spróbuj ponownie.',
  )
  expect(accessoryErrorMessage({ code: 'XX' })).toBe('Nie udało się zapisać zmian. Spróbuj ponownie.')
  expect(accessoryErrorMessage(null)).toBe('Nie udało się zapisać zmian. Spróbuj ponownie.')
})
