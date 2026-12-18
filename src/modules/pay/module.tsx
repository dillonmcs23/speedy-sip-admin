import type { ModuleDef } from '../types'
import Pay from './Pay'

const pay: ModuleDef = {
  area: 'pay',
  path: 'pay',
  label: 'Invoices',
  description: 'Repair hours, receipts and invoices.',
  icon: 'pay',
  element: <Pay />,
}

export default pay
