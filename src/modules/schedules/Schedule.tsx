import { Navigate, NavLink, Route, Routes } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { canSchedule } from './data'
import WeekBoard from './WeekBoard'
import MySchedule from './MySchedule'
import Requests from './Requests'
import Labor from './Labor'
import './schedules.css'

export default function Schedule() {
  const { profile } = useAuth()
  if (!profile) return null
  const manager = canSchedule(profile.role)

  return (
    <>
      <nav className="sched-nav" aria-label="Schedule pages">
        <NavLink to="/schedule" end>
          Week
        </NavLink>
        <NavLink to="/schedule/me">My schedule</NavLink>
        {manager && <NavLink to="/schedule/requests">Time off</NavLink>}
        {manager && <NavLink to="/schedule/labor">Labor</NavLink>}
      </nav>
      <Routes>
        <Route index element={<WeekBoard />} />
        <Route path="me" element={<MySchedule />} />
        {manager && <Route path="requests" element={<Requests />} />}
        {manager && <Route path="labor" element={<Labor />} />}
        <Route path="*" element={<Navigate to="/schedule" replace />} />
      </Routes>
    </>
  )
}
