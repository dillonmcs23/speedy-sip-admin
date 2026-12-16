import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { lock, unlock } from '../lib/pinLock'
import AuthShell from '../components/AuthShell'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function signIn(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    // The PIN was just typed, so don't ask for it again on the lock screen.
    unlock()
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) {
      lock()
      setError('That email and PIN did not match.')
    }
    setBusy(false)
  }

  return (
    <AuthShell>
      <h1>Welcome back</h1>
      <p className="muted">Sign in with the email you were added with and your 6-digit PIN.</p>
      <form onSubmit={signIn}>
        <label>
          Email
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          PIN
          <input
            type="password"
            inputMode="numeric"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && <p className="error">{error}</p>}
        {notice && <p className="notice">{notice}</p>}
        <button type="submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <button type="button" className="link" onClick={() => setNotice('Ask your manager or an owner to set a new PIN for you.')}>
        Forgot PIN
      </button>
    </AuthShell>
  )
}
