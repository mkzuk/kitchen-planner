import { expect, test } from 'vitest'
import { labelOf, restoredMessage } from '../../src/admin/trash/model/kinds'

test('restoredMessage names the item and what came with it', () => {
  expect(restoredMessage([{ kind: 'quote', name: 'Kuchnia Nowak' }])).toBe('Przywrócono projekt „Kuchnia Nowak”')
  expect(restoredMessage([{ kind: 'quote', name: 'Kuchnia Nowak' }, { kind: 'client', name: 'Jan Nowak' }, { kind: 'accessory', name: 'Zawias' }]))
    .toBe('Przywrócono projekt „Kuchnia Nowak” oraz: klient „Jan Nowak”, akcesorium „Zawias”')
})

test('labelOf returns the Polish kind label', () => {
  expect(labelOf('profile')).toBe('Konto')
  expect(restoredMessage([{ kind: 'profile', name: 'a@x.pl' }])).toBe('Przywrócono konto „a@x.pl”')
  expect(labelOf('front_finish')).toBe('Wykończenie frontu')
  expect(labelOf('service')).toBe('Usługa')
  expect(restoredMessage([{ kind: 'service', name: 'Frezowanie kratki' }])).toBe('Przywrócono usługa „Frezowanie kratki”')
})
