import { NavLink, Route, Routes } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import Scoreboard from './Scoreboard'
import StoreDetail from './StoreDetail'
import EnterNumbers from './EnterNumbers'
import Goals from './Goals'
import Financials from './Financials'
import './numbers.css'

// Store numbers: weekly sales, labor and repair spend per store, rolled up
// by district. Owners see everything, DMs their district, GMs their store.
export default function Numbers() {
  const { profile } = useAuth()
  if (!profile) return null
  const canEnter = ['owner', 'dm', 'gm'].includes(profile.role)
  const owner = profile.role === 'owner'

  return (
    <>
      <nav className="tabs num-subnav" aria-label="Store numbers">
        <NavLink end to="/numbers">
          Scoreboard
        </NavLink>
        {canEnter && <NavLink to="/numbers/enter">Enter numbers</NavLink>}
        {owner && <NavLink to="/numbers/financials">Financials</NavLink>}
        {owner && <NavLink to="/numbers/goals">Goals</NavLink>}
      </nav>
      <Routes>
        <Route index element={<Scoreboard />} />
        <Route path="store/:id" element={<StoreDetail />} />
        {canEnter && <Route path="enter" element={<EnterNumbers />} />}
        {owner && <Route path="goals" element={<Goals />} />}
        {owner && <Route path="financials" element={<Financials />} />}
      </Routes>
      <p className="fineprint">Speedy Sip, LLC proprietary and confidential.</p>
    </>
  )
}
