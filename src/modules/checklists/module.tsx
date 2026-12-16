import type { ModuleDef } from '../types'
import Checklists from './Checklists'

const checklists: ModuleDef = {
  area: 'checklists',
  path: 'checklists',
  label: 'Checklists',
  description: 'Opening, mid-shift and closing lists for each store.',
  icon: 'checklists',
  element: <Checklists />,
}

export default checklists
