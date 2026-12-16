import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import AuthShell from '../components/AuthShell'

export default function MfaVerify() {
  const { refresh, signOut } = useAuth()
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function verify(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { data: factors } = await supabase.auth.mfa.listFactors()
    const factor = factors?.totp[0]
    if (!factor) {
      setBusy(false)
      await refresh()
      return
    }
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() })
    setBusy(false)
    if (error) {
      setError("That code didn't work. Try the newest one from your app.")
      return
    }
    await refresh()
  }

  return (
    <AuthShell>
      <h1>Enter your 2FA code</h1>
      <p className="muted">Open your authenticator app and type the 6-digit code for Speedy Sip.</p>
      <form onSubmit={verify}>
        <label>
          6-digit code
          <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={busy}>
          {busy ? 'Checking…' : 'Continue'}
        </button>
      </form>
      <button type="button" className="link" onClick={signOut}>
        Sign out
      </button>
    </AuthShell>
  )
}
