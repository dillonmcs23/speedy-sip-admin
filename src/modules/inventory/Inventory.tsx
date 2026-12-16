import { useMemo } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { useOrg } from '../../lib/org'
import { isInvManager, myStores, useStorePick } from './data'
import Overview from './Overview'
import CountPage from './CountPage'
import Orders from './Orders'
import OrderDetail from './OrderDetail'
import Pars from './Pars'
import Items from './Items'
import './inventory.css'

export default function Inventory() {
  const { profile } = useAuth()
  const org = useOrg()
  const stores = useMemo(() => (profile ? myStores(profile, org.stores, org.districts) : []), [profile, org.stores, org.districts])
  const { store, pick } = useStorePick(stores)

  if (!profile || !org.loaded) return <p className="muted">Loading…</p>
  if (!stores.length) return <div className="card empty">You aren't set up with a store yet. Ask an owner to add you to one.</div>

  const manager = isInvManager(profile.role)
  const ctx = { store, storeName: org.storeName(store), stores }

  return (
    <section>
      <div className="inv-bar">
        <nav className="tabs inv-tabs" aria-label="Inventory">
          <NavLink to="/inventory" end>
            Stock
          </NavLink>
          <NavLink to="/inventory/count">Count</NavLink>
          <NavLink to="/inventory/orders">Orders</NavLink>
          {manager && <NavLink to="/inventory/pars">Par levels</NavLink>}
          {profile.role === 'owner' && <NavLink to="/inventory/items">Items</NavLink>}
        </nav>
        {stores.length > 1 && (
          <select value={store} onChange={(e) => pick(e.target.value)} aria-label="Store">
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <Routes>
        <Route index element={<Overview {...ctx} />} />
        <Route path="count" element={<CountPage {...ctx} />} />
        <Route path="orders" element={<Orders {...ctx} />} />
        <Route path="orders/:id" element={<OrderDetail />} />
        {manager && <Route path="pars" element={<Pars {...ctx} />} />}
        {profile.role === 'owner' && <Route path="items" element={<Items />} />}
      </Routes>
    </section>
  )
}
