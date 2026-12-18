import { useEffect, useState, type FormEvent } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { EQUIPMENT, OTHER, URGENCY, itemLabel } from '../lib/equipment'
import { shrinkImage } from '../lib/shrinkImage'
import { FOOTER, logo } from '../lib/brand'

// The page a store's QR code opens. No sign-in: the link's token says which
// store it is, and the report-repair function checks it and stops spam.
const FN = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/report-repair`
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
const NAME_KEY = 'speedy-sip-reporter-name'

export default function QrReport() {
  const { token = '' } = useParams()
  const test = useSearchParams()[0].get('test') === '1'
  const [store, setStore] = useState<{ name: string } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '')
  const [item, setItem] = useState('')
  const [other, setOther] = useState('')
  const [problem, setProblem] = useState('')
  const [urgency, setUrgency] = useState('week')
  const [photos, setPhotos] = useState<File[]>([])
  const [website, setWebsite] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)

  useEffect(() => {
    fetch(`${FN}?token=${encodeURIComponent(token)}`, { headers: { apikey: KEY } })
      .then(async (r) => {
        const body = await r.json()
        if (!r.ok) throw new Error(body.error ?? 'This QR code is not active.')
        setStore(body.store)
      })
      .catch((e) => setLoadError(e.message))
  }, [token])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const form = new FormData()
      form.set('token', token)
      form.set('name', name.trim())
      form.set('item', item)
      form.set('other_item', other.trim())
      form.set('problem', problem.trim())
      form.set('urgency', urgency)
      form.set('website', website)
      form.set('item_label', itemLabel(item, other.trim()))
      if (test) form.set('test', '1')
      for (const p of photos) form.append('photos', await shrinkImage(p))
      const r = await fetch(FN, { method: 'POST', body: form, headers: { apikey: KEY } })
      const body = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(body.error ?? 'Could not send it. Try again.')
      localStorage.setItem(NAME_KEY, name.trim())
      setSent(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send it. Try again.')
    }
    setBusy(false)
  }

  function again() {
    setSent(false)
    setItem('')
    setOther('')
    setProblem('')
    setUrgency('week')
    setPhotos([])
  }

  return (
    <div className="qr-page">
      <header className="qr-head">
        <img src={logo} alt="Swig" />
        <div>
          <h1>Report a repair</h1>
          {store && <p>{store.name}</p>}
        </div>
      </header>
      {test && <p className="qr-test">Test report: this only goes to Dillon.</p>}
      <main className="card">
        {loadError ? (
          <p className="error">{loadError}</p>
        ) : !store ? (
          <p className="muted">Loading…</p>
        ) : sent ? (
          <div className="form">
            <h2>Thanks, it's sent.</h2>
            <p className="muted">The repair tech and the owners can see it now.</p>
            <button type="button" onClick={again}>
              Report something else
            </button>
          </div>
        ) : (
          <form className="form" onSubmit={submit}>
            <label>
              Your name
              <input required maxLength={60} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              What's broken?
              <select required value={item} onChange={(e) => setItem(e.target.value)}>
                <option value="">Pick one</option>
                {EQUIPMENT.map((g) => (
                  <optgroup key={g.group} label={g.group}>
                    {g.items.map((i) => (
                      <option key={i.key} value={i.key}>
                        {i.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <option value={OTHER}>Other (type it)</option>
              </select>
            </label>
            {item === OTHER && (
              <label>
                What is it?
                <input required maxLength={80} value={other} onChange={(e) => setOther(e.target.value)} />
              </label>
            )}
            <label>
              What's wrong with it?
              <textarea required rows={3} maxLength={600} value={problem} onChange={(e) => setProblem(e.target.value)} placeholder="Leaking from the bottom, won't turn on…" />
            </label>
            <fieldset>
              <legend>How bad?</legend>
              {Object.entries(URGENCY).map(([k, label]) => (
                <label key={k} className="choice">
                  <input type="radio" name="urgency" checked={urgency === k} onChange={() => setUrgency(k)} />
                  {label}
                </label>
              ))}
            </fieldset>
            <label>
              Photos (optional, up to 3)
              <input type="file" accept="image/*" multiple onChange={(e) => setPhotos(Array.from(e.target.files ?? []).slice(0, 3))} />
            </label>
            {/* Hidden from people; bots fill it in. */}
            <input className="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} name="website" />
            {error && <p className="error">{error}</p>}
            <button type="submit" disabled={busy}>
              {busy ? 'Sending…' : 'Send report'}
            </button>
          </form>
        )}
      </main>
      <p className="fineprint">{FOOTER}</p>
    </div>
  )
}
