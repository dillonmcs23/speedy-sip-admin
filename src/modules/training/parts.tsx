import { Link } from 'react-router-dom'
import { KIND_LABELS, STATE_LABELS, type Lesson, type LessonState } from './data'

export function StatePill({ state }: { state: LessonState }) {
  return <span className={`pill ts-${state}`}>{STATE_LABELS[state]}</span>
}

export function ProgressBar({ done, total, small }: { done: number; total: number; small?: boolean }) {
  const pct = total ? Math.round((done / total) * 100) : 0
  return (
    <div className={small ? 'mini-bar' : 'path-bar'}>
      <div className="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <span className="muted small">{small ? `${pct}%` : `${done} of ${total} done`}</span>
    </div>
  )
}

export function LessonRow({ lesson, state, to, extra }: { lesson: Lesson; state?: LessonState; to: string; extra?: string }) {
  return (
    <Link to={to} className="row">
      <span className="row-main">
        <strong>{lesson.title}</strong>
        <span className="muted small">
          {KIND_LABELS[lesson.kind]}
          {lesson.minutes ? ` · ${lesson.minutes} min` : ''}
          {lesson.needs_signoff ? ' · sign-off' : ''}
          {extra ? ` · ${extra}` : ''}
        </span>
      </span>
      {state && <StatePill state={state} />}
    </Link>
  )
}

// Lesson text: blank lines split paragraphs; a block whose lines all start
// with "1." style numbers or "-" becomes a list.
export function LessonBody({ text }: { text: string }) {
  const blocks = text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean)
  return (
    <div className="lesson-body">
      {blocks.map((b, i) => {
        const lines = b.split('\n').map((l) => l.trim())
        if (lines.every((l) => /^\d+[.)]\s/.test(l))) {
          return (
            <ol key={i}>
              {lines.map((l, j) => (
                <li key={j}>{l.replace(/^\d+[.)]\s+/, '')}</li>
              ))}
            </ol>
          )
        }
        if (lines.every((l) => /^[-•*]\s/.test(l))) {
          return (
            <ul key={i}>
              {lines.map((l, j) => (
                <li key={j}>{l.replace(/^[-•*]\s+/, '')}</li>
              ))}
            </ul>
          )
        }
        return <p key={i}>{b}</p>
      })}
    </div>
  )
}
