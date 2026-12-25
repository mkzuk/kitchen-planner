import PricedDictionary, { type PricedDictionaryApi } from '../dictionary/PricedDictionary'
import { createWorktopCategory, deleteWorktopCategory, listWorktopCategories, updateWorktopCategory } from './api'

const api: PricedDictionaryApi = {
  list: listWorktopCategories,
  create: createWorktopCategory,
  update: updateWorktopCategory,
  remove: deleteWorktopCategory,
}

export default function WorktopCategories({ defaultVat }: { defaultVat: () => Promise<number> }) {
  return (
    <PricedDictionary
      title="Kategorie blatów"
      addLabel="Dodaj blat"
      nameLabel="Typ"
      priceColumn="Cena brutto / mb"
      priceLabel="Cena netto za mb (zł)"
      emptyText="Brak kategorii blatów"
      loadErrorText="Nie udało się wczytać kategorii blatów. Spróbuj ponownie."
      defaultVat={defaultVat}
      api={api}
      priceKind="worktops"
      headingLevel={2}
    />
  )
}
