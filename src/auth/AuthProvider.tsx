import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { isUnlocked, lock, MFA_DAYS } from '../lib/pinLock'
import type { AppRole } from '../lib/roles'

export const PROFILE_COLUMNS =
  'id, email, full_name, role, active, areas, job_title, phone, district_id, store_id, is_paid, hourly_rate'

export type Profile = {
  id: string
  email: string
  full_name: string | null
  role: AppRole
  active: boolean
  // Areas picked by an owner. Null means the defaults for their role.
  areas: string[] | null
  job_title: string | null
  phone: string | null
  // DMs: their district. Techs: an extra district they cover.
  district_id: string | null
  // GMs, shift leads and team members: their store.
  store_id: string | null
  // Shows on the Repair pay page (today: Mark).
  is_paid: boolean
  hourly_rate: number | null
}

// Where the signed-in user stands:
// - signedOut: show the login page
// - needsMfaSetup: an owner signed in with a PIN but has no 2FA yet
// - needsMfaCode: has 2FA, must enter today's code (owners: every 2 weeks)
// - locked: an owner opened the app again and must type their PIN
// - ready: passed 2FA, profile loaded
export type AuthStatus = 'loading' | 'signedOut' | 'needsMfaSetup' | 'needsMfaCode' | 'locked' | 'ready' | 'inactive'

type AuthContextValue = {
  status: AuthStatus
  session: Session | null
  profile: Profile | null
  refresh: () => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)

  const refresh = useCallback(async () => {
    const { data: sessionData } = await supabase.auth.getSession()
    const current = sessionData.session
    setSession(current)
    if (!current) {
      setProfile(null)
      setStatus('signedOut')
      return
    }

    const { data: aal, error: aalError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    if (aalError || !aal) {
      setStatus('signedOut')
      return
    }
    if (aal.currentLevel !== 'aal2' && aal.nextLevel === 'aal2') {
      setProfile(null)
      setStatus('needsMfaCode')
      return
    }

    const { data: row } = await supabase
      .from('profiles')
      .select(PROFILE_COLUMNS)
      .eq('id', current.user.id)
      .maybeSingle()
    // Owners need 2FA. Everyone else signs in with just their PIN.
    if (aal.currentLevel !== 'aal2' && (!row || row.role === 'owner')) {
      setProfile(null)
      setStatus('needsMfaSetup')
      return
    }
    if (row?.role === 'owner') {
      // The 2FA code is good for 2 weeks; after that, ask for it again.
      const totp = aal.currentAuthenticationMethods.find((m) => typeof m !== 'string' && m.method === 'totp')
      if (!totp || typeof totp === 'string' || Date.now() / 1000 - totp.timestamp > MFA_DAYS * 86400) {
        setProfile(null)
        setStatus('needsMfaCode')
        return
      }
      if (!isUnlocked()) {
        setProfile(null)
        setStatus('locked')
        return
      }
    }
    if (!row || !row.active) {
      setProfile(null)
      setStatus('inactive')
      return
    }
    setProfile(row as Profile)
    setStatus('ready')
    // Lets owners see on the Team page who has started using the app.
    supabase.rpc('mark_seen').then(({ error }) => error && console.warn('mark_seen', error.message))
  }, [])

  useEffect(() => {
    refresh()
    const { data } = supabase.auth.onAuthStateChange(() => {
      // Defer so we don't call Supabase from inside its own callback.
      setTimeout(refresh, 0)
    })
    return () => data.subscription.unsubscribe()
  }, [refresh])

  const signOut = useCallback(async () => {
    lock()
    await supabase.auth.signOut()
  }, [])

  return <AuthContext.Provider value={{ status, session, profile, refresh, signOut }}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
