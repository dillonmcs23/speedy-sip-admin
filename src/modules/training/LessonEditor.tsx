import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import PageHead from '../../components/PageHead'
import { KIND_LABELS, useTraining, type LessonKind } from './data'
import { LessonBody } from './parts'

export default function LessonEditor() {
  const { id } = useParams()
  const [search] = useSearchParams()
  const navigate = useNavigate()
  const t = useTraining()
  const isNew = id === 'new'
  const existing = t.lessons.find((l) => l.id === id)

  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<LessonKind>('lesson')
  const [category, setCategory] = useState('')
  const [pathId, setPathId] = useState(search.get('path') ?? '')
  const [body, setBody] = useState('')
  const [video, setVideo] = useState('')
  const [minutes, setMinutes] = useState('')
  const [signoff, setSignoff] = useState(false)
  const [active, setActive] = useState(true)
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!existing) return
    setTitle(existing.title)
    setKind(existing.kind)
    setCategory(existing.category ?? '')
    setPathId(existing.path_id ?? '')
    setBody(existing.body)
    setVideo(existing.video_url ?? '')
    setMinutes(existing.minutes ? String(existing.minutes) : '')
    setSignoff(existing.needs_signoff)
    setActive(existing.active)
  }, [existing])

  if (!t.loaded) return <p className="muted">Loading…</p>
  if (!isNew && !existing) return <div className="card empty">That lesson isn't here.</div>

  const categories = [...new Set(t.lessons.map((l) => l.category).filter(Boolean))] as string[]

  async function save(e: FormEvent) {
    e.preventDefault()
    if (video && !video.startsWith('https://')) return setError('Video links need to start with https://')
    setBusy(true)
    setError(null)
    const row = {
      title: title.trim(),
      kind,
      category: category.trim() || null,
      path_id: pathId || null,
      body,
      video_url: video.trim() || null,
      minutes: minutes ? Number(minutes) : null,
      needs_signoff: signoff,
      active,
    }
    let result
    if (isNew) {
      const last = Math.max(0, ...t.lessons.filter((l) => (l.path_id ?? '') === pathId).map((l) => l.sort))
      result = await supabase.from('training_lessons').insert({ ...row, sort: last + 1 })
    } else {
      result = await supabase.from('training_lessons').update(row).eq('id', id!)
    }
    setBusy(false)
    if (result.error) return setError(result.error.message)
    navigate('/training/manage')
  }

  async function remove() {
    if (!confirm('Delete this lesson and everyone\u2019s progress on it? To keep the history, untick "Show this lesson" instead.')) return
    const { error } = await supabase.from('training_lessons').delete().eq('id', id!)
    if (error) return setError(error.message)
    navigate('/training/manage')
  }

  return (
    <section className="narrow">
      <p>
        <Link to="/training/manage" className="link">
          ← Manage training
        </Link>
      </p>
      <PageHead title={isNew ? 'New lesson' : 'Edit lesson'} />
      <form className="card form" onSubmit={save}>
        <label>
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} required />
        </label>
        <div className="inline-form" style={{ marginTop: 0 }}>
          <label>
            Type
            <select value={kind} onChange={(e) => setKind(e.target.value as LessonKind)}>
              {(Object.keys(KIND_LABELS) as LessonKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Category
            <input value={category} onChange={(e) => setCategory(e.target.value)} list="training-categories" placeholder="Drinks, Food safety…" />
            <datalist id="training-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
          <label>
            Path
            <select value={pathId} onChange={(e) => setPathId(e.target.value)}>
              <option value="">Library only</option>
              {t.paths.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Minutes
            <input type="number" min={1} max={600} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          </label>
        </div>
        <label>
          Text
          <textarea rows={12} value={body} onChange={(e) => setBody(e.target.value)} placeholder={'Leave a blank line between paragraphs.\n\n1. Numbered lines become steps\n2. Like this'} />
        </label>
        <button type="button" className="secondary" onClick={() => setPreview(!preview)}>
          {preview ? 'Hide preview' : 'Preview'}
        </button>
        {preview && (
          <div className="card">
            <LessonBody text={body} />
          </div>
        )}
        <label>
          Video link (optional)
          <input type="url" value={video} onChange={(e) => setVideo(e.target.value)} placeholder="https://…" />
        </label>
        <label className="check-row">
          <input type="checkbox" checked={signoff} onChange={(e) => setSignoff(e.target.checked)} />
          Needs a shift lead or manager to sign off
        </label>
        <label className="check-row">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          Show this lesson
        </label>
        <div className="steps">
          <button type="submit" disabled={busy || !title.trim()}>
            Save
          </button>
          {!isNew && (
            <button type="button" className="secondary" onClick={remove}>
              Delete
            </button>
          )}
        </div>
        {error && <p className="error">{error}</p>}
      </form>
    </section>
  )
}
