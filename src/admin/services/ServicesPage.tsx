import { useGrants } from '../../permissions/grants'
import PricedDictionary, { type Choice, type Minutes, type PricedDictionaryApi } from '../dictionary/PricedDictionary'
import { allows } from '../menu'
import { getFurnitureSettings } from '../plates/api'
import BuiltInServices from './BuiltInServices'
import { createService, deleteService, listServices, updateService } from './api'

const api = { list: listServices, create: createService, update: updateService, remove: deleteService } as PricedDictionaryApi

const UNIT: Choice = {
  key: 'unit',
  label: 'Jednostka',
  options: [
    { value: 'szt', label: 'szt.' },
    { value: 'mb', label: 'mb' },
    { value: 'm2', label: 'm²' },
    { value: 'godz', label: 'godz.' },
  ],
}

const TIME: Minutes = { key: 'minutes_per_unit', label: 'Czas (min na jednostkę)', name: 'Czas', max: 1440, summary: (m) => `${m} min na jednostkę` }

const defaultVat = async () => (await getFurnitureSettings()).vat_services

export default function ServicesPage() {
  const grants = useGrants()
  const builtIn = allows(grants, ['settings.view', 'settings.edit'])
  const canEditExtra = allows(grants, 'services.edit')
  const extra = canEditExtra || allows(grants, 'settings.view')
  return (
    <section>
      <h1 className="mb-4 font-serif text-2xl font-bold">Cennik usług</h1>
      {builtIn && <BuiltInServices canEdit={allows(grants, 'settings.edit')} />}
      {extra && (
        <div role="region" aria-label="Usługi dodatkowe">
          <PricedDictionary
            title="Usługi dodatkowe"
            addLabel="Dodaj usługę"
            nameLabel="Nazwa"
            priceColumn="Cena brutto za jednostkę"
            priceLabel="Cena netto za jednostkę (zł)"
            emptyText="Brak usług dodatkowych"
            loadErrorText="Nie udało się wczytać usług dodatkowych. Spróbuj ponownie."
            defaultVat={defaultVat}
            api={api}
            priceKind="services"
            headingLevel={2}
            choice={UNIT}
            minutes={TIME}
            description
            readOnly={!canEditExtra}
            pageSizeKey="services.pageSize"
          />
        </div>
      )}
    </section>
  )
}
