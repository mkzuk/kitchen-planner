import PricedDictionary, { type Minutes, type PricedDictionaryApi } from '../dictionary/PricedDictionary'
import { getFurnitureSettings } from '../plates/api'
import { createAccessory, deleteAccessory, listAccessories, updateAccessory } from './api'
import { listAccessoryTypes } from './types'

const api: PricedDictionaryApi = {
  list: listAccessories,
  create: createAccessory,
  update: updateAccessory,
  remove: deleteAccessory,
}

const ASSEMBLY_MINUTES: Minutes = { key: 'assembly_minutes', label: 'Czas montażu (min)', name: 'Czas montażu', max: 600, summary: (m) => `montaż ${m} min` }

const defaultVat = async () => (await getFurnitureSettings()).vat_accessories

export default function AccessoriesPage() {
  return (
    <PricedDictionary
      title="Słownik akcesoriów"
      addLabel="Dodaj akcesorium"
      nameLabel="Nazwa"
      priceColumn="Cena brutto"
      priceLabel="Cena netto (zł)"
      emptyText="Brak akcesoriów"
      loadErrorText="Nie udało się wczytać akcesoriów. Spróbuj ponownie."
      defaultVat={defaultVat}
      api={api}
      priceKind="accessories"
      types={listAccessoryTypes}
      minutes={ASSEMBLY_MINUTES}
      pageSizeKey="accessories.pageSize"
    />
  )
}
