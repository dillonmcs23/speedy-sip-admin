// The app frame: top bar with the Swig badge, sidebar on computers, bottom tab
// bar on phones, and the Speedy Sip proprietary footer. The menu items come from
// the caller (src/pages/Layout.tsx builds them from areasFor(profile)), so this
// file knows nothing about roles or modules.
import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import Icon from '../components/Icon'
import { ProprietaryFooter, SwigLogo } from './components'
import { COMPANY } from './tokens'

export type ShellNavItem = {
  key: string
  label: string
  /** Absolute path, like "/repairs". */
  path: string
  /** Key from src/components/Icon.tsx. */
  icon: string
  /** Short label for the phone tab bar. */
  short?: string
}

export interface AppShellProps {
  items: ShellNavItem[]
  /** Shown under "Speedy Sip" in the top bar, like "Swig Nampa" or a role. */
  context?: string
  /** Right side of the top bar: profile, sign out, store switcher. */
  topRight?: ReactNode
  children: ReactNode
}

// The phone tab bar holds four slots: up to three pinned items plus More,
// or all of them when there are four or fewer.
const TAB_SLOTS = 4

const navClass = ({ isActive }: { isActive: boolean }) => (isActive ? 'ss-navlink active' : 'ss-navlink')
const tabClass = ({ isActive }: { isActive: boolean }) => (isActive ? 'ss-tab active' : 'ss-tab')

export function AppShell({ items, context, topRight, children }: AppShellProps) {
  const [moreOpen, setMoreOpen] = useState(false)
  const location = useLocation()
  useEffect(() => setMoreOpen(false), [location.pathname])

  const tabs = items.length <= TAB_SLOTS ? items : items.slice(0, TAB_SLOTS - 1)
  const rest = items.slice(tabs.length)
  const moreActive = rest.some((i) => location.pathname.startsWith(i.path))
  const home = items[0]?.path ?? '/'

  return (
    <div className="ss-shell">
      <header className="ss-topbar">
        <NavLink to={home} className="ss-brand" aria-label={`${COMPANY.appName} home`}>
          <SwigLogo size={40} />
          <span className="ss-brand-name">
            {COMPANY.appName}
            <span className="ss-brand-sub">{context ?? COMPANY.region}</span>
          </span>
        </NavLink>
        <div className="ss-topbar-slot">{topRight}</div>
      </header>

      <div className="ss-body">
        <nav className="ss-sidebar" aria-label="Main">
          {items.map((i) => (
            <NavLink key={i.key} to={i.path} className={navClass}>
              <Icon name={i.icon} size={22} />
              {i.label}
            </NavLink>
          ))}
        </nav>

        <main className="ss-main">
          <div className="ss-main-inner">
            {children}
            <ProprietaryFooter />
          </div>
        </main>
      </div>

      <nav className="ss-tabbar" aria-label="Main">
        {tabs.map((i) => (
          <NavLink key={i.key} to={i.path} className={tabClass}>
            <Icon name={i.icon} size={24} />
            {i.short ?? i.label}
          </NavLink>
        ))}
        {rest.length > 0 && (
          <button
            type="button"
            className={moreActive ? 'ss-tab active' : 'ss-tab'}
            onClick={() => setMoreOpen(true)}
            aria-expanded={moreOpen}
          >
            <Icon name="menu" size={24} />
            More
          </button>
        )}
      </nav>

      {moreOpen && (
        <>
          <div className="ss-sheet-backdrop" onClick={() => setMoreOpen(false)} />
          <div className="ss-sheet" role="dialog" aria-label="More">
            <div className="ss-sheet-grid">
              {rest.map((i) => (
                <NavLink key={i.key} to={i.path} className={navClass}>
                  <Icon name={i.icon} size={24} />
                  {i.short ?? i.label}
                </NavLink>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
