import { useEffect, useState } from 'react'
import type { Store } from '../../lib/org'
import { supabase } from '../../lib/supabase'
import type { Settings } from './financials'

export type Codes = { store_id: string; books_code: string | null; alta_site_id: string | null }[]

type Msg = { ok: boolean; text: string } | null

// Red-flag limits, and how the CPA and Altametrics number our stores.
export default function FinSettings({ stores, codes, settings, onSaved }: { stores: Store[]; codes: Codes; settings: Settings; onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  const [limits, setLimits] = useState({ sales: '', dollars: '', cogs: '' })
  const [draft, setDraft] = useState<Record<string, { books: string; alta: string }>>({})
  const [msg, setMsg] = useState<Msg>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setLimits({ sales: String(settings.sales_tolerance_pct), dollars: String(settings.dollars_tolerance), cogs: String(settings.cogs_goal_pct) })
  }, [settings])

  const code = (id: string, k: 'books' | 'alta') => {
    if (draft[id]) return draft[id][k]
    const c = codes.find((x) => x.store_id === id)
    return (k === 'books' ? c?.books_code : c?.alta_site_id) ?? ''
  }
  const edit = (id: string, k: 'books' | 'alta', v: string) => setDraft({ ...draft, [id]: { books: code(id, 'books'), alta: code(id, 'alta'), [k]: v } })

  async function save() {
    setMsg(null)
    const n = (s: string) => Number(s.replace(/[$,%\s]/g, ''))
    const l = { sales_tolerance_pct: n(limits.sales), dollars_tolerance: n(limits.dollars), cogs_goal_pct: n(limits.cogs) }
    if (Object.values(l).some((v) => !Number.isFinite(v) || v < 0)) return setMsg({ ok: false, text: 'Limits must be numbers, 0 or more.' })
    setSaving(true)
    const a = await supabase.from('numbers_check_settings').update(l).eq('id', true)
    const rows = Object.entries(draft).map(([store_id, d]) => ({ store_id, books_code: d.books.trim() || null, alta_site_id: d.alta.trim() || null }))
    const b = rows.length ? await supabase.from('numbers_store_codes').upsert(rows, { onConflict: 'store_id' }) : { error: null }
    setSaving(false)
    const error = a.error ?? b.error
    if (error) return setMsg({ ok: false, text: error.message.includes('duplicate') ? 'Each code can belong to only one store.' : error.message })
    setDraft({})
    setMsg({ ok: true, text: 'Saved.' })
    onSaved()
  }

  return (
    <div className="card">
      <div className="card-head">
        <h2>Limits and store codes</h2>
        <button type="button" className="secondary small" onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'Show'}
        </button>
      </div>
      {open && (
        <>
          <div className="num-form">
            <label>
              Sales gap that turns red (%)
              <input inputMode="decimal" value={limits.sales} onChange={(e) => setLimits({ ...limits, sales: e.target.value })} />
            </label>
            <label>
              Dollar gap that turns red ($)
              <input inputMode="decimal" value={limits.dollars} onChange={(e) => setLimits({ ...limits, dollars: e.target.value })} />
            </label>
            <label>
              COGS goal (%)
              <input inputMode="decimal" value={limits.cogs} onChange={(e) => setLimits({ ...limits, cogs: e.target.value })} />
            </label>
          </div>
          <div className="num-table-wrap">
            <table className="num-table">
              <thead>
                <tr>
                  <th>Store</th>
                  <th>CPA store number</th>
                  <th>Altametrics Site ID</th>
                </tr>
              </thead>
              <tbody>
                {stores.map((s) => (
                  <tr key={s.id}>
                    <td>{s.name}</td>
                    <td>
                      <input value={code(s.id, 'books')} onChange={(e) => edit(s.id, 'books', e.target.value)} placeholder="701" aria-label={`${s.name} CPA store number`} />
                    </td>
                    <td>
                      <input value={code(s.id, 'alta')} onChange={(e) => edit(s.id, 'alta', e.target.value)} placeholder="900002" aria-label={`${s.name} Altametrics site ID`} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="num-actions">
            <button type="button" disabled={saving} onClick={save}>
              {saving ? 'Saving…' : 'Save limits and codes'}
            </button>
            {msg && <span className={msg.ok ? 'notice' : 'error'}>{msg.text}</span>}
          </div>
        </>
      )}
    </div>
  )
}
