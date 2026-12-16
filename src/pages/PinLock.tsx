import { useState, type FormEvent } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { checkPin } from '../lib/pinLock'
import AuthShell from '../components/AuthShell'

// Shown to owners each time they open the app.
export default function PinLock() {
  const { session, refresh, signOut } = useAuth()
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const ok = await checkPin(pin.trim())
    setBusy(false)
    if (!ok) {
      setError("That PIN didn't match.")
      setPin('')
      return
    }
    await refresh()
  }

  return (
    <AuthShell>
      <h1>Enter your PIN</h1>
      <p className="muted">Signed in as {session?.user.email}.</p>
      <form onSubmit={submit}>
        <label>
          PIN
          <input
            type="password"
            inputMode="numeric"
            autoComplete="current-password"
            required
            autoFocus
            value={pin}
            onChange={(e) => setPin(e.target.value)}
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={busy}>
          {busy ? 'Checking…' : 'Unlock'}
        </button>
      </form>
      <button type="button" className="link" onClick={signOut}>
        Sign out
      </button>
    </AuthShell>
  )
}
