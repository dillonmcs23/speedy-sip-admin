// Roles, app sections ("areas") and who sees what. Hiding a tab is for
// convenience only: every table must also have row-level security so the
// data itself is locked. Keep ROLE_AREAS in sync with
// private.role_default_areas() in the database.

export type AppRole = 'owner' | 'dm' | 'gm' | 'shift_lead' | 'team_member' | 'tech'

export const ROLE_LABELS: Record<AppRole, string> = {
  owner: 'Owner',
  dm: 'District manager',
  gm: 'General manager',
  shift_lead: 'Shift lead',
  team_member: 'Team member',
  tech: 'Repair tech',
}

// Order of the menu. Module areas (checklists, schedule...) are listed here so
// roles and the database agree on keys; their pages come from src/modules.
export const AREA_ORDER = [
  'home',
  'repairs',
  'checklists',
  'schedule',
  'inventory',
  'training',
  'announcements',
  'numbers',
  'pay',
  'stores',
  'team',
]

export const ROLE_AREAS: Record<AppRole, string[]> = {
  owner: AREA_ORDER,
  dm: ['home', 'repairs', 'checklists', 'schedule', 'inventory', 'training', 'announcements', 'numbers'],
  gm: ['home', 'repairs', 'checklists', 'schedule', 'inventory', 'training', 'announcements', 'numbers'],
  shift_lead: ['home', 'repairs', 'checklists', 'schedule', 'inventory', 'training', 'announcements'],
  team_member: ['home', 'repairs', 'checklists', 'schedule', 'training', 'announcements'],
  tech: ['home', 'repairs'],
}

// Areas an owner can turn on or off for one person. Pay, Stores and Team stay owners only.
export const GRANTABLE_AREAS = ['repairs', 'checklists', 'schedule', 'inventory', 'training', 'announcements', 'numbers']

type Person = { role: AppRole; areas?: string[] | null }

export function areasFor(person: Person): string[] {
  if (person.role === 'owner' || !person.areas) return ROLE_AREAS[person.role]
  const picked = person.areas
  return AREA_ORDER.filter((k) => k === 'home' || (GRANTABLE_AREAS.includes(k) && picked.includes(k)))
}

export function canSee(person: Person, areaKey: string): boolean {
  return areasFor(person).includes(areaKey)
}

// Can acknowledge, plan and close out repairs (the database checks the store too).
export function canManageRepairs(role: AppRole): boolean {
  return role === 'owner' || role === 'dm' || role === 'gm' || role === 'tech'
}
