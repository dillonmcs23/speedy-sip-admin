import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { useOrg } from '../../lib/org'
import { ROLE_LABELS } from '../../lib/roles'
import { supabase } from '../../lib/supabase'
import PageHead from '../../components/PageHead'
import { canAssign, lessonState, pathProgress, pathsFor, shortDate, useTeam, useTraining } from './data'
import { LessonRow, ProgressBar } from './parts'

export default function PersonProgress() {
  const { personId } = useParams()
  const { profile } = useAuth()
  const org = useOrg()
  const t = useTraining()
  const { team, loaded } = useTeam(true)
  const [pathId, setPathId] = useState('')
  const [due, setDue] = useState('')
  const [error, setError] = useState<string | null>(null)

  if (!profile) return null
  if (!t.loaded || !loaded) return <p className="muted">Loading…</p>
  const person = team.find((m) => m.id === personId)
  if (!person) return <div className="card empty">That person isn't on your team.</div>

  const paths = pathsFor(person, t.paths, t.assignments)
  const assignments = t.assignments.filter((a) => a.person_id === person.id)
  const addable = t.paths.filter((p) => p.active && !paths.some((x) => x.id === p.id))

  async function assign(e: FormEvent) {
    e.preventDefault()
    if (!pathId) return
    setError(null)
    const { error } = await supabase
      .from('training_assignments')
      .insert({ person_id: person!.id, path_id: pathId, due_date: due || null, assigned_by: profile!.id })
    if (error) setError(error.message)
    setPathId('')
    setDue('')
    t.reload()
  }

  async function unassign(id: string) {
    setError(null)
    const { error } = await supabase.from('training_assignments').delete().eq('id', id)
    if (error) setError(error.message)
    t.reload()
  }

  return (
    <section className="narrow">
      <p>
        <Link to="/training/team" className="link">
          ← Team training
        </Link>
      </p>
      <PageHead title={person.name} sub={[person.job_title || ROLE_LABELS[person.role], org.storeName(person.store_id)].filter(Boolean).join(' · ')} />

      {paths.length === 0 && <div className="card empty">No paths yet. Assign one below.</div>}
      {paths.map((path) => {
        const stats = pathProgress(path, t.lessons, t.progress, person.id)
        const a = assignments.find((x) => x.path_id === path.id)
        const lessons = t.lessons.filter((l) => l.path_id === path.id && l.active)
        return (
          <div className="card" key={path.id}>
            <div className="path-head">
              <h2>{path.title}</h2>
              <span className="muted small">
                {a ? `Assigned${a.due_date ? `, due ${shortDate(a.due_date)}` : ''}` : `Every ${ROLE_LABELS[person.role].toLowerCase()}`}
              </span>
            </div>
            <ProgressBar done={stats.done} total={stats.total} />
            <ul className="list">
              {lessons.map((l) => {
                const p = t.progress.find((x) => x.person_id === person.id && x.lesson_id === l.id)
                return (
                  <li key={l.id}>
                    <LessonRow
                      lesson={l}
                      state={lessonState(l, p)}
                      extra={p?.signed_off_at ? `signed off by ${org.personName(p.signed_off_by)}` : undefined}
                      to={`/training/lesson/${l.id}?person=${person.id}`}
                    />
                  </li>
                )
              })}
            </ul>
            {a && canAssign(profile.role) && (
              <button type="button" className="secondary" onClick={() => unassign(a.id)}>
                Remove this path
              </button>
            )}
          </div>
        )
      })}

      {canAssign(profile.role) && addable.length > 0 && (
        <form className="card form" onSubmit={assign}>
          <h2>Assign a path</h2>
          <label>
            Path
            <select value={pathId} onChange={(e) => setPathId(e.target.value)} required>
              <option value="">Pick one</option>
              {addable.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Due (optional)
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
          <button type="submit" disabled={!pathId}>
            Assign
          </button>
          {error && <p className="error">{error}</p>}
        </form>
      )}
    </section>
  )
}
