import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { ROLE_LABELS, areasFor } from '../lib/roles'
import { iconFor, labelFor, pathFor } from '../lib/paths'
import { FOOTER, logo } from '../lib/brand'
import Icon from '../components/Icon'

export default function Layout() {
  const { profile, signOut } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  const location = useLocation()

  useEffect(() => setMenuOpen(false), [location.pathname])

  if (!profile) return null
  const name = profile.full_name || profile.email
  const mine = areasFor(profile)

  return (
    <div className={`app ${menuOpen ? 'menu-open' : ''}`}>
      <header className="mobile-bar">
        <img src={logo} alt="Swig" />
        <button type="button" className="icon-button" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
          <Icon name="menu" size={24} />
        </button>
      </header>

      <aside className="sidebar">
        <div className="sidebar-top">
          <img className="sidebar-logo" src={logo} alt="Swig" />
          <button type="button" className="icon-button close-menu" aria-label="Close menu" onClick={() => setMenuOpen(false)}>
            <Icon name="close" size={22} />
          </button>
        </div>
        <nav className="nav">
          {mine.map((key) => (
            <NavLink key={key} to={`/${pathFor(key)}`} className="nav-page">
              <Icon name={iconFor(key)} size={18} />
              {labelFor(key)}
            </NavLink>
          ))}
        </nav>
        <div className="me">
          <span className="avatar" aria-hidden="true">
            {name.charAt(0).toUpperCase()}
          </span>
          <span className="me-text">
            <strong>{name}</strong>
            <span>{ROLE_LABELS[profile.role]}</span>
          </span>
          <button type="button" className="icon-button" aria-label="Sign out" title="Sign out" onClick={signOut}>
            <Icon name="signout" />
          </button>
        </div>
      </aside>
      <div className="scrim" onClick={() => setMenuOpen(false)} />

      <main className="content">
        <Outlet />
        <footer className="fineprint">{FOOTER}</footer>
      </main>
    </div>
  )
}
