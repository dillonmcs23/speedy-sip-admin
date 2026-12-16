import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import AuthShell from '../components/AuthShell'

// Shown after someone opens an invite or password-reset link.
export default function SetPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!/^\d{6}$/.test(password)) {
      setError('Use 6 numbers.')
      return
    }
    if (password !== confirm) {
      setError("The two PINs don't match.")
      return
    }
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) {
      setError(error.message)
      return
    }
    onDone()
  }

  return (
    <AuthShell>
      <h1>Set your PIN</h1>
      <p className="muted">Pick a 6-digit PIN. You'll sign in with your email and this PIN.</p>
      <form onSubmit={save}>
        <label>
          New PIN
          <input
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <label>
          Type it again
          <input
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save PIN'}
        </button>
      </form>
    </AuthShell>
  )
}
