import { useState } from 'react'
import { useGrants } from '../../permissions/grants'
import { moduleOn } from '../menu'
import FurnitureTab from './FurnitureTab'
import OfferFrontsTab from './OfferFrontsTab'
import ProductionTab from './ProductionTab'
import VatTab from './VatTab'
import WorktopsTab from './WorktopsTab'

type Tab<T extends string> = { id: T; label: string }

const SECTIONS = [
  { id: 'materials', label: 'Materiały' },
  { id: 'production', label: 'Realizacje' },
  { id: 'other', label: 'Pozostałe' },
] as const
const MATERIALS = [
  { id: 'plates', label: 'Płyty' },
  { id: 'worktops', label: 'Blaty' },
  { id: 'offer_fronts', label: 'Cennik frontów' },
] as const

function Tabs<T extends string>({ label, tabs, active, onChange, small = false }: { label: string; tabs: readonly Tab<T>[]; active: T; onChange: (id: T) => void; small?: boolean }) {
  return (
    <div role="tablist" aria-label={label} className={`flex gap-2 border-b border-slad ${small ? 'mb-4 text-sm' : 'mb-4'}`}>
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={active === t.id}
          onClick={() => onChange(t.id)}
          className={`-mb-px border-b-2 ${small ? 'px-3 py-1.5' : 'px-4 py-2'} ${active === t.id ? 'border-akcent text-akcent' : 'border-transparent text-drewno-jasne hover:text-drewno'}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}

export default function SettingsPage() {
  const [section, setSection] = useState<(typeof SECTIONS)[number]['id']>('materials')
  const [material, setMaterial] = useState<(typeof MATERIALS)[number]['id']>('plates')
  const production = moduleOn(useGrants(), 'production')
  const sections = SECTIONS.filter((s) => production || s.id !== 'production')

  return (
    <section>
      <h1 className="mb-4 font-serif text-2xl font-bold">Materiały i parametry</h1>
      <Tabs label="Sekcje" tabs={sections} active={section} onChange={setSection} />
      {section === 'materials' && (
        <>
          <Tabs label="Materiały" tabs={MATERIALS} active={material} onChange={setMaterial} small />
          {material === 'plates' && <FurnitureTab />}
          {material === 'worktops' && <WorktopsTab />}
          {material === 'offer_fronts' && <OfferFrontsTab />}
        </>
      )}
      {production && section === 'production' && <ProductionTab />}
      {section === 'other' && <VatTab />}
    </section>
  )
}
