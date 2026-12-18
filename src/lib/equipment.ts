// What can break, grouped like the store. Store equipment comes from the
// Bargreen large wares quote for new Swig stores (Aug 2026).
export type EquipGroup = { group: string; items: { key: string; label: string }[] }

export const EQUIPMENT: EquipGroup[] = [
  {
    group: 'Ice and drinks',
    items: [
      { key: 'ice-machine', label: 'Ice machine (Ice-O-Matic)' },
      { key: 'ice-bin', label: 'Ice bin (Follett)' },
      { key: 'fountain', label: 'Soda fountain / dispenser (Lancer)' },
      { key: 'carbonator', label: 'Carbonator (Lancer)' },
      { key: 'water-booster', label: 'Water booster pump' },
      { key: 'co2', label: 'CO2 tank or cabinet' },
      { key: 'bib-rack', label: 'Bag-in-box syrup rack / pumps' },
      { key: 'water-filter', label: 'Water filter' },
    ],
  },
  {
    group: 'Small appliances',
    items: [
      { key: 'blender', label: 'Blender (Blendtec)' },
      { key: 'coffee', label: 'Coffee / hot water brewer (BUNN)' },
      { key: 'oven', label: 'Cookie oven' },
      { key: 'microwave', label: 'Microwave (Amana)' },
      { key: 'cheese-warmer', label: "Cheese / sauce warmer (Gehl's)" },
    ],
  },
  {
    group: 'Cold storage',
    items: [
      { key: 'reach-in-freezer', label: 'Reach-in freezer (Atosa)' },
      { key: 'undercounter-fridge', label: 'Undercounter fridge (Atosa)' },
      { key: 'walk-in', label: 'Walk-in cooler' },
    ],
  },
  {
    group: 'Counters and smallwares',
    items: [
      { key: 'counters', label: 'Counters / cabinets' },
      { key: 'cup-dispensers', label: 'Cup and lid dispensers' },
      { key: 'shelving', label: 'Shelving' },
      { key: 'hand-sink', label: 'Hand sink' },
      { key: 'three-sink', label: '3-compartment sink' },
      { key: 'trash', label: 'Trash cans' },
    ],
  },
  {
    group: 'Front of house and tech',
    items: [
      { key: 'pos', label: 'POS / register / card reader' },
      { key: 'drive-thru-audio', label: 'Drive-thru headsets / speaker' },
      { key: 'menu-boards', label: 'Menu boards / digital screens' },
      { key: 'internet', label: 'Internet / Wi-Fi' },
      { key: 'printer', label: 'Receipt or label printer' },
    ],
  },
  {
    group: 'Building and utilities',
    items: [
      { key: 'hvac', label: 'Heating / AC (HVAC)' },
      { key: 'plumbing', label: 'Plumbing / leak / drain' },
      { key: 'water-heater', label: 'Water heater' },
      { key: 'electrical', label: 'Electrical / outlets / breaker' },
      { key: 'lighting', label: 'Lights' },
      { key: 'signage', label: 'Signs (outside)' },
      { key: 'doors-windows', label: 'Doors, locks or windows' },
      { key: 'drive-thru-window', label: 'Drive-thru window' },
      { key: 'restroom', label: 'Restroom' },
      { key: 'roof', label: 'Roof' },
      { key: 'parking-lot', label: 'Parking lot / snow / landscaping' },
      { key: 'security', label: 'Cameras / alarm' },
      { key: 'pest', label: 'Pests' },
    ],
  },
]

export const OTHER = 'other'

export function itemLabel(key: string, other?: string | null): string {
  if (key === OTHER) return other ? `Other: ${other}` : 'Other'
  for (const g of EQUIPMENT) {
    const hit = g.items.find((i) => i.key === key)
    if (hit) return hit.label
  }
  return key
}

export const URGENCY: Record<string, string> = {
  down: "It's down, we can't use it",
  week: 'Needs fixing this week',
  whenever: 'When you can',
}

export const STATUS: Record<string, string> = {
  new: 'Reported',
  ack: 'Acknowledged',
  planned: 'Fix planned',
  fixed: 'Fixed',
}

// key -> label, sent to the invoice email so it can name each repair.
export const EQUIPMENT_LABELS: Record<string, string> = Object.fromEntries(EQUIPMENT.flatMap((g) => g.items.map((i) => [i.key, i.label])))
