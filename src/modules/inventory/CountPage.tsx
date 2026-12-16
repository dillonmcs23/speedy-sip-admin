import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import PageHead from '../../components/PageHead'
import { qty, useGroups, useItems, useStoreStock } from './data'

type Props = { store: string; storeName: string }

const draftKey = (store: string) => `inventory-count-${store}`

// Walk the store and type what's there. Saved on the phone as you go, so a
// dropped signal or a closed tab doesn't lose the count.
export default function CountPage({ store, storeName }: Props) {
  const navigate = useNavigate()
  const { items } = useItems()
  const stock = useStoreStock(store)
  const groups = useGroups(items)
  const [values, setValues] = useState<Record<string, string>>({})
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    try {
      setValues(JSON.parse(localStorage.getItem(draftKey(store)) ?? '{}'))
    } catch {
      setValues({})
    }
  }, [store])

  function set(id: string, v: string) {
    const next = { ...values, [id]: v }
    setValues(next)
    localStorage.setItem(draftKey(store), JSON.stringify(next))
  }

  const filled = Object.values(values).filter((v) => v.trim() !== '').length
  const total = items?.length ?? 0

  async function submit() {
    const lines = Object.entries(values)
      .filter(([, v]) => v.trim() !== '' && !Number.isNaN(Number(v)))
      .map(([item_id, v]) => ({ item_id, qty: Math.max(0, Number(v)) }))
    if (!lines.length) return setError('Count at least one item.')
    if (lines.length < total && !confirm(`You counted ${lines.length} of ${total} items. Submit anyway?`)) return
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('submit_inventory_count', { p_store: store, p_lines: lines, p_note: note })
    if (error) {
      setError(error.message)
      setBusy(false)
      return
    }
    localStorage.removeItem(draftKey(store))
    navigate('/inventory')
  }

  return (
    <div className="narrow">
      <PageHead title={`Count ${storeName}`} sub="Type how many of each you have right now. Leave blank to skip." />
      {items === null ? (
        <p className="muted">Loading…</p>
      ) : (
        <div className="card">
          {groups.map(([category, list]) => (
            <div key={category}>
              <h2 className="inv-group">{category}</h2>
              {list.map((i) => (
                <label key={i.id} className="count-row">
                  <span className="row-main">
                    <span>{i.name}</span>
                    {i.id in stock.onHand && (
                      <span className="muted small">
                        Last time: {qty(stock.onHand[i.id])}
                        {i.id in stock.pars && ` · par ${qty(stock.pars[i.id])}`}
                      </span>
                    )}
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={values[i.id] ?? ''}
                    onChange={(e) => set(i.id, e.target.value)}
                    aria-label={`${i.name} on hand`}
                  />
                  <span className="unit">{i.count_unit}</span>
                </label>
              ))}
            </div>
          ))}
          <label style={{ marginTop: 16 }}>
            Note (optional)
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Delivery late, ran out of 44s…" />
          </label>
        </div>
      )}
      <div className="sticky-foot">
        <button type="button" onClick={submit} disabled={busy || !filled}>
          {busy ? 'Saving…' : 'Submit count'}
        </button>
        <span className="muted small">
          {filled} of {total} counted
        </span>
        {error && <span className="error">{error}</span>}
      </div>
    </div>
  )
}
