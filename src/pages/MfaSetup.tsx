import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import AuthShell from '../components/AuthShell'

// Everyone must set up an authenticator app before they can see anything.
export default function MfaSetup() {
  const { refresh, signOut } = useAuth()
  const [factorId, setFactorId] = useState<string | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [secret, setSecret] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function start() {
      // Clear any half-finished setup from an earlier attempt.
      const { data: factors } = await supabase.auth.mfa.listFactors()
      for (const f of factors?.all ?? []) {
        if (f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id })
      }
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator app' })
      if (cancelled) return
      if (error) {
        setError(error.message)
        return
      }
      setFactorId(data.id)
      setQr(data.totp.qr_code)
      setSecret(data.totp.secret)
    }
    start()
    return () => {
      cancelled = true
    }
  }, [])

  async function verify(e: FormEvent) {
    e.preventDefault()
    if (!factorId) return
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() })
    setBusy(false)
    if (error) {
      setError("That code didn't work. Codes change every 30 seconds, so try the newest one.")
      return
    }
    await refresh()
  }

  return (
    <AuthShell>
      <h1>Turn on 2FA</h1>
      <p className="muted">
        Open an authenticator app (Google Authenticator, 1Password or similar), tap "add", and scan this code.
      </p>
      {qr ? <img className="qr" src={qr} alt="QR code for your authenticator app" /> : <p>Loading…</p>}
      {secret && (
        <p className="muted small">
          Can't scan? Enter this key instead: <code>{secret}</code>
        </p>
      )}
      <form onSubmit={verify}>
        <label>
          6-digit code from the app
          <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={busy || !factorId}>
          {busy ? 'Checking…' : 'Turn on 2FA'}
        </button>
      </form>
      <button type="button" className="link" onClick={signOut}>
        Sign out
      </button>
    </AuthShell>
  )
}
