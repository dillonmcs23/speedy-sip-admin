import type { ModuleDef } from '../types'
import Training from './Training'

const training: ModuleDef = {
  area: 'training',
  path: 'training',
  label: 'Training',
  description: 'Lessons, recipe cards and SOPs, with sign-offs by role.',
  icon: 'training',
  element: <Training />,
}

export default training
