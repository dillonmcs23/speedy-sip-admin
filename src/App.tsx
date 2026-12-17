import { useState, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth/AuthProvider'
import { needsPasswordSetup } from './lib/supabase'
import { areasFor } from './lib/roles'
import { pathFor } from './lib/paths'
import { MODULES } from './modules/registry'
import { logo } from './lib/brand'
import Login from './pages/Login'
import SetPassword from './pages/SetPassword'
import MfaSetup from './pages/MfaSetup'
import MfaVerify from './pages/MfaVerify'
import PinLock from './pages/PinLock'
import Layout from './pages/Layout'
import Home from './pages/Home'
import Team from './pages/Team'
import Stores from './pages/Stores'
import ComingSoon from './pages/ComingSoon'
import AuthShell from './components/AuthShell'
import QrReport from './pages/QrReport'

// Core pages. Everything else comes from src/modules/*/module.tsx.
const CORE: Record<string, ReactNode> = {
  home: <Home />,
  team: <Team />,
  stores: <Stores />,
}

function Gate() {
  const { status, profile, signOut } = useAuth()
  const [settingPassword, setSettingPassword] = useState(needsPasswordSetup)

  if (status === 'loading') {
    return (
      <div className="loading">
        <img src={logo} alt="Swig" />
        <p>Loading…</p>
      </div>
    )
  }
  if (status === 'signedOut') return <Login />
  if (settingPassword) return <SetPassword onDone={() => setSettingPassword(false)} />
  if (status === 'needsMfaSetup') return <MfaSetup />
  if (status === 'needsMfaCode') return <MfaVerify />
  if (status === 'locked') return <PinLock />
  if (status === 'inactive' || !profile) {
    return (
      <AuthShell>
        <h1>No access</h1>
        <p className="muted">Your account isn't active. Ask an owner to turn it on.</p>
        <button type="button" onClick={signOut}>
          Sign out
        </button>
      </AuthShell>
    )
  }

  const mine = areasFor(profile)
  return (
    <Routes>
      <Route element={<Layout />}>
        {mine.map((key) => (
          <Route
            key={key}
            path={`${pathFor(key)}/*`}
            element={CORE[key] ?? MODULES[key]?.element ?? <ComingSoon area={key} />}
          />
        ))}
        <Route path="*" element={<Navigate to="/home" replace />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Store QR codes: anyone can report a repair, no sign-in. */}
        <Route path="/r/:token" element={<QrReport />} />
        <Route
          path="*"
          element={
            <AuthProvider>
              <Gate />
            </AuthProvider>
          }
        />
      </Routes>
    </BrowserRouter>
  )
}
