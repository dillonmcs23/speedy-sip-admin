import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { useOrg } from '../../lib/org'
import { itemLabel, EQUIPMENT, OTHER, URGENCY } from '../../lib/equipment'
import PageHead from '../../components/PageHead'
import { myStores, uploadPhotos } from './data'

// Store QR codes open /repairs/new?store=<id>, so the store is already picked.
export default function ReportForm() {
  const { profile } = useAuth()
  const org = useOrg()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [store, setStore] = useState(params.get('store') ?? '')
  const [item, setItem] = useState('')
  const [other, setOther] = useState('')
  const [problem, setProblem] = useState('')
  const [urgency, setUrgency] = useState<'down' | 'week' | 'whenever'>('week')
  const [photos, setPhotos] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const stores = useMemo(() => (profile ? myStores(profile, org.stores, org.districts) : []), [profile, org.stores, org.districts])

  useEffect(() => {
    if (!store && stores.length === 1) setStore(stores[0].id)
  }, [store, stores])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!store || !item) return setError('Pick the store and what broke.')
    if (item === OTHER && !other.trim()) return setError('Say what broke.')
    setBusy(true)
    setError(null)
    try {
      const photo_paths = await uploadPhotos('repair-photos', store, photos)
      const { data, error } = await supabase
        .from('repairs')
        .insert({ store_id: store, item, other_item: item === OTHER ? other.trim() : null, problem: problem.trim(), urgency, photo_paths, reported_by: profile!.id })
        .select('id')
        .single()
      if (error) throw error
      // Email the alert; a failure here doesn't undo the report.
      supabase.functions.invoke('repair-notify', { body: { id: data.id, item_label: itemLabel(item, other.trim()) } }).catch(() => {})
      navigate(`/repairs/${data.id}`, { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send it. Try again.')
      setBusy(false)
    }
  }

  return (
    <section className="narrow">
      <PageHead title="Report something broken" sub="Takes 30 seconds. The tech for your store gets it right away." />
      <form className="card form" onSubmit={submit}>
        <label>
          Store
          <select required value={store} onChange={(e) => setStore(e.target.value)}>
            <option value="">Pick a store</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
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
            <input value={other} onChange={(e) => setOther(e.target.value)} maxLength={80} required />
          </label>
        )}
        <label>
          What's wrong with it?
          <textarea rows={3} required maxLength={600} value={problem} onChange={(e) => setProblem(e.target.value)} placeholder="Leaking from the bottom, won't turn on, making a grinding noise…" />
        </label>
        <fieldset>
          <legend>How bad?</legend>
          {Object.entries(URGENCY).map(([k, label]) => (
            <label key={k} className="choice">
              <input type="radio" name="urgency" checked={urgency === k} onChange={() => setUrgency(k as typeof urgency)} />
              {label}
            </label>
          ))}
        </fieldset>
        <label>
          Photos (optional)
          <input type="file" accept="image/*" multiple onChange={(e) => setPhotos(Array.from(e.target.files ?? []).slice(0, 4))} />
        </label>
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={busy}>
          {busy ? 'Sending…' : 'Send report'}
        </button>
      </form>
    </section>
  )
}
