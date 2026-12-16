import type { ReactNode } from 'react'
import { FOOTER, logo } from '../lib/brand'

// Sign-in screens: the Swig logo on red, and the form.
export default function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="auth-shell">
      <aside className="auth-brand">
        <img className="auth-logo" src={logo} alt="Swig" />
        <p className="auth-tagline">Speedy Sip team app</p>
      </aside>
      <main className="auth-card">
        {children}
        <p className="fineprint">{FOOTER}</p>
      </main>
    </div>
  )
}
