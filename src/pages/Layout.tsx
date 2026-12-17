import { Outlet } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { ROLE_LABELS, areasFor } from '../lib/roles'
import { iconFor, labelFor, pathFor } from '../lib/paths'
import Icon from '../components/Icon'
import { AppShell, type ShellNavItem } from '../design'

// Short names for the phone tab bar.
const SHORT: Record<string, string> = {
  schedule: 'Schedule',
  announcements: 'News',
  numbers: 'Numbers',
}

export default function Layout() {
  const { profile, signOut } = useAuth()
  if (!profile) return null

  const name = profile.full_name || profile.email
  const items: ShellNavItem[] = areasFor(profile).map((key) => ({
    key,
    label: labelFor(key),
    path: `/${pathFor(key)}`,
    icon: iconFor(key),
    short: SHORT[key],
  }))

  return (
    <AppShell
      items={items}
      context={ROLE_LABELS[profile.role]}
      topRight={
        <div className="ss-me">
          <span className="ss-avatar" aria-hidden="true">
            {name.charAt(0).toUpperCase()}
          </span>
          <span className="ss-me-text">
            <strong>{name}</strong>
            <span>{ROLE_LABELS[profile.role]}</span>
          </span>
          <button type="button" className="ss-icon-btn" aria-label="Sign out" title="Sign out" onClick={signOut}>
            <Icon name="signout" />
          </button>
        </div>
      }
    >
      <Outlet />
    </AppShell>
  )
}
