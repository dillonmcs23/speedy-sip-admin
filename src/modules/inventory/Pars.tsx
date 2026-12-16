import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import type { Store } from '../../lib/org'
import PageHead from '../../components/PageHead'
import { qty, useGroups, useItems, useStoreStock, type Par } from './data'

type Props = { store: string; storeName: string; stores: Store[] }

// How much of each item the store should have after a delivery.
export default function Pars({ store, storeName, stores }: Props) {
  const { items } = useItems()
  const stock = useStoreStock(store)
  const groups = useGroups(items)
  const [values, setValues] = useState<Record<string, string>>({})
  const [copyFrom, setCopyFrom] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    setValues(Object.fromEntries(Object.entries(stock.pars).map(([k, v]) => [k, qty(v)])))
  }, [stock.pars])

  const changed = (items ?? []).filter((i) => (values[i.id] ?? '') !== (i.id in stock.pars ? qty(stock.pars[i.id]) : ''))

  async function save() {
    setBusy(true)
    setMessage(null)
    const upserts = changed
      .filter((i) => (values[i.id] ?? '').trim() !== '')
      .map((i) => ({ store_id: store, item_id: i.id, par: Math.max(0, Number(values[i.id])) }))
    const clears = changed.filter((i) => (values[i.id] ?? '').trim() === '').map((i) => i.id)
    const a = upserts.length ? await supabase.from('inventory_pars').upsert(upserts) : { error: null }
    const b = clears.length ? await supabase.from('inventory_pars').delete().eq('store_id', store).in('item_id', clears) : { error: null }
    const error = a.error ?? b.error
    setMessage(error ? { ok: false, text: error.message } : { ok: true, text: 'Saved.' })
    await stock.reload()
    setBusy(false)
  }

  async function copy() {
    if (!copyFrom) return
    const { data } = await supabase.from('inventory_pars').select('store_id, item_id, par').eq('store_id', copyFrom)
    const next = { ...values }
    for (const p of (data ?? []) as Par[]) next[p.item_id] = qty(Number(p.par))
    setValues(next)
    setMessage({ ok: true, text: 'Copied. Check the numbers, then save.' })
  }

  const others = stores.filter((s) => s.id !== store)

  return (
    <div className="narrow">
      <PageHead title={`${storeName} par levels`} sub="How much of each item to have on the shelf after a delivery, in the unit you count." />
      {others.length > 0 && (
        <div className="toolbar">
          <select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} aria-label="Copy from store">
            <option value="">Copy pars from…</option>
            {others.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button type="button" className="secondary small" onClick={copy} disabled={!copyFrom}>
            Copy
          </button>
        </div>
      )}
      {items === null || !stock.loaded ? (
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
                    <span className="muted small">
                      {qty(Number(i.per_case))} {i.count_unit} per case
                    </span>
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={values[i.id] ?? ''}
                    onChange={(e) => setValues({ ...values, [i.id]: e.target.value })}
                    aria-label={`${i.name} par`}
                  />
                  <span className="unit">{i.count_unit}</span>
                </label>
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="sticky-foot">
        <button type="button" onClick={save} disabled={busy || !changed.length}>
          {busy ? 'Saving…' : changed.length ? `Save ${changed.length} ${changed.length === 1 ? 'change' : 'changes'}` : 'Saved'}
        </button>
        {message && <span className={message.ok ? 'notice' : 'error'}>{message.text}</span>}
      </div>
    </div>
  )
}
