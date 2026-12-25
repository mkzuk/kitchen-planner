import PlateCategories from '../plates/PlateCategories'
import { getFurnitureSettings } from '../plates/api'

const defaultVat = async () => (await getFurnitureSettings()).vat_plates

export default function FurnitureTab() {
  return <PlateCategories defaultVat={defaultVat} />
}
