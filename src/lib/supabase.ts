import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!url || !key) {
  throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY')
}

// Invite and password-reset links land with a hash like #...&type=invite.
// Read it before the client consumes the hash so we can send the user to set a password.
const landingType = new URLSearchParams(window.location.hash.slice(1)).get('type')
export const needsPasswordSetup = landingType === 'invite' || landingType === 'recovery'

export const supabase = createClient(url, key)
