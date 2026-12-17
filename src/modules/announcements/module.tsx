import type { ModuleDef } from '../types'
import Announcements from './Announcements'

const announcements: ModuleDef = {
  area: 'announcements',
  path: 'announcements',
  label: 'Announcements',
  description: 'News for your store, your area or the whole company.',
  icon: 'announcements',
  element: <Announcements />,
}

export default announcements
