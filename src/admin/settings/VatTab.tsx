import VatSettingsForm from './VatSettingsForm'

const FIELDS = [
  { key: 'vat_accessories', label: 'VAT dla akcesoriów (%)' },
  { key: 'vat_plates', label: 'VAT dla płyt (%)' },
  { key: 'vat_worktops', label: 'VAT dla blatów (%)' },
] as const

export default function VatTab() {
  return <VatSettingsForm fields={[...FIELDS]} />
}
