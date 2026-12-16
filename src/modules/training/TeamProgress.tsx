import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useOrg } from '../../lib/org'
import { ROLE_LABELS } from '../../lib/roles'
import PageHead from '../../components/PageHead'
import { lessonState, pathProgress, pathsFor, shortDate, useTeam, useTraining } from './data'
import { ProgressBar } from './parts'

export default function TeamProgress() {
  const org = useOrg()
  const t = useTraining()
  const { team, loaded } = useTeam(true)
  const [store, setStore] = useState('')

  const rows = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10)
    return team
      .filter((m) => !store || m.store_id === store)
      .map((m) => {
        const paths = pathsFor(m, t.paths, t.assignments)
        let done = 0
        let total = 0
        let waiting = 0
        for (const p of paths) {
          const s = pathProgress(p, t.lessons, t.progress, m.id)
          done += s.done
          total += s.total
          waiting += s.waiting
        }
        const overdue = t.assignments.filter((a) => {
          const path = t.paths.find((p) => p.id === a.path_id)
          return a.person_id === m.id && path && a.due_date && a.due_date < today && pathProgress(path, t.lessons, t.progress, m.id).pct < 100
        })
        return { m, paths, done, total, waiting, overdue }
      })
  }, [team, store, t.paths, t.assignments, t.lessons, t.progress])

  // Lessons people marked done that still need someone to watch them.
  const queue = useMemo(() => {
    const ids = new Set(rows.map((r) => r.m.id))
    return t.progress
      .filter((p) => ids.has(p.person_id))
      .map((p) => ({ p, lesson: t.lessons.find((l) => l.id === p.lesson_id) }))
      .filter((x) => x.lesson && lessonState(x.lesson, x.p) === 'waiting')
      .sort((a, b) => (a.p.completed_at ?? '').localeCompare(b.p.completed_at ?? ''))
  }, [rows, t.progress, t.lessons])

  const storesWithPeople = org.stores.filter((s) => team.some((m) => m.store_id === s.id))
  const name = (id: string) => team.find((m) => m.id === id)?.name ?? ''

  if (!t.loaded || !loaded) return <p className="muted">Loading…</p>

  return (
    <section>
      <PageHead title="Team training" sub="Who's on track, and what's waiting for you to sign off." />
      {storesWithPeople.length > 1 && (
        <div className="toolbar">
          <select value={store} onChange={(e) => setStore(e.target.value)} aria-label="Store">
            <option value="">All my stores</option>
            {storesWithPeople.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="card">
        <h2>Waiting on sign-off ({queue.length})</h2>
        {queue.length === 0 ? (
          <p className="muted">Nothing waiting.</p>
        ) : (
          <ul className="list">
            {queue.map(({ p, lesson }) => (
              <li key={`${p.person_id}-${p.lesson_id}`}>
                <Link to={`/training/lesson/${lesson!.id}?person=${p.person_id}`} className="row">
                  <span className="row-main">
                    <strong>{name(p.person_id)}</strong>
                    <span className="muted small">
                      {lesson!.title} · marked done {shortDate(p.completed_at)}
                    </span>
                  </span>
                  <span className="pill ts-waiting">Sign off</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="card empty">Nobody to coach here yet. People show up once an owner adds them to your store on the Team page.</div>
      ) : (
        <div className="card grid-wrap">
          <table className="progress-grid">
            <thead>
              <tr>
                <th>Person</th>
                <th>Store</th>
                <th>Paths</th>
                <th>Progress</th>
                <th>Needs sign-off</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ m, paths, done, total, waiting, overdue }) => (
                <tr key={m.id}>
                  <td>
                    <Link to={`/training/team/${m.id}`}>
                      <strong>{m.name}</strong>
                    </Link>
                    <div className="muted small">{m.job_title || ROLE_LABELS[m.role]}</div>
                  </td>
                  <td>{org.storeName(m.store_id) || '—'}</td>
                  <td>
                    {paths.length ? paths.map((p) => p.title).join(', ') : <span className="muted">None</span>}
                    {overdue.length > 0 && <div className="error small">Overdue</div>}
                  </td>
                  <td className="pct">{total ? <ProgressBar done={done} total={total} small /> : <span className="muted">—</span>}</td>
                  <td>{waiting || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
