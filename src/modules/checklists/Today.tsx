import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { useOrg, type Store } from '../../lib/org'
import { supabase } from '../../lib/supabase'
import PageHead from '../../components/PageHead'
import {
  addDays,
  canEditTemplates,
  checklistStores,
  idahoDate,
  niceDate,
  niceTime,
  RUN_COLUMNS,
  SHIFTS,
  statusOf,
  STATUS_LABEL,
  TEMPLATE_COLUMNS,
  templatesFor,
  type Run,
  type Template,
} from './data'

type Progress = Record<string, { required: number; done: number }>

export default function Today() {
  const { profile } = useAuth()
  const org = useOrg()
  const today = idahoDate()
  const [date, setDate] = useState(today)
  const [templates, setTemplates] = useState<Template[] | null>(null)
  const [runs, setRuns] = useState<Run[]>([])
  const [required, setRequired] = useState<Record<string, string[]>>({})
  const [doneByRun, setDoneByRun] = useState<Record<string, Set<string>>>({})
  const [store, setStore] = useState('')

  const stores = useMemo(() => (profile ? checklistStores(profile, org.stores) : []), [profile, org.stores])

  useEffect(() => {
    supabase
      .from('checklist_templates')
      .select(TEMPLATE_COLUMNS)
      .eq('active', true)
      .then(({ data }) => setTemplates((data ?? []) as Template[]))
    supabase
      .from('checklist_tasks')
      .select('id, template_id, required')
      .eq('required', true)
      .then(({ data }) => {
        const map: Record<string, string[]> = {}
        for (const t of data ?? []) (map[t.template_id] ??= []).push(t.id)
        setRequired(map)
      })
  }, [])

  useEffect(() => {
    let live = true
    supabase
      .from('checklist_runs')
      .select(RUN_COLUMNS)
      .eq('run_date', date)
      .then(async ({ data }) => {
        const list = (data ?? []) as Run[]
        const ids = list.map((r) => r.id)
        const done: Record<string, Set<string>> = {}
        if (ids.length) {
          const { data: entries } = await supabase.from('checklist_entries').select('run_id, task_id').in('run_id', ids)
          for (const e of entries ?? []) (done[e.run_id] ??= new Set()).add(e.task_id)
        }
        if (live) {
          setRuns(list)
          setDoneByRun(done)
        }
      })
    return () => {
      live = false
    }
  }, [date])

  if (!profile) return null

  const progress: Progress = {}
  for (const r of runs) {
    const req = required[r.template_id] ?? []
    const done = doneByRun[r.id] ?? new Set()
    progress[r.id] = { required: req.length, done: req.filter((id) => done.has(id)).length }
  }

  const runFor = (t: Template, s: Store) => runs.find((r) => r.template_id === t.id && r.store_id === s.id)
  const shown = store ? stores.filter((s) => s.id === store) : stores
  const single = shown.length === 1

  let total = 0
  let finished = 0
  for (const s of shown) {
    for (const t of templatesFor(templates ?? [], s, date)) {
      total++
      const st = statusOf(t, date, runFor(t, s))
      if (st === 'done' || st === 'signed') finished++
    }
  }

  return (
    <section>
      <PageHead
        title="Checklists"
        sub={single ? `${shown[0].name} · ${niceDate(date)}` : `${niceDate(date)} · ${finished} of ${total} finished`}
      >
        <Link to="/checklists/history" className="button secondary small">
          History
        </Link>
        {canEditTemplates(profile) && (
          <Link to="/checklists/templates" className="button secondary small">
            Edit lists
          </Link>
        )}
      </PageHead>

      <div className="toolbar">
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={date === today} onClick={() => setDate(today)}>
            Today
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={date === addDays(today, -1)}
            onClick={() => setDate(addDays(today, -1))}
          >
            Yesterday
          </button>
        </div>
        {stores.length > 1 && (
          <select value={store} onChange={(e) => setStore(e.target.value)} aria-label="Store">
            <option value="">All my stores</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {!templates || !org.loaded ? (
        <p className="muted">Loading…</p>
      ) : shown.length === 0 ? (
        <div className="card empty">You're not set up at a store yet. Ask your manager to add your store on the Team page.</div>
      ) : single ? (
        <StoreDay
          store={shown[0]}
          date={date}
          templates={templatesFor(templates, shown[0], date)}
          runFor={runFor}
          progress={progress}
          required={required}
        />
      ) : (
        <Board stores={shown} date={date} templates={templates} runFor={runFor} progress={progress} />
      )}
    </section>
  )
}

function StoreDay({
  store,
  date,
  templates,
  runFor,
  progress,
  required,
}: {
  store: Store
  date: string
  templates: Template[]
  runFor: (t: Template, s: Store) => Run | undefined
  progress: Progress
  required: Record<string, string[]>
}) {
  if (!templates.length) return <div className="card empty">No checklists for this day.</div>
  return (
    <div className="cl-cards">
      {templates.map((t) => {
        const run = runFor(t, store)
        const st = statusOf(t, date, run)
        const p = run ? progress[run.id] : { required: required[t.id]?.length ?? 0, done: 0 }
        const pct = p && p.required ? Math.round((p.done / p.required) * 100) : st === 'todo' ? 0 : 100
        return (
          <Link key={t.id} to={`/checklists/${store.id}/${date}/${t.id}`} className={`card cl-card cl-${st}`}>
            <div className="card-head">
              <strong>{t.name}</strong>
              <span className={`pill cl-pill-${st}`}>{STATUS_LABEL[st]}</span>
            </div>
            <div className="bar">
              <span style={{ width: `${pct}%` }} />
            </div>
            <span className="muted small">
              {p ? `${p.done} of ${p.required} required done` : ''}
              {t.due_time && ` · due ${niceTime(t.due_time)}`}
            </span>
          </Link>
        )
      })}
    </div>
  )
}

function Board({
  stores,
  date,
  templates,
  runFor,
  progress,
}: {
  stores: Store[]
  date: string
  templates: Template[]
  runFor: (t: Template, s: Store) => Run | undefined
  progress: Progress
}) {
  const rows = stores.map((s) => ({ store: s, list: templatesFor(templates, s, date) }))
  const shifts = Array.from(new Set(rows.flatMap((r) => r.list.map((t) => t.shift))))
  return (
    <div className="card cl-board-wrap">
      <table className="cl-board">
        <thead>
          <tr>
            <th>Store</th>
            {shifts.map((sh) => (
              <th key={sh}>{SHIFTS[sh]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ store, list }) => (
            <tr key={store.id}>
              <th scope="row">{store.name}</th>
              {shifts.map((sh) => (
                <td key={sh}>
                  {list
                    .filter((t) => t.shift === sh)
                    .map((t) => {
                      const run = runFor(t, store)
                      const st = statusOf(t, date, run)
                      const p = run && progress[run.id]
                      return (
                        <Link
                          key={t.id}
                          to={`/checklists/${store.id}/${date}/${t.id}`}
                          className={`cl-cell cl-pill-${st}`}
                          title={`${t.name}: ${STATUS_LABEL[st]}`}
                        >
                          {list.filter((x) => x.shift === sh).length > 1 && <span>{t.name}</span>}
                          <strong>{STATUS_LABEL[st]}</strong>
                          {p && st === 'started' && <span>{p.done}/{p.required}</span>}
                          {p && st === 'late' && <span>{p.done}/{p.required}</span>}
                        </Link>
                      )
                    })}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
