import { useCallback, useEffect, useState } from 'react'
import { useOrg } from '../../lib/org'
import { supabase } from '../../lib/supabase'
import PageHead from '../../components/PageHead'
import { addWeeks, goalFor, lastFullWeek, weekLabel, type Goal } from './data'

type Draft = Record<string, { sales: string; labor: string }>

// Owners set a weekly sales goal and a labor % target per store. A change
// starts on the chosen Monday; earlier weeks keep the goal they had.
export default function Goals() {
  const org = useOrg()
  const [goals, setGoals] = useState<Goal[]>([])
  const [draft, setDraft] = useState<Draft>({})
  const [from, setFrom] = useState(addWeeks(lastFullWeek(), 1))
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('store_goals').select('store_id, effective_from, weekly_sales_goal, labor_pct_target')
    setGoals(((data ?? []) as Goal[]).map((g) => ({ ...g, weekly_sales_goal: g.weekly_sales_goal == null ? null : Number(g.weekly_sales_goal), labor_pct_target: g.labor_pct_target == null ? null : Number(g.labor_pct_target) })))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const stores = org.stores.filter((s) => s.active !== false)
  const current = (id: string) => goalFor(goals, id, from)
  const value = (id: string, k: 'sales' | 'labor') => {
    if (draft[id]?.[k] != null) return draft[id][k]
    const g = current(id)
    const v = k === 'sales' ? g?.weekly_sales_goal : g?.labor_pct_target
    return v == null ? '' : String(v)
  }
  const edit = (id: string, k: 'sales' | 'labor', v: string) => setDraft({ ...draft, [id]: { sales: value(id, 'sales'), labor: value(id, 'labor'), [k]: v } })

  async function save() {
    const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(/[$,%]/g, '')))
    const rows = Object.entries(draft).map(([store_id, d]) => ({ store_id, effective_from: from, weekly_sales_goal: num(d.sales), labor_pct_target: num(d.labor) }))
    if (!rows.length) return setMessage({ ok: false, text: 'Nothing changed.' })
    if (rows.some((r) => [r.weekly_sales_goal, r.labor_pct_target].some((v) => v != null && (!Number.isFinite(v) || v < 0)))) return setMessage({ ok: false, text: 'Numbers only, no negatives.' })
    if (rows.some((r) => r.labor_pct_target != null && r.labor_pct_target > 100)) return setMessage({ ok: false, text: 'Labor target is a percent, 0 to 100.' })
    setSaving(true)
    const { error } = await supabase.from('store_goals').upsert(rows, { onConflict: 'store_id,effective_from' })
    setSaving(false)
    if (error) return setMessage({ ok: false, text: error.message })
    setDraft({})
    setMessage({ ok: true, text: `Saved goals for ${rows.length} store${rows.length === 1 ? '' : 's'}, starting ${weekLabel(from)}.` })
    load()
  }

  const fromOptions = Array.from({ length: 8 }, (_, i) => addWeeks(lastFullWeek(), i - 3))

  return (
    <section>
      <PageHead title="Goals" sub="Weekly sales goal and labor % target for each store. Owners only." />
      <div className="card">
        <label className="inline">
          Starting the week of
          <select value={from} onChange={(e) => { setFrom(e.target.value); setDraft({}) }}>
            {fromOptions.map((w) => (
              <option key={w} value={w}>
                {weekLabel(w)}
              </option>
            ))}
          </select>
        </label>
        <div className="num-table-wrap">
          <table className="num-table">
            <thead>
              <tr>
                <th>Store</th>
                <th>Weekly sales goal ($)</th>
                <th>Labor target (%)</th>
              </tr>
            </thead>
            <tbody>
              {org.districts.map((d) => {
                const list = stores.filter((s) => s.district_id === d.id)
                if (!list.length) return null
                return [
                  <tr key={d.id} className="num-district">
                    <td colSpan={3}>{d.name}</td>
                  </tr>,
                  ...list.map((s) => (
                    <tr key={s.id}>
                      <td>{s.name}</td>
                      <td>
                        <input inputMode="decimal" value={value(s.id, 'sales')} onChange={(e) => edit(s.id, 'sales', e.target.value)} aria-label={`${s.name} weekly sales goal`} />
                      </td>
                      <td>
                        <input inputMode="decimal" value={value(s.id, 'labor')} onChange={(e) => edit(s.id, 'labor', e.target.value)} aria-label={`${s.name} labor target`} />
                      </td>
                    </tr>
                  )),
                ]
              })}
            </tbody>
          </table>
        </div>
        <div className="num-actions">
          <button type="button" disabled={saving || !Object.keys(draft).length} onClick={save}>
            {saving ? 'Saving…' : 'Save goals'}
          </button>
        </div>
        {message && <p className={message.ok ? 'notice' : 'error'}>{message.text}</p>}
      </div>
    </section>
  )
}
