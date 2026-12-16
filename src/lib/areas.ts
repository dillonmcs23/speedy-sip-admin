// Names for every area, used by the menu and the "coming soon" page until a
// module ships its own ModuleDef.
export const AREA_INFO: Record<string, { path: string; label: string; description: string; icon: string }> = {
  home: { path: 'home', label: 'Home', description: 'What needs you today.', icon: 'home' },
  repairs: { path: 'repairs', label: 'Repairs', description: 'Report broken equipment and track fixes.', icon: 'repairs' },
  checklists: { path: 'checklists', label: 'Checklists', description: 'Opening, closing and cleaning checks.', icon: 'checklists' },
  schedule: { path: 'schedule', label: 'Schedule & labor', description: 'Who works when, and labor against sales.', icon: 'schedule' },
  inventory: { path: 'inventory', label: 'Inventory', description: 'Counts, par levels and orders by store.', icon: 'inventory' },
  training: { path: 'training', label: 'Training', description: 'How we do things, and checking off new hires.', icon: 'training' },
  announcements: { path: 'announcements', label: 'Announcements', description: 'News for every store or one district.', icon: 'announcements' },
  numbers: { path: 'numbers', label: 'Store numbers', description: 'Sales, labor and repair spend by store.', icon: 'numbers' },
  pay: { path: 'pay', label: 'Repair pay', description: "Hours and receipts owed to paid techs.", icon: 'pay' },
  stores: { path: 'stores', label: 'Stores', description: 'Stores, districts, routing and QR codes.', icon: 'stores' },
  team: { path: 'team', label: 'Team', description: 'People, roles and access.', icon: 'team' },
}
