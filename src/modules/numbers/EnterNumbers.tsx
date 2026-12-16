import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { useOrg } from '../../lib/org'
import { supabase } from '../../lib/supabase'
import PageHead from '../../components/PageHead'
import { addWeeks, canEnter, cents, CSV_TEMPLATE, lastFullWeek, mondayOf, parseCsv, WEEK_COLUMNS, weekLabel, type CsvLine, type WeekRow } from './data'

const RECENT_WEEKS = 10

type Form = { net_sales: string; transactions: string; labor_hours: string; labor_cost: string; note: string }
const EMPTY: Form = { net_sales: '', transactions: '', labor_hours: '', labor_cost: '', note: '' }

// Weekly entry for one store, and a CSV upload for owners and DMs.
export default function EnterNumbers() {
  const { profile } = useAuth()
  const org = useOrg()
  const [params] = useSearchParams()
  const stores = profile ? org.stores.filter((s) => s.active !== false && canEnter(profile, s)) : []
  const [store, setStore] = useState(params.get('store') ?? '')
  const [week, setWeek] = useState(params.get('week') ?? lastFullWeek())
  const [form, setForm] = useState<Form>(EMPTY)
  const [existing, setExisting] = useState<WeekRow | null>(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const storeId = store || stores[0]?.id || ''

  useEffect(() => {
    if (!storeId) return
    let live = true
    setMessage(null)
    supabase
      .from('store_weekly_numbers')
      .select(WEEK_COLUMNS)
      .eq('store_id', storeId)
      .eq('week_start', week)
      .maybeSingle()
      .then(({ data }) => {
        if (!live) return
        const row = data as WeekRow | null
        setExisting(row)
        setForm(
          row
            ? {
                net_sales: String(row.net_sales ?? ''),
                transactions: row.transactions == null ? '' : String(row.transactions),
                labor_hours: row.labor_hours == null ? '' : String(row.labor_hours),
                labor_cost: row.labor_cost == null ? '' : String(row.labor_cost),
                note: row.note ?? '',
              }
            : EMPTY,
        )
      })
    return () => {
      live = false
    }
  }, [storeId, week])

  if (!profile) return null
  const weekOptions = Array.from({ length: RECENT_WEEKS }, (_, i) => addWeeks(lastFullWeek(), 1 - i))
  if (!weekOptions.includes(week)) weekOptions.push(week)
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })
  const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(/[$,]/g, '')))

  async function save(e: FormEvent) {
    e.preventDefault()
    const values = { net_sales: num(form.net_sales), transactions: num(form.transactions), labor_hours: num(form.labor_hours), labor_cost: num(form.labor_cost) }
    if (values.net_sales == null) return setMessage({ ok: false, text: 'Enter net sales.' })
    if (Object.values(values).some((v) => v != null && (!Number.isFinite(v) || v < 0))) return setMessage({ ok: false, text: 'Numbers only, no negatives.' })
    if (values.transactions != null && !Number.isInteger(values.transactions)) return setMessage({ ok: false, text: 'Transactions must be a whole number.' })
    setSaving(true)
    const { error } = await supabase
      .from('store_weekly_numbers')
      .upsert({ store_id: storeId, week_start: week, ...values, note: form.note.trim() || null, source: 'manual' }, { onConflict: 'store_id,week_start' })
    setSaving(false)
    setMessage(error ? { ok: false, text: error.message } : { ok: true, text: `Saved ${org.storeName(storeId)} for ${weekLabel(week)}.` })
  }

  const sales = num(form.net_sales)
  const labor = num(form.labor_cost)
  const livePct = sales && labor != null ? (labor / sales) * 100 : null

  return (
    <section>
      <PageHead title="Enter numbers" sub="One store, one week. Use the totals from the POS and payroll reports." />
      {stores.length === 0 && <div className="card empty">You don't have a store to enter numbers for. Ask an owner to set your store or district on the Team page.</div>}

      {stores.length > 0 && (
        <form className="card" onSubmit={save}>
          <div className="num-form">
            <label>
              Store
              <select value={storeId} onChange={(e) => setStore(e.target.value)}>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Week
              <select value={week} onChange={(e) => setWeek(e.target.value)}>
                {weekOptions.map((w) => (
                  <option key={w} value={w}>
                    {weekLabel(w)}
                    {w === lastFullWeek() ? ' (last week)' : w > lastFullWeek() ? ' (this week, so far)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Net sales ($)
              <input inputMode="decimal" value={form.net_sales} onChange={set('net_sales')} placeholder="18250.40" required />
            </label>
            <label>
              Transactions
              <input inputMode="numeric" value={form.transactions} onChange={set('transactions')} placeholder="3120" />
            </label>
            <label>
              Labor hours
              <input inputMode="decimal" value={form.labor_hours} onChange={set('labor_hours')} placeholder="410.5" />
            </label>
            <label>
              Labor cost ($)
              <input inputMode="decimal" value={form.labor_cost} onChange={set('labor_cost')} placeholder="5120.75" />
            </label>
            <label className="wide">
              Note (optional)
              <input value={form.note} onChange={set('note')} placeholder="Closed early Tuesday for weather" />
            </label>
          </div>
          <div className="num-actions">
            <button type="submit" disabled={saving}>
              {saving ? 'Saving…' : existing ? 'Update this week' : 'Save this week'}
            </button>
            {livePct != null && Number.isFinite(livePct) && <span className="muted">Labor {livePct.toFixed(1)}% of sales</span>}
            {existing && (
              <span className="muted small">
                Last saved {new Date(existing.updated_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} by {org.personName(existing.entered_by) || 'someone'}
              </span>
            )}
          </div>
          {message && <p className={message.ok ? 'notice' : 'error'}>{message.text}</p>}
        </form>
      )}

      {(profile.role === 'owner' || profile.role === 'dm') && stores.length > 0 && <CsvUpload />}
    </section>
  )
}

function CsvUpload() {
  const { profile } = useAuth()
  const org = useOrg()
  const [lines, setLines] = useState<CsvLine[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [saving, setSaving] = useState(false)

  if (!profile) return null
  const allowed = new Set(org.stores.filter((s) => canEnter(profile, s)).map((s) => s.id))

  async function pick(file: File | undefined) {
    setResult(null)
    if (!file) return
    const text = await file.text()
    const { lines: parsed, headerProblem } = parseCsv(text, org.stores)
    for (const l of parsed) if (!l.problem && l.store_id && !allowed.has(l.store_id)) l.problem = "Not one of your stores"
    const seen = new Set<string>()
    for (const l of parsed) {
      const k = `${l.store_id}|${l.week_start}`
      if (!l.problem && seen.has(k)) l.problem = 'Same store and week twice in the file'
      seen.add(k)
    }
    setProblem(headerProblem)
    setLines(parsed)
  }

  const good = (lines ?? []).filter((l) => !l.problem)

  async function upload() {
    if (!good.length) return
    setSaving(true)
    const { error } = await supabase.from('store_weekly_numbers').upsert(
      good.map((l) => ({
        store_id: l.store_id!,
        week_start: l.week_start!,
        net_sales: l.net_sales!,
        transactions: l.transactions == null ? null : Math.round(l.transactions),
        labor_hours: l.labor_hours,
        labor_cost: l.labor_cost,
        source: 'csv' as const,
      })),
      { onConflict: 'store_id,week_start' },
    )
    setSaving(false)
    if (error) setResult({ ok: false, text: error.message })
    else {
      setResult({ ok: true, text: `Saved ${good.length} store-week${good.length === 1 ? '' : 's'}. Existing weeks were replaced.` })
      setLines(null)
    }
  }

  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(CSV_TEMPLATE)}`

  return (
    <div className="card">
      <div className="card-head">
        <h2>Upload a CSV</h2>
        <a href={template} download="store-numbers-template.csv" className="small">
          Download the template
        </a>
      </div>
      <p className="muted small">
        Columns: store, week_start, net_sales, transactions, labor_hours, labor_cost. Store can be the name ("Nampa" or "Swig Nampa"). Any date in the week works; it snaps to that Monday. Rows for a store and week that already exist are replaced.
      </p>
      <input type="file" accept=".csv,text/csv" onChange={(e) => pick(e.target.files?.[0])} />
      {problem && <p className="error">{problem}</p>}
      {lines && lines.length > 0 && (
        <div className="num-table-wrap">
          <table className="num-table">
            <thead>
              <tr>
                <th>Row</th>
                <th>Store</th>
                <th>Week</th>
                <th>Net sales</th>
                <th>Trans.</th>
                <th>Labor hrs</th>
                <th>Labor $</th>
                <th>Check</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.line} className={l.problem ? 'num-csv-bad' : ''}>
                  <td>{l.line}</td>
                  <td>{l.store_id ? org.storeName(l.store_id) : l.storeText}</td>
                  <td>{l.week_start ? weekLabel(mondayOf(l.week_start)) : '–'}</td>
                  <td>{cents(l.net_sales)}</td>
                  <td>{l.transactions ?? '–'}</td>
                  <td>{l.labor_hours ?? '–'}</td>
                  <td>{cents(l.labor_cost)}</td>
                  <td>{l.problem ? <span className="num-flag">{l.problem}</span> : <span className="num-good">OK</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {lines && (
        <div className="num-actions">
          <button type="button" disabled={!good.length || saving} onClick={upload}>
            {saving ? 'Saving…' : `Save ${good.length} good row${good.length === 1 ? '' : 's'}`}
          </button>
          {good.length < lines.length && <span className="muted small">Rows marked in red are skipped.</span>}
        </div>
      )}
      {result && <p className={result.ok ? 'notice' : 'error'}>{result.text}</p>}
    </div>
  )
}
