import PricedDictionary, { type PricedDictionaryApi } from '../dictionary/PricedDictionary'
import { createOfferFront, deleteOfferFront, listOfferFronts, updateOfferFront } from '../offerFronts/api'
import { getFurnitureSettings } from '../plates/api'

const api = { list: listOfferFronts, create: createOfferFront, update: updateOfferFront, remove: deleteOfferFront } as PricedDictionaryApi

const defaultVat = async () => (await getFurnitureSettings()).vat_plates

export default function OfferFrontsTab() {
  return (
    <>
      <p className="mb-3 max-w-3xl text-sm text-drewno-jasne">Cena dla klienta za m² frontu według rodzaju frontu. Używana w projektach z ofertą „według cennika frontów”.</p>
      <PricedDictionary
        title="Cennik frontów"
        addLabel="Dodaj rodzaj frontu"
        nameLabel="Rodzaj frontu"
        priceColumn="Cena brutto za m²"
        priceLabel="Cena netto za m² (zł)"
        emptyText="Brak rodzajów frontów w cenniku"
        loadErrorText="Nie udało się wczytać cennika frontów. Spróbuj ponownie."
        defaultVat={defaultVat}
        api={api}
        priceKind="offer_fronts"
        headingLevel={2}
      />
    </>
  )
}
