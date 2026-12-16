import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { ROLE_LABELS, type AppRole } from '../../lib/roles'
import PageHead from '../../components/PageHead'
import { KIND_LABELS, useTraining, type Lesson, type Path } from './data'

const TRAINEE_ROLES: AppRole[] = ['team_member', 'shift_lead', 'gm', 'dm']

export default function Manage() {
  const t = useTraining()
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  if (!t.loaded) return <p className="muted">Loading…</p>

  async function save(change: PromiseLike<{ error: { message: string } | null }>) {
    setError(null)
    const { error } = await change
    if (error) setError(error.message)
    await t.reload()
  }

  // Swap sort order with the neighbour above or below.
  function move<T extends { id: string; sort: number }>(table: string, list: T[], i: number, dir: -1 | 1) {
    const a = list[i]
    const b = list[i + dir]
    if (!a || !b) return
    const aSort = a.sort === b.sort ? b.sort + dir : b.sort
    save(
      Promise.all([
        supabase.from(table).update({ sort: aSort }).eq('id', a.id),
        supabase.from(table).update({ sort: a.sort }).eq('id', b.id),
      ]).then(([x, y]) => ({ error: x.error ?? y.error })),
    )
  }

  const libraryOnly = t.lessons.filter((l) => !l.path_id)

  return (
    <section className="narrow">
      <PageHead title="Manage training" sub="Paths go to everyone in the roles you pick. Lessons with no path live in the Library only.">
        <Link to="/training/manage/lesson/new" className="button">
          New lesson
        </Link>
      </PageHead>
      {error && <p className="error">{error}</p>}

      {t.paths.map((path, i) => (
        <PathCard
          key={path.id}
          path={path}
          lessons={t.lessons.filter((l) => l.path_id === path.id)}
          onSave={save}
          onMove={(dir) => move('training_paths', t.paths, i, dir)}
          onMoveLesson={(list, j, dir) => move('training_lessons', list, j, dir)}
        />
      ))}

      {adding ? (
        <PathForm
          onCancel={() => setAdding(false)}
          onSubmit={(v) => {
            setAdding(false)
            save(supabase.from('training_paths').insert({ ...v, sort: Math.max(0, ...t.paths.map((p) => p.sort)) + 1 }))
          }}
        />
      ) : (
        <button type="button" className="secondary" onClick={() => setAdding(true)}>
          Add a path
        </button>
      )}

      <div className="card" style={{ marginTop: 16 }}>
        <h2>Library only ({libraryOnly.length})</h2>
        <p className="muted small">Recipe cards and SOPs people can look up, not part of a path.</p>
        <LessonList lessons={libraryOnly} />
      </div>
    </section>
  )
}

type PathValues = { title: string; description: string | null; roles: AppRole[]; active: boolean }

function PathCard({
  path,
  lessons,
  onSave,
  onMove,
  onMoveLesson,
}: {
  path: Path
  lessons: Lesson[]
  onSave: (p: PromiseLike<{ error: { message: string } | null }>) => void
  onMove: (dir: -1 | 1) => void
  onMoveLesson: (list: Lesson[], i: number, dir: -1 | 1) => void
}) {
  const [editing, setEditing] = useState(false)
  if (editing) {
    return (
      <PathForm
        initial={path}
        onCancel={() => setEditing(false)}
        onDelete={() => {
          if (!confirm(`Delete "${path.title}"? Its lessons stay in the Library.`)) return
          onSave(supabase.from('training_paths').delete().eq('id', path.id))
        }}
        onSubmit={(v) => {
          setEditing(false)
          onSave(supabase.from('training_paths').update(v).eq('id', path.id))
        }}
      />
    )
  }
  return (
    <div className="card">
      <div className="path-head">
        <h2>
          {path.title} {!path.active && <span className="pill st-new">Hidden</span>}
        </h2>
        <div className="row-actions">
          <button type="button" className="icon-button" aria-label="Move up" onClick={() => onMove(-1)}>
            ↑
          </button>
          <button type="button" className="icon-button" aria-label="Move down" onClick={() => onMove(1)}>
            ↓
          </button>
          <button type="button" className="secondary" onClick={() => setEditing(true)}>
            Edit path
          </button>
        </div>
      </div>
      <p className="muted small">
        {path.roles.length ? `Every ${path.roles.map((r) => ROLE_LABELS[r].toLowerCase()).join(', ')}` : 'Assigned by hand only'}
        {path.description ? ` · ${path.description}` : ''}
      </p>
      <LessonList lessons={lessons} onMove={(i, dir) => onMoveLesson(lessons, i, dir)} />
      <Link to={`/training/manage/lesson/new?path=${path.id}`} className="button secondary">
        Add lesson
      </Link>
    </div>
  )
}

function LessonList({ lessons, onMove }: { lessons: Lesson[]; onMove?: (i: number, dir: -1 | 1) => void }) {
  if (lessons.length === 0) return <p className="muted">No lessons yet.</p>
  return (
    <ul className="list">
      {lessons.map((l, i) => (
        <li key={l.id} className="row">
          <span className="row-main">
            <Link to={`/training/manage/lesson/${l.id}`}>
              <strong>{l.title}</strong>
            </Link>
            <span className="muted small">
              {KIND_LABELS[l.kind]}
              {l.category ? ` · ${l.category}` : ''}
              {l.needs_signoff ? ' · sign-off' : ''}
              {!l.active ? ' · hidden' : ''}
            </span>
          </span>
          {onMove && (
            <span className="row-actions">
              <button type="button" className="icon-button" aria-label="Move up" onClick={() => onMove(i, -1)}>
                ↑
              </button>
              <button type="button" className="icon-button" aria-label="Move down" onClick={() => onMove(i, 1)}>
                ↓
              </button>
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

function PathForm({
  initial,
  onSubmit,
  onCancel,
  onDelete,
}: {
  initial?: Path
  onSubmit: (v: PathValues) => void
  onCancel: () => void
  onDelete?: () => void
}) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [roles, setRoles] = useState<AppRole[]>(initial?.roles ?? [])
  const [active, setActive] = useState(initial?.active ?? true)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    onSubmit({ title: title.trim(), description: description.trim() || null, roles, active })
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h2>{initial ? 'Edit path' : 'New path'}</h2>
      <label>
        Name
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New team member: first 2 weeks" required />
      </label>
      <label>
        Description
        <input value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="small muted">Everyone with these roles gets it</legend>
        <div className="role-picks">
          {TRAINEE_ROLES.map((r) => (
            <label key={r} className="check-row">
              <input
                type="checkbox"
                checked={roles.includes(r)}
                onChange={(e) => setRoles(e.target.checked ? [...roles, r] : roles.filter((x) => x !== r))}
              />
              {ROLE_LABELS[r]}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="check-row">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
        Show this path
      </label>
      <div className="steps">
        <button type="submit">Save</button>
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
        {onDelete && (
          <button type="button" className="secondary" onClick={onDelete}>
            Delete
          </button>
        )}
      </div>
    </form>
  )
}
