import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { useOrg } from '../../lib/org'
import PageHead from '../../components/PageHead'
import {
  addDays,
  canSetWages,
  fmtHours,
  fmtWeek,
  LABOR_TARGET,
  money,
  mondayOf,
  pct,
  scheduleStores,
  today,
  type LaborRow,
  type SchedPerson,
} from './data'

const WEEKS_BACK = 6

export default function Labor() {
  const { profile } = useAuth()
  const org = useOrg()
  const thisWeek = mondayOf(today())
  const [fromWeek, setFromWeek] = useState(addDays(thisWeek, -7 * (WEEKS_BACK - 1)))
  const toWeek = addDays(fromWeek, 7 * WEEKS_BACK)
  const [rows, setRows] = useState<LaborRow[] | null>(null)
  const [sales, setSales] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)

  const stores = useMemo(() => (profile ? scheduleStores(profile, org.stores).filter((s) => s.open) : []), [profile, org.stores])
  const weeks = useMemo(() => Array.from({ length: WEEKS_BACK + 1 }, (_, i) => addDays(toWeek, -7 * i)), [toWeek])

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('labor_summary', { from_week: fromWeek, to_week: toWeek })
    if (error) setError(error.message)
    setRows((data ?? []) as LaborRow[])
    setSales({})
  }, [fromWeek, toWeek])

  useEffect(() => {
    load()
  }, [load])

  const key = (store: string, week: string) => `${store}|${week}`

  async function saveSales(store: string, week: string) {
    const raw = sales[key(store, week)]
    if (raw === undefined) return
    setError(null)
    const n = Number(raw.replace(/[$,\s]/g, ''))
    const res =
      raw.trim() === ''
        ? await supabase.from('labor_sales').delete().eq('store_id', store).eq('week_start', week)
        : Number.isFinite(n) && n >= 0
          ? await supabase.from('labor_sales').upsert({ store_id: store, week_start: week, net_sales: n })
          : null
    if (!res) return setError('Sales has to be a number.')
    if (res.error) return setError(res.error.message)
    load()
  }

  if (!profile) return null

  return (
    <section>
      <PageHead title="Labor" sub={`Scheduled labor against weekly net sales. Over ${pct(LABOR_TARGET)} shows in red.`} />
      <div className="toolbar">
        <div className="week-nav">
          <button type="button" className="secondary small" onClick={() => setFromWeek(addDays(fromWeek, -7 * WEEKS_BACK))} aria-label="Earlier weeks">
            ‹
          </button>
          <strong>
            {fmtWeek(fromWeek).split(' – ')[0]} – {fmtWeek(toWeek).split(' – ')[1]}
          </strong>
          <button type="button" className="secondary small" onClick={() => setFromWeek(addDays(fromWeek, 7 * WEEKS_BACK))} aria-label="Later weeks">
            ›
          </button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {rows === null ? (
        <p className="muted">Loading…</p>
      ) : (
        weeks.map((w) => {
          const weekRows = stores.map((s) => ({ store: s, row: rows.find((r) => r.store_id === s.id && r.week_start === w) }))
          const cost = weekRows.reduce((t, x) => t + (x.row?.cost ?? 0), 0)
          const netSales = weekRows.reduce((t, x) => t + (x.row?.net_sales ?? 0), 0)
          return (
            <div key={w} className="card">
              <div className="card-head">
                <h2>
                  Week of {fmtWeek(w)}
                  {w === thisWeek && <span className="pill">This week</span>}
                </h2>
                <span className="muted small">
                  {money(cost)} labor{netSales ? ` · ${pct(cost / netSales)} of ${money(netSales)}` : ''}
                </span>
              </div>
              <div className="sched-scroll">
                <table className="labor-table">
                  <thead>
                    <tr>
                      <th scope="col">Store</th>
                      <th scope="col">Schedule</th>
                      <th scope="col">Hours</th>
                      <th scope="col">Labor cost</th>
                      <th scope="col">Net sales</th>
                      <th scope="col">Labor %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {weekRows.map(({ store, row }) => {
                      const k = key(store.id, w)
                      const ratio = row?.net_sales ? row.cost / row.net_sales : null
                      return (
                        <tr key={store.id}>
                          <th scope="row">{store.name}</th>
                          <td>
                            {row?.status ? (
                              <span className={`pill ${row.status === 'published' ? 'st-fixed' : 'st-ack'}`}>{row.status === 'published' ? 'Published' : 'Draft'}</span>
                            ) : (
                              <span className="muted">None</span>
                            )}
                          </td>
                          <td>{row ? fmtHours(row.hours) : ''}</td>
                          <td>
                            {row ? money(row.cost) : ''}
                            {row && row.unrated_hours > 0 && <span className="muted small" title="Hours for people with no wage set"> +{fmtHours(row.unrated_hours)} no wage</span>}
                          </td>
                          <td>
                            <input
                              className="money-input"
                              inputMode="decimal"
                              aria-label={`${store.name} net sales`}
                              placeholder="$"
                              value={sales[k] ?? (row?.net_sales != null ? String(row.net_sales) : '')}
                              onChange={(e) => setSales((x) => ({ ...x, [k]: e.target.value }))}
                              onBlur={() => saveSales(store.id, w)}
                              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                            />
                          </td>
                          <td className={ratio !== null && ratio > LABOR_TARGET ? 'over' : undefined}>{ratio !== null ? pct(ratio) : ''}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )
        })
      )}
      {canSetWages(profile.role) && <Wages />}
    </section>
  )
}

// Owners and DMs set hourly wages. Labor cost uses these.
function Wages() {
  const org = useOrg()
  const [people, setPeople] = useState<SchedPerson[]>([])
  const [rates, setRates] = useState<Record<string, number>>({})
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)

  const load = useCallback(async () => {
    const [p, r] = await Promise.all([supabase.rpc('schedule_people'), supabase.from('labor_rates').select('profile_id, hourly_rate')])
    setPeople((p.data ?? []) as SchedPerson[])
    setRates(Object.fromEntries(((r.data ?? []) as { profile_id: string; hourly_rate: number }[]).map((x) => [x.profile_id, Number(x.hourly_rate)])))
    setEdits({})
  }, [])

  useEffect(() => {
    if (open) load()
  }, [open, load])

  async function save(id: string) {
    const raw = edits[id]
    if (raw === undefined) return
    setError(null)
    const n = Number(raw.replace(/[$,\s]/g, ''))
    const res =
      raw.trim() === ''
        ? await supabase.from('labor_rates').delete().eq('profile_id', id)
        : Number.isFinite(n) && n >= 0
          ? await supabase.from('labor_rates').upsert({ profile_id: id, hourly_rate: n })
          : null
    if (!res) return setError('Wage has to be a number.')
    if (res.error) return setError(res.error.message)
    load()
  }

  const missing = people.filter((p) => rates[p.id] === undefined).length

  return (
    <div className="card">
      <div className="card-head">
        <h2>Wages</h2>
        <button type="button" className="secondary small" onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'Show wages'}
        </button>
      </div>
      <p className="muted small">Only owners and district managers see this. GMs see store totals only.</p>
      {open && (
        <>
          {error && <p className="error">{error}</p>}
          {missing > 0 && <p className="warn-text">{missing} {missing === 1 ? 'person has' : 'people have'} no wage set.</p>}
          <ul className="list">
            {people.map((p) => (
              <li key={p.id} className="row">
                <span className="row-main">
                  <strong>{p.name}</strong>
                  <span className="muted">{org.storeName(p.store_id)}</span>
                </span>
                <label className="inline">
                  $
                  <input
                    className="money-input"
                    inputMode="decimal"
                    aria-label={`${p.name} hourly wage`}
                    value={edits[p.id] ?? (rates[p.id] !== undefined ? rates[p.id].toFixed(2) : '')}
                    onChange={(e) => setEdits((x) => ({ ...x, [p.id]: e.target.value }))}
                    onBlur={() => save(p.id)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                  />
                  /hr
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
