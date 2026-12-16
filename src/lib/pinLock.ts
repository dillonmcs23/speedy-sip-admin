import { createClient } from '@supabase/supabase-js'
import { supabase } from './supabase'

// Owners type their PIN every time they open the app, and their 2FA code
// every 2 weeks. The 2-week rule is also enforced in the database
// (public.has_mfa), so this file only handles the PIN lock screen.
export const MFA_DAYS = 14

// Cleared on every page load, so opening the app again asks for the PIN.
let unlocked = false

export function isUnlocked() {
  return unlocked
}

// Called right after a sign-in, when the PIN was just typed.
export function unlock() {
  unlocked = true
}

export function lock() {
  unlocked = false
}

// Checks a PIN without touching the signed-in session: it signs in on a
// throwaway client that saves nothing, then ends that extra session.
const checker = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'speedy-sip-pin-check' },
})

export async function checkPin(pin: string): Promise<boolean> {
  const { data } = await supabase.auth.getUser()
  const email = data.user?.email
  if (!email) return false
  const { error } = await checker.auth.signInWithPassword({ email, password: pin })
  if (error) return false
  await checker.auth.signOut({ scope: 'local' })
  unlock()
  return true
}
