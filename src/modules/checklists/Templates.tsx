import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { useOrg } from '../../lib/org'
import { supabase } from '../../lib/supabase'
import PageHead from '../../components/PageHead'
import {
  canEditTemplate,
  canEditTemplates,
  checklistStores,
  DAY_NAMES,
  errorText,
  niceTime,
  SHIFT_ORDER,
  SHIFTS,
  TASK_COLUMNS,
  TEMPLATE_COLUMNS,
  type Shift,
  type Task,
  type Template,
} from './data'

export function TemplateList() {
  const { profile } = useAuth()
  const org = useOrg()
  const [templates, setTemplates] = useState<Template[] | null>(null)
  const [counts, setCounts] = useState<Record<string, number>>({})

  useEffect(() => {
    supabase
      .from('checklist_templates')
      .select(TEMPLATE_COLUMNS)
      .order('sort')
      .then(({ data }) => setTemplates((data ?? []) as Template[]))
    supabase
      .from('checklist_tasks')
      .select('template_id')
      .then(({ data }) => {
        const c: Record<string, number> = {}
        for (const t of data ?? []) c[t.template_id] = (c[t.template_id] ?? 0) + 1
        setCounts(c)
      })
  }, [])

  if (!profile) return null
  if (!canEditTemplates(profile)) return <div className="card empty">Only managers edit checklists.</div>

  const where = (t: Template) =>
    t.store_id
      ? org.storeName(t.store_id)
      : t.district_id
        ? `${org.districts.find((d) => d.id === t.district_id)?.name ?? t.district_id} stores`
        : 'Every store'
  const sorted = [...(templates ?? [])].sort(
    (a, b) => SHIFT_ORDER.indexOf(a.shift) - SHIFT_ORDER.indexOf(b.shift) || a.sort - b.sort || a.name.localeCompare(b.name),
  )

  return (
    <section>
      <PageHead title="Edit checklists" sub="The lists your stores fill in each day.">
        <Link to="/checklists" className="button secondary small">
          Back
        </Link>
        <Link to="/checklists/templates/new" className="button small">
          New list
        </Link>
      </PageHead>
      {!templates ? (
        <p className="muted">Loading…</p>
      ) : sorted.length === 0 ? (
        <div className="card empty">No checklists yet.</div>
      ) : (
        <ul className="list card">
          {sorted.map((t) => {
            const editable = canEditTemplate(profile, t, org.stores)
            const body = (
              <>
                <span className="row-main">
                  <strong>
                    {t.name}
                    {!t.active && <span className="muted"> (off)</span>}
                  </strong>
                  <span className="muted small">
                    {SHIFTS[t.shift]} · {where(t)} · {counts[t.id] ?? 0} tasks
                    {t.due_time && ` · due ${niceTime(t.due_time)}`}
                    {t.days.length < 7 && ` · ${t.days.map((d) => DAY_NAMES[d]).join(', ')}`}
                  </span>
                </span>
                {editable ? <span className="pill">Edit</span> : <span className="muted small">Set by owner</span>}
              </>
            )
            return (
              <li key={t.id}>
                {editable ? (
                  <Link to={`/checklists/templates/${t.id}`} className="row">
                    {body}
                  </Link>
                ) : (
                  <div className="row">{body}</div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

type DraftTask = Omit<Task, 'id' | 'template_id' | 'sort' | 'min_value' | 'max_value'> & {
  id?: string
  key: string
  min: string
  max: string
}

const blankTask = (): DraftTask => ({
  key: crypto.randomUUID(),
  label: '',
  kind: 'check',
  required: true,
  min: '',
  max: '',
  unit: null,
  help: null,
})

export function TemplateEdit() {
  const { id = 'new' } = useParams()
  const isNew = id === 'new'
  const navigate = useNavigate()
  const { profile } = useAuth()
  const org = useOrg()
  const [loaded, setLoaded] = useState(isNew)
  const [name, setName] = useState('')
  const [shift, setShift] = useState<Shift>('opening')
  const [scope, setScope] = useState('') // '' every store, 'd:<id>' district, 's:<id>' store
  const [days, setDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6])
  const [due, setDue] = useState('')
  const [active, setActive] = useState(true)
  const [tasks, setTasks] = useState<DraftTask[]>([blankTask()])
  const [oldTaskIds, setOldTaskIds] = useState<string[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (isNew) return
    Promise.all([
      supabase.from('checklist_templates').select(TEMPLATE_COLUMNS).eq('id', id).maybeSingle(),
      supabase.from('checklist_tasks').select(TASK_COLUMNS).eq('template_id', id).order('sort'),
    ]).then(([t, k]) => {
      const tpl = t.data as Template | null
      if (tpl) {
        setName(tpl.name)
        setShift(tpl.shift)
        setScope(tpl.store_id ? `s:${tpl.store_id}` : tpl.district_id ? `d:${tpl.district_id}` : '')
        setDays(tpl.days)
        setDue(tpl.due_time?.slice(0, 5) ?? '')
        setActive(tpl.active)
      }
      const list = (k.data ?? []) as Task[]
      setTasks(list.map((x) => ({ ...x, key: x.id, min: x.min_value?.toString() ?? '', max: x.max_value?.toString() ?? '' })))
      setOldTaskIds(list.map((x) => x.id))
      setLoaded(true)
    })
  }, [id, isNew])

  // Where this person may put a list.
  const scopes = useMemo(() => {
    if (!profile) return []
    const out: { value: string; label: string }[] = []
    if (profile.role === 'owner') {
      out.push({ value: '', label: 'Every store' })
      for (const d of org.districts) out.push({ value: `d:${d.id}`, label: `${d.name} stores` })
    }
    if (profile.role === 'dm' && profile.district_id) {
      const d = org.districts.find((x) => x.id === profile.district_id)
      out.push({ value: `d:${profile.district_id}`, label: `${d?.name ?? 'My district'} stores` })
    }
    const stores = profile.role === 'gm' ? org.stores.filter((s) => s.id === profile.store_id) : checklistStores(profile, org.stores)
    for (const s of stores) out.push({ value: `s:${s.id}`, label: s.name })
    return out
  }, [profile, org.districts, org.stores])

  useEffect(() => {
    if (isNew && scopes.length && !scopes.some((s) => s.value === scope)) setScope(scopes[0].value)
  }, [isNew, scopes, scope])

  if (!profile) return null
  if (!canEditTemplates(profile)) return <div className="card empty">Only managers edit checklists.</div>
  if (!loaded) return <p className="muted">Loading…</p>

  const setTask = (key: string, patch: Partial<DraftTask>) =>
    setTasks((list) => list.map((t) => (t.key === key ? { ...t, ...patch } : t)))
  const move = (i: number, by: number) =>
    setTasks((list) => {
      const next = [...list]
      const j = i + by
      if (j < 0 || j >= next.length) return list
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  const num = (v: string) => (v.trim() === '' || Number.isNaN(Number(v)) ? null : Number(v))

  async function save() {
    setError('')
    const clean = tasks.filter((t) => t.label.trim())
    if (!name.trim()) return setError('Give the list a name.')
    if (!clean.length) return setError('Add at least one task.')
    if (!days.length) return setError('Pick at least one day.')
    setSaving(true)
    try {
      const row = {
        name: name.trim(),
        shift,
        store_id: scope.startsWith('s:') ? scope.slice(2) : null,
        district_id: scope.startsWith('d:') ? scope.slice(2) : null,
        days: [...days].sort(),
        due_time: due || null,
        active,
      }
      let templateId = id
      if (isNew) {
        const { data, error } = await supabase.from('checklist_templates').insert(row).select('id').single()
        if (error) throw error
        templateId = data.id
      } else {
        const { error } = await supabase.from('checklist_templates').update(row).eq('id', id)
        if (error) throw error
      }

      const keep = new Set(clean.filter((t) => t.id).map((t) => t.id))
      const removed = oldTaskIds.filter((x) => !keep.has(x))
      if (removed.length) {
        const { error } = await supabase.from('checklist_tasks').delete().in('id', removed)
        if (error) throw error
      }
      for (const [i, t] of clean.entries()) {
        const fields = {
          template_id: templateId,
          sort: i + 1,
          label: t.label.trim(),
          kind: t.kind,
          required: t.required,
          min_value: t.kind === 'number' ? num(t.min) : null,
          max_value: t.kind === 'number' ? num(t.max) : null,
          unit: t.kind === 'number' ? t.unit?.trim() || null : null,
          help: t.help?.trim() || null,
        }
        const { error } = t.id
          ? await supabase.from('checklist_tasks').update(fields).eq('id', t.id)
          : await supabase.from('checklist_tasks').insert(fields)
        if (error) throw error
      }
      navigate('/checklists/templates')
    } catch (e) {
      setError(errorText(e))
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!window.confirm('Delete this list and all of its past results? To keep the history, turn it off instead.')) return
    const { error } = await supabase.from('checklist_templates').delete().eq('id', id)
    if (error) return setError(errorText(error))
    navigate('/checklists/templates')
  }

  return (
    <section className="narrow">
      <PageHead title={isNew ? 'New checklist' : 'Edit checklist'}>
        <Link to="/checklists/templates" className="button secondary small">
          Cancel
        </Link>
      </PageHead>
      <div className="card form">
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Opening" />
        </label>
        <div className="inline-form">
          <label>
            Shift
            <select value={shift} onChange={(e) => setShift(e.target.value as Shift)}>
              {SHIFT_ORDER.map((s) => (
                <option key={s} value={s}>
                  {SHIFTS[s]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Used at
            <select value={scope} onChange={(e) => setScope(e.target.value)}>
              {scopes.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Due by (Idaho time)
            <input type="time" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
          <label className="choice">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> In use
          </label>
        </div>
        <fieldset>
          <legend>Days</legend>
          <div className="cl-days">
            {DAY_NAMES.map((d, i) => (
              <label key={d} className="choice">
                <input
                  type="checkbox"
                  checked={days.includes(i)}
                  onChange={(e) => setDays((list) => (e.target.checked ? [...list, i] : list.filter((x) => x !== i)))}
                />
                {d}
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <h2>Tasks</h2>
      <ol className="cl-edit-tasks">
        {tasks.map((t, i) => (
          <li key={t.key} className="card">
            <div className="cl-edit-row">
              <input
                value={t.label}
                onChange={(e) => setTask(t.key, { label: e.target.value })}
                placeholder="What needs doing"
                aria-label={`Task ${i + 1}`}
              />
              <select
                value={t.kind}
                onChange={(e) => setTask(t.key, { kind: e.target.value as DraftTask['kind'] })}
                aria-label="Type"
              >
                <option value="check">Checkbox</option>
                <option value="number">Number</option>
                <option value="note">Note</option>
              </select>
            </div>
            {t.kind === 'number' && (
              <div className="cl-edit-row">
                <input
                  value={t.unit ?? ''}
                  onChange={(e) => setTask(t.key, { unit: e.target.value })}
                  placeholder="Unit (°F, $, ppm)"
                  aria-label="Unit"
                />
                <input
                  inputMode="decimal"
                  value={t.min}
                  onChange={(e) => setTask(t.key, { min: e.target.value })}
                  placeholder="Lowest OK"
                  aria-label="Lowest OK value"
                />
                <input
                  inputMode="decimal"
                  value={t.max}
                  onChange={(e) => setTask(t.key, { max: e.target.value })}
                  placeholder="Highest OK"
                  aria-label="Highest OK value"
                />
              </div>
            )}
            <input
              value={t.help ?? ''}
              onChange={(e) => setTask(t.key, { help: e.target.value })}
              placeholder="Tip for the team (optional)"
              aria-label="Tip"
            />
            <div className="cl-edit-row cl-edit-actions">
              <label className="choice">
                <input type="checkbox" checked={t.required} onChange={(e) => setTask(t.key, { required: e.target.checked })} />{' '}
                Required
              </label>
              <span>
                <button type="button" className="link small" onClick={() => move(i, -1)} disabled={i === 0}>
                  Up
                </button>{' '}
                <button type="button" className="link small" onClick={() => move(i, 1)} disabled={i === tasks.length - 1}>
                  Down
                </button>{' '}
                <button type="button" className="link small" onClick={() => setTasks((l) => l.filter((x) => x.key !== t.key))}>
                  Remove
                </button>
              </span>
            </div>
          </li>
        ))}
      </ol>
      <button type="button" className="secondary" onClick={() => setTasks((l) => [...l, blankTask()])}>
        Add a task
      </button>

      {error && <p className="error">{error}</p>}
      <div className="cl-save">
        <button type="button" onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        {!isNew && (
          <button type="button" className="link" onClick={remove}>
            Delete list
          </button>
        )}
      </div>
      {!isNew && (
        <p className="muted small">Removing a task also removes its past answers. To keep history, make it optional instead.</p>
      )}
    </section>
  )
}
