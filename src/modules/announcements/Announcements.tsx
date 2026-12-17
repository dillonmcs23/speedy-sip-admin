import { Route, Routes } from 'react-router-dom'
import Feed from './Feed'
import Compose from './Compose'
import Detail from './Detail'
import './announcements.css'

export default function Announcements() {
  return (
    <Routes>
      <Route index element={<Feed />} />
      <Route path="new" element={<Compose />} />
      <Route path=":id" element={<Detail />} />
      <Route path=":id/edit" element={<Compose />} />
    </Routes>
  )
}
