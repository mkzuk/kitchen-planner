import { getFurnitureSettings } from '../plates/api'
import WorktopCategories from '../worktops/WorktopCategories'

const defaultVat = async () => (await getFurnitureSettings()).vat_worktops

export default function WorktopsTab() {
  return <WorktopCategories defaultVat={defaultVat} />
}
