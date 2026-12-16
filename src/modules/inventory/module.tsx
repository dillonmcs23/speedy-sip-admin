import type { ModuleDef } from '../types'
import Inventory from './Inventory'

const inventory: ModuleDef = {
  area: 'inventory',
  path: 'inventory',
  label: 'Inventory',
  description: 'Count stock, set par levels and place orders for each store.',
  icon: 'inventory',
  element: <Inventory />,
}

export default inventory
