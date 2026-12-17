import type { ModuleDef } from '../types'
import Numbers from './Numbers'

const numbers: ModuleDef = {
  area: 'numbers',
  path: 'numbers',
  label: 'Store numbers',
  description: 'Sales, labor and repair spend by store.',
  icon: 'numbers',
  element: <Numbers />,
}

export default numbers
