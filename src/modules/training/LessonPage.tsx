import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { useOrg } from '../../lib/org'
import PageHead from '../../components/PageHead'
import { canCoach, canEditContent, KIND_LABELS, lessonState, markDone, shortDate, signOff, undoSignOff, useTeam, useTraining } from './data'
import { LessonBody, StatePill } from './parts'

export default function LessonPage() {
  const { id } = useParams()
  const [search] = useSearchParams()
  const personId = search.get('person')
  const { profile } = useAuth()
  const org = useOrg()
  const t = useTraining()
  const coach = !!profile && canCoach(profile.role)
  const { team } = useTeam(coach && !!personId)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  if (!profile) return null
  if (!t.loaded) return <p className="muted">Loading…</p>
  const lesson = t.lessons.find((l) => l.id === id)
  if (!lesson) return <div className="card empty">That lesson isn't here, or it was taken down.</div>

  const path = t.paths.find((p) => p.id === lesson.path_id)
  const trainee = personId ? team.find((m) => m.id === personId) : undefined
  const subject = trainee?.id ?? profile.id
  const p = t.progress.find((x) => x.person_id === subject && x.lesson_id === lesson.id)
  const state = lessonState(lesson, p)

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true)
    setError(null)
    const { error } = await fn()
    if (error) setError(error.message)
    else setNote('')
    await t.reload()
    setBusy(false)
  }

  const back = trainee ? `/training/team/${trainee.id}` : lesson.path_id ? '/training' : '/training/library'

  return (
    <section className="narrow">
      <p>
        <Link to={back} className="link">
          ← {trainee ? trainee.name : lesson.path_id ? 'My training' : 'Library'}
        </Link>
      </p>
      <PageHead title={lesson.title} sub={[path?.title, lesson.category].filter(Boolean).join(' · ')}>
        {canEditContent(profile.role) && (
          <Link to={`/training/manage/lesson/${lesson.id}`} className="button secondary">
            Edit
          </Link>
        )}
      </PageHead>

      <div className="card">
        <div className="lesson-meta">
          <span className="pill">{KIND_LABELS[lesson.kind]}</span>
          {lesson.minutes ? <span className="muted small">{lesson.minutes} min</span> : null}
          {lesson.needs_signoff && <span className="muted small">Needs a sign-off</span>}
          {!lesson.active && <span className="pill st-new">Hidden</span>}
        </div>
        <LessonBody text={lesson.body} />
        {lesson.video_url && (
          <p>
            <a href={lesson.video_url} target="_blank" rel="noreferrer">
              Watch the video
            </a>
          </p>
        )}
      </div>

      {trainee ? (
        <div className="card form">
          <div className="path-head">
            <h2>{trainee.name}</h2>
            <StatePill state={state} />
          </div>
          <p className="muted small">
            {p?.completed_at ? `Marked done ${shortDate(p.completed_at)}.` : 'Not marked done yet.'}
            {p?.signed_off_at && ` Signed off by ${org.personName(p.signed_off_by) || 'a manager'} ${shortDate(p.signed_off_at)}.`}
            {p?.note && ` Note: ${p.note}`}
          </p>
          {p?.signed_off_at ? (
            <button type="button" className="secondary" disabled={busy} onClick={() => run(() => undoSignOff(trainee.id, lesson.id))}>
              Undo sign-off
            </button>
          ) : (
            <>
              <label>
                Note (optional)
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Watched them make it at rush, nailed it" />
              </label>
              <button type="button" disabled={busy} onClick={() => run(() => signOff(trainee.id, lesson.id, note))}>
                Sign off {trainee.name.split(' ')[0]}
              </button>
            </>
          )}
          {error && <p className="error">{error}</p>}
        </div>
      ) : (
        lesson.active && (
          <div className="card form">
            <div className="path-head">
              <h2>Your progress</h2>
              <StatePill state={state} />
            </div>
            {state === 'waiting' && <p className="muted small">Show your shift lead or manager so they can sign you off.</p>}
            {p?.signed_off_at && (
              <p className="muted small">
                Signed off by {org.personName(p.signed_off_by) || 'a manager'} {shortDate(p.signed_off_at)}.
              </p>
            )}
            {p?.completed_at ? (
              <button type="button" className="secondary" disabled={busy} onClick={() => run(() => markDone(lesson.id, false))}>
                Mark not done
              </button>
            ) : (
              <button type="button" disabled={busy} onClick={() => run(() => markDone(lesson.id, true))}>
                Mark done
              </button>
            )}
            {error && <p className="error">{error}</p>}
          </div>
        )
      )}
      <p className="fineprint">Speedy Sip, LLC proprietary training material.</p>
    </section>
  )
}
