import { cabinetSpec, type Cabinet } from '../../cabinets/cabinetLib'
import { buildCabinetModel, type CabinetModel, type Part } from '../../cabinets/model/cabinetModel'
import { edgeAxes, edgeDims } from '../../cabinets/model/edgeBanding'
import { partKeys, type PanelSizes } from './materials'

type WithPanels = { panels?: PanelSizes }

const resizable = (part: Part) => part.cut && part.role !== 'front' && part.role !== 'drawer_side'

const withDims = (size: Part['size'], axes: [number, number], dims: [number, number]): Part['size'] => {
  const next = [...size] as Part['size']
  axes.forEach((axis, i) => (next[axis] = dims[i]))
  return next
}

export function applyPanelOverrides(model: CabinetModel, materials: WithPanels | undefined): CabinetModel {
  const panels = materials?.panels
  if (!panels || !Object.keys(panels).length) return model
  const keys = partKeys(model.parts)
  const parts = model.parts.map((part, i): Part => {
    const dims = panels[keys[i]]?.dims
    if (!dims || !resizable(part)) return { ...part, key: keys[i] }
    const axes = edgeAxes(part)
    const { cutSize, ...rest } = part
    const thin = 3 - axes[0] - axes[1]
    // A squeezed shelf is drawn thinner than it is cut; keep its cut thickness.
    const cutThicker = cutSize && cutSize[thin] !== part.size[thin]
    return { ...rest, key: keys[i], size: withDims(part.size, axes, dims), ...(cutThicker && { cutSize: withDims(cutSize, axes, dims) }) }
  })
  return { ...model, parts }
}

export const cabinetModelFor = (c: Cabinet & { materials?: WithPanels }, height: number): CabinetModel => applyPanelOverrides(buildCabinetModel(cabinetSpec(c), height), c.materials)

export type EditablePanel = { key: string; label: string; part: Part; dims: [number, number]; thickness: number }

export function editablePanels(model: Pick<CabinetModel, 'parts'>): EditablePanel[] {
  const keys = partKeys(model.parts)
  return model.parts.flatMap((part, i) => {
    if (!resizable(part)) return []
    const thickness = Math.round(Math.min(...(part.cutSize ?? part.size)) * 10) / 10
    return [{ key: keys[i], label: keys[i].replace('#', ' '), part, dims: edgeDims(part), thickness }]
  })
}

export type OversizeDimension = 'szerokość' | 'wysokość' | 'głębokość'
export type OversizePanel = { key: string; label: string; value: number; dimension: OversizeDimension; limit: number }

const AXIS_DIMENSIONS: OversizeDimension[] = ['szerokość', 'wysokość', 'głębokość']

export function oversizePanels(model: CabinetModel, cabinet: Pick<Cabinet, 'width_mm' | 'depth_mm'>): OversizePanel[] {
  const limits = [cabinet.width_mm, model.height_mm, cabinet.depth_mm]
  return editablePanels(model).flatMap(({ key, label, part, dims }) =>
    edgeAxes(part).flatMap((axis, i) => (dims[i] > limits[axis] ? [{ key, label, value: dims[i], dimension: AXIS_DIMENSIONS[axis], limit: limits[axis] }] : [])),
  )
}

export const oversizeText = (o: OversizePanel) => `${o.label}: ${o.value} mm — więcej niż ${o.dimension} szafki (${o.limit} mm)`
