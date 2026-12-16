import type { ReactNode } from 'react'

// A module is one section of the app (Checklists, Schedule, Inventory...).
// Each lives in src/modules/<name>/ and has a module.tsx whose default export
// is a ModuleDef. The app finds them automatically (see registry.ts), so
// adding a module never means editing App.tsx or the menu.
export type ModuleDef = {
  // Area key. Must be one of AREA_ORDER in src/lib/roles.ts and
  // private.role_default_areas() in the database.
  area: string
  // URL path without the slash, like 'checklists'.
  path: string
  label: string
  description: string
  // Key from src/components/Icon.tsx.
  icon: string
  element: ReactNode
}
