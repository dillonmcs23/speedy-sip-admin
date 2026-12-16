import type { ModuleDef } from '../types'
import Schedule from './Schedule'

const schedule: ModuleDef = {
  area: 'schedule',
  path: 'schedule',
  label: 'Schedule & labor',
  description: 'Who works when, time off, and labor against sales.',
  icon: 'schedule',
  element: <Schedule />,
}

export default schedule
