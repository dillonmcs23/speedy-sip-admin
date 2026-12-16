// The app frame: top bar with Swig badge, sidebar on desktop, bottom tab bar on phones,
// and the Speedy Sip proprietary footer. Navigation is filtered by role level.
import { useState, type ReactNode } from 'react';
import { NavLink } from 'react-router';
import { ProprietaryFooter, SwigLogo } from './components';
import { Icon } from './icons';
import { NAV_GROUP_LABELS, ROLE_LABELS, navFor, type NavGroup, type NavItem, type Role } from './nav';
import { COMPANY } from './tokens';

export interface AppShellProps {
  role: Role;
  /** Person is a repair tech (sees Repairs and Tech pay even if their role is low). */
  isTech?: boolean;
  /** Current store or area shown under the brand, e.g. "Swig Nampa" or "Boise area". */
  context?: string;
  /** Right side of the top bar: store switcher, profile menu, etc. */
  topRight?: ReactNode;
  children: ReactNode;
}

const navClass = ({ isActive }: { isActive: boolean }) => (isActive ? 'ss-navlink active' : 'ss-navlink');
const tabClass = ({ isActive }: { isActive: boolean }) => (isActive ? 'ss-tab active' : 'ss-tab');

export function AppShell({ role, isTech, context, topRight, children }: AppShellProps) {
  const items = navFor(role, { isTech });
  const tabs = items.filter((i) => i.tab).slice(0, 4);
  const rest = items.filter((i) => !tabs.includes(i));
  const [moreOpen, setMoreOpen] = useState(false);

  const groups = (['store', 'manage', 'admin'] as NavGroup[])
    .map((g) => [g, items.filter((i) => i.group === g)] as const)
    .filter(([, list]) => list.length > 0);

  return (
    <div className="ss-shell">
      <header className="ss-topbar">
        <NavLink to="/" className="ss-brand" aria-label={`${COMPANY.appName} home`}>
          <SwigLogo size={40} />
          <span className="ss-brand-name">
            {COMPANY.appName}
            <span className="ss-brand-sub">{context ?? COMPANY.region}</span>
          </span>
        </NavLink>
        <div className="ss-topbar-slot">
          {topRight ?? <span className="ss-role-chip">{ROLE_LABELS[role]}</span>}
        </div>
      </header>

      <div className="ss-body">
        <nav className="ss-sidebar" aria-label="Main">
          {groups.map(([g, list]) => (
            <div key={g}>
              <div className="ss-nav-group">{NAV_GROUP_LABELS[g]}</div>
              {list.map((i) => (
                <NavLink key={i.key} to={i.path} end={i.path === '/'} className={navClass}>
                  <Icon name={i.icon} />
                  {i.label}
                </NavLink>
              ))}
            </div>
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
          <NavLink key={i.key} to={i.path} end={i.path === '/'} className={tabClass}>
            <Icon name={i.icon} />
            {i.short ?? i.label}
          </NavLink>
        ))}
        {rest.length > 0 && (
          <button className="ss-tab" onClick={() => setMoreOpen(true)} aria-expanded={moreOpen}>
            <Icon name="more" />
            More
          </button>
        )}
      </nav>

      {moreOpen && <MoreSheet items={rest} onClose={() => setMoreOpen(false)} />}
    </div>
  );
}

function MoreSheet({ items, onClose }: { items: NavItem[]; onClose: () => void }) {
  return (
    <>
      <div className="ss-sheet-backdrop" onClick={onClose} />
      <div className="ss-sheet" role="dialog" aria-label="More">
        <div className="ss-sheet-grid">
          {items.map((i) => (
            <NavLink key={i.key} to={i.path} className={navClass} onClick={onClose}>
              <Icon name={i.icon} />
              {i.short ?? i.label}
            </NavLink>
          ))}
        </div>
      </div>
    </>
  );
}
