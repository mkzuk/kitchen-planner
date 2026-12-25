import PricedDictionary, { type Flag, type PricedDictionaryApi } from '../dictionary/PricedDictionary'
import { PLATE_KINDS } from './sheet'
import { createPlateCategory, deletePlateCategory, getFurnitureSettings, listPlateCategories, updatePlateCategory } from './api'

const api: PricedDictionaryApi = {
  list: listPlateCategories,
  create: createPlateCategory,
  update: updatePlateCategory,
  remove: deletePlateCategory,
}

const FRONT_FLAGS: Flag[] = [
  { key: 'needs_lacquer', label: 'Wymaga lakierowania', badge: 'lakierowanie', when: { key: 'kind', value: 'front' } },
  { key: 'no_banding', label: 'Szkło / lustro (na wymiar, bez cięcia i okleiny)', badge: 'szkło / lustro na wymiar', when: { key: 'kind', value: 'front' } },
]

const defaultPlateVat = async () => (await getFurnitureSettings()).vat_plates

export default function PlateCategories({ defaultVat = defaultPlateVat }: { defaultVat?: () => Promise<number> }) {
  return (
    <PricedDictionary
      title="Kategorie płyt"
      addLabel="Dodaj płytę"
      nameLabel="Typ"
      priceColumn="Cena brutto / m²"
      priceLabel="Cena netto za m² (zł)"
      emptyText="Brak kategorii płyt"
      loadErrorText="Nie udało się wczytać kategorii płyt. Spróbuj ponownie."
      defaultVat={defaultVat}
      api={api}
      priceKind="plates"
      headingLevel={2}
      sheet
      choice={{ key: 'kind', label: 'Rodzaj', options: PLATE_KINDS }}
      flags={FRONT_FLAGS}
    />
  )
}
