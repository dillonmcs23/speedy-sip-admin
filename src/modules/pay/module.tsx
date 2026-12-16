import type { ModuleDef } from '../types'
import Pay from './Pay'

const pay: ModuleDef = {
  area: 'pay',
  path: 'pay',
  label: 'Repair pay',
  description: 'Hours and receipts owed to paid techs.',
  icon: 'pay',
  element: <Pay />,
}

export default pay
