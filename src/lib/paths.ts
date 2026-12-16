import { AREA_INFO } from './areas'
import { MODULES } from '../modules/registry'

export function pathFor(area: string): string {
  return MODULES[area]?.path ?? AREA_INFO[area]?.path ?? area
}

export function labelFor(area: string): string {
  return MODULES[area]?.label ?? AREA_INFO[area]?.label ?? area
}

export function iconFor(area: string): string {
  return MODULES[area]?.icon ?? AREA_INFO[area]?.icon ?? area
}
