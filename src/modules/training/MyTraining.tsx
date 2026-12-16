import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import PageHead from '../../components/PageHead'
import { lessonState, pathProgress, pathsFor, shortDate, useTraining } from './data'
import { LessonRow, ProgressBar } from './parts'

export default function MyTraining() {
  const { profile } = useAuth()
  const t = useTraining()
  if (!profile) return null
  if (!t.loaded) return <p className="muted">Loading…</p>

  const mine = pathsFor(profile, t.paths, t.assignments)
  const myProgress = t.progress.filter((p) => p.person_id === profile.id)

  return (
    <section className="narrow">
      <PageHead title="My training" sub="Work through each lesson, then mark it done. Skills marked sign-off get checked by your shift lead or manager." />
      {t.error && <p className="error">{t.error}</p>}
      {mine.length === 0 ? (
        <div className="card empty">
          Nothing assigned to you yet. Browse the <Link to="/training/library">Library</Link> for recipe cards and SOPs.
        </div>
      ) : (
        mine.map((path) => {
          const stats = pathProgress(path, t.lessons, t.progress, profile.id)
          const due = t.assignments.find((a) => a.person_id === profile.id && a.path_id === path.id)?.due_date
          const lessons = t.lessons.filter((l) => l.path_id === path.id && l.active)
          return (
            <div className="card" key={path.id}>
              <div className="path-head">
                <h2>{path.title}</h2>
                {due && <span className="pill">Due {shortDate(due)}</span>}
              </div>
              {path.description && <p className="muted">{path.description}</p>}
              <ProgressBar done={stats.done} total={stats.total} />
              {stats.waiting > 0 && <p className="small muted">{stats.waiting} waiting on a sign-off.</p>}
              <ul className="list">
                {lessons.map((l) => (
                  <li key={l.id}>
                    <LessonRow lesson={l} state={lessonState(l, myProgress.find((p) => p.lesson_id === l.id))} to={`/training/lesson/${l.id}`} />
                  </li>
                ))}
              </ul>
            </div>
          )
        })
      )}
      <p className="fineprint">Speedy Sip, LLC proprietary training material. Do not share outside the company.</p>
    </section>
  )
}
