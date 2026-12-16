import type { ModuleDef } from './types'

// Every src/modules/<name>/module.tsx, found at build time.
const found = import.meta.glob<{ default: ModuleDef }>('./*/module.tsx', { eager: true })

export const MODULES: Record<string, ModuleDef> = Object.fromEntries(
  Object.values(found).map((m) => [m.default.area, m.default]),
)
