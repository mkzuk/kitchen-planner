import { Matrix4 } from 'three'
import type { CabinetLegs } from '../model/legs'

export const legMatrices = (legs: CabinetLegs, scale: number) =>
  legs.at.map(([x, z]) => new Matrix4().makeScale(legs.diameter_mm * scale, legs.height_mm * scale, legs.diameter_mm * scale).setPosition(x * scale, (-legs.height_mm / 2) * scale, z * scale))
