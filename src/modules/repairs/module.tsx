import type { ModuleDef } from '../types'
import Repairs from './Repairs'

const repairs: ModuleDef = {
  area: 'repairs',
  path: 'repairs',
  label: 'Repairs',
  description: 'Report broken equipment and track fixes.',
  icon: 'repairs',
  element: <Repairs />,
}

export default repairs
