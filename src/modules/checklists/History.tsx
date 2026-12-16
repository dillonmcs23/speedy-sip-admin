import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { useOrg } from '../../lib/org'
import { supabase } from '../../lib/supabase'
import PageHead from '../../components/PageHead'
import {
  addDays,
  checklistStores,
  idahoDate,
  niceDate,
  onTime,
  RUN_COLUMNS,
  statusOf,
  STATUS_LABEL,
  TEMPLATE_COLUMNS,
  templatesFor,
  type Run,
  type Template,
} from './data'

// Completion by store over the last 7 or 30 full days (today not counted).
export default function History() {
  const { profile } = useAuth()
  const org = useOrg()
  const [days, setDays] = useState(7)
  const [store, setStore] = useState('')
  const [templates, setTemplates] = useState<Template[] | null>(null)
  const [runs, setRuns] = useState<Run[]>([])

  const end = addDays(idahoDate(), -1)
  const start = addDays(end, -(days - 1))
  const dates = useMemo(() => Array.from({ length: days }, (_, i) => addDays(end, -i)), [days, end])

  useEffect(() => {
    supabase
      .from('checklist_templates')
      .select(TEMPLATE_COLUMNS)
      .then(({ data }) => setTemplates((data ?? []) as Template[]))
  }, [])

  useEffect(() => {
    supabase
      .from('checklist_runs')
      .select(RUN_COLUMNS)
      .gte('run_date', start)
      .lte('run_date', end)
      .limit(5000)
      .then(({ data }) => setRuns((data ?? []) as Run[]))
  }, [start, end])

  const stores = useMemo(() => (profile ? checklistStores(profile, org.stores) : []), [profile, org.stores])

  const rows = useMemo(() => {
    if (!templates) return []
    return stores.map((s) => {
      let expected = 0
      let finished = 0
      let ontime = 0
      let signed = 0
      for (const d of dates) {
        for (const t of templatesFor(templates, s, d)) {
          expected++
          const r = runs.find((x) => x.template_id === t.id && x.store_id === s.id && x.run_date === d)
          if (r?.completed_at) finished++
          if (r && onTime(t, r)) ontime++
          if (r?.signed_off_at) signed++
        }
      }
      return { store: s, expected, finished, ontime, signed }
    })
  }, [templates, stores, dates, runs])

  if (!profile) return null
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
  const picked = stores.find((s) => s.id === store) ?? (stores.length === 1 ? stores[0] : undefined)

  return (
    <section>
      <PageHead title="Checklist history" sub={`${niceDate(start)} to ${niceDate(end)}`}>
        <Link to="/checklists" className="button secondary small">
          Today
        </Link>
      </PageHead>
      <div className="toolbar">
        <div className="tabs" role="tablist">
          {[7, 30].map((n) => (
            <button key={n} type="button" role="tab" aria-selected={days === n} onClick={() => setDays(n)}>
              Last {n} days
            </button>
          ))}
        </div>
        {stores.length > 1 && (
          <select value={store} onChange={(e) => setStore(e.target.value)} aria-label="Store">
            <option value="">Pick a store for day by day</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {!templates ? (
        <p className="muted">Loading…</p>
      ) : (
        <div className="card">
          <div className="cl-rate-head muted small">
            <span>Store</span>
            <span>Finished</span>
            <span>On time · signed off</span>
          </div>
          {rows.map((r) => (
            <button
              key={r.store.id}
              type="button"
              className="plain bar-row cl-rate"
              onClick={() => setStore(r.store.id)}
              aria-pressed={picked?.id === r.store.id}
            >
              <span>{r.store.name}</span>
              <span className="bar" title={`${r.finished} of ${r.expected}`}>
                <span style={{ width: `${pct(r.finished, r.expected)}%` }} />
              </span>
              <span className="small">
                <strong>{pct(r.finished, r.expected)}%</strong> · {pct(r.ontime, r.expected)}% · {pct(r.signed, r.expected)}%
              </span>
            </button>
          ))}
        </div>
      )}

      {templates && picked && (
        <div className="card">
          <h2>{picked.name}, day by day</h2>
          <ul className="list">
            {dates.map((d) => {
              const list = templatesFor(templates, picked, d)
              return (
                <li key={d} className="row">
                  <span className="row-main">
                    <strong>{niceDate(d)}</strong>
                  </span>
                  <span className="cl-day">
                    {list.length === 0 && <span className="muted small">No checklists</span>}
                    {list.map((t) => {
                      const r = runs.find((x) => x.template_id === t.id && x.store_id === picked.id && x.run_date === d)
                      const st = statusOf(t, d, r)
                      const late = r?.completed_at && !onTime(t, r)
                      return (
                        <Link
                          key={t.id}
                          to={`/checklists/${picked.id}/${d}/${t.id}`}
                          className={`pill cl-pill-${late ? 'late' : st}`}
                          title={STATUS_LABEL[st]}
                        >
                          {t.name}: {late ? 'Done late' : STATUS_LABEL[st]}
                        </Link>
                      )
                    })}
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}
