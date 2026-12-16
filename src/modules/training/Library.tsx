import { useMemo, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import PageHead from '../../components/PageHead'
import { KIND_LABELS, lessonState, useTraining, type LessonKind, type LessonState } from './data'
import { LessonRow } from './parts'

const stateIfStarted = (s: LessonState) => (s === 'todo' ? undefined : s)

export default function Library() {
  const { profile } = useAuth()
  const t = useTraining()
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<LessonKind | ''>('')
  const [category, setCategory] = useState('')

  const categories = useMemo(
    () => [...new Set(t.lessons.filter((l) => l.active && l.category).map((l) => l.category!))].sort(),
    [t.lessons],
  )

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return t.lessons
      .filter((l) => l.active)
      .filter((l) => !kind || l.kind === kind)
      .filter((l) => !category || l.category === category)
      .filter((l) => {
        const hay = `${l.title} ${l.category ?? ''} ${l.body}`.toLowerCase()
        return words.every((w) => hay.includes(w))
      })
      .sort((a, b) => (a.category ?? '').localeCompare(b.category ?? '') || a.title.localeCompare(b.title))
  }, [t.lessons, q, kind, category])

  if (!profile) return null

  return (
    <section className="narrow">
      <PageHead title="Library" sub="Recipe cards, SOPs and lessons. Search it mid-shift." />
      <div className="toolbar">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search drinks, SOPs…" aria-label="Search" style={{ flex: 1, minWidth: 200, margin: 0 }} />
        <select value={kind} onChange={(e) => setKind(e.target.value as LessonKind | '')} aria-label="Type">
          <option value="">All types</option>
          {(Object.keys(KIND_LABELS) as LessonKind[]).map((k) => (
            <option key={k} value={k}>
              {KIND_LABELS[k]}
            </option>
          ))}
        </select>
        {categories.length > 1 && (
          <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
      </div>
      {!t.loaded ? (
        <p className="muted">Loading…</p>
      ) : shown.length === 0 ? (
        <div className="card empty">Nothing matches.</div>
      ) : (
        <div className="card">
          <ul className="list">
            {shown.map((l) => (
              <li key={l.id}>
                <LessonRow
                  lesson={l}
                  extra={l.category ?? undefined}
                  state={stateIfStarted(lessonState(l, t.progress.find((p) => p.person_id === profile.id && p.lesson_id === l.id)))}
                  to={`/training/lesson/${l.id}`}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
