import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { useOrg } from '../../lib/org'
import { supabase } from '../../lib/supabase'
import PageHead from '../../components/PageHead'
import Icon from '../../components/Icon'
import {
  addDays,
  canReopen,
  canSignOff,
  clock,
  errorText,
  formatValue,
  idahoDate,
  niceDate,
  niceTime,
  outOfRange,
  rangeText,
  RUN_COLUMNS,
  statusOf,
  STATUS_LABEL,
  TASK_COLUMNS,
  TEMPLATE_COLUMNS,
  type Entry,
  type Run,
  type Task,
  type Template,
} from './data'

export default function RunPage() {
  const { storeId = '', date = '', templateId = '' } = useParams()
  const { profile } = useAuth()
  const org = useOrg()
  const [template, setTemplate] = useState<Template | null | undefined>(undefined)
  const [tasks, setTasks] = useState<Task[]>([])
  const [run, setRun] = useState<Run | null>(null)
  const [entries, setEntries] = useState<Record<string, Entry>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [signNote, setSignNote] = useState('')

  const loadRun = useCallback(async () => {
    const { data } = await supabase
      .from('checklist_runs')
      .select(RUN_COLUMNS)
      .eq('template_id', templateId)
      .eq('store_id', storeId)
      .eq('run_date', date)
      .maybeSingle()
    const r = (data as Run | null) ?? null
    setRun(r)
    if (r) {
      const { data: rows } = await supabase
        .from('checklist_entries')
        .select('run_id, task_id, value, note, done_by, done_at')
        .eq('run_id', r.id)
      setEntries(Object.fromEntries(((rows ?? []) as Entry[]).map((e) => [e.task_id, e])))
    } else {
      setEntries({})
    }
  }, [templateId, storeId, date])

  useEffect(() => {
    Promise.all([
      supabase.from('checklist_templates').select(TEMPLATE_COLUMNS).eq('id', templateId).maybeSingle(),
      supabase.from('checklist_tasks').select(TASK_COLUMNS).eq('template_id', templateId).order('sort'),
    ]).then(([t, k]) => {
      setTemplate((t.data as Template | null) ?? null)
      setTasks((k.data ?? []) as Task[])
    })
    loadRun()
  }, [templateId, loadRun])

  if (!profile) return null
  if (template === undefined) return <p className="muted">Loading…</p>
  if (template === null) return <div className="card empty">That checklist doesn't exist or isn't used at your store.</div>

  const today = idahoDate()
  const tooOld = date < addDays(today, -1) || date > today
  const signed = !!run?.signed_off_at
  const locked = tooOld || (signed && !canSignOff(profile))
  const status = statusOf(template, date, run ?? undefined)
  const requiredTasks = tasks.filter((t) => t.required)
  const doneCount = requiredTasks.filter((t) => entries[t.id]).length

  async function ensureRun(): Promise<string> {
    if (run) return run.id
    const { data, error } = await supabase.rpc('open_checklist', { p_template: templateId, p_store: storeId, p_date: date })
    if (error) throw error
    return data as string
  }

  async function save(task: Task, value: number | null, note: string | null) {
    setBusy(task.id)
    setError('')
    try {
      const runId = await ensureRun()
      const { error } = await supabase
        .from('checklist_entries')
        .upsert({ run_id: runId, task_id: task.id, value, note }, { onConflict: 'run_id,task_id' })
      if (error) throw error
      await loadRun()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  async function undo(task: Task) {
    if (!run) return
    setBusy(task.id)
    setError('')
    const { error } = await supabase.from('checklist_entries').delete().eq('run_id', run.id).eq('task_id', task.id)
    if (error) setError(errorText(error))
    await loadRun()
    setBusy(null)
  }

  async function signOff() {
    if (!run) return
    setBusy('sign')
    setError('')
    const { error } = await supabase.rpc('sign_off_checklist', { p_run: run.id, p_note: signNote || null })
    if (error) setError(errorText(error))
    await loadRun()
    setBusy(null)
  }

  async function reopen() {
    if (!run) return
    setBusy('sign')
    setError('')
    const { error } = await supabase.rpc('reopen_checklist', { p_run: run.id })
    if (error) setError(errorText(error))
    await loadRun()
    setBusy(null)
  }

  return (
    <section className="narrow">
      <PageHead
        title={template.name}
        sub={`${org.storeName(storeId)} · ${niceDate(date)}${template.due_time ? ` · due ${niceTime(template.due_time)}` : ''}`}
      >
        <span className={`pill cl-pill-${status}`}>{STATUS_LABEL[status]}</span>
      </PageHead>
      <p>
        <Link to="/checklists">← All checklists</Link>
      </p>

      <div className="card">
        <div className="card-head">
          <strong>
            {doneCount} of {requiredTasks.length} required done
          </strong>
          {run?.completed_at && <span className="muted small">Finished {clock(run.completed_at)}</span>}
        </div>
        <div className="bar">
          <span style={{ width: `${requiredTasks.length ? (doneCount / requiredTasks.length) * 100 : 100}%` }} />
        </div>
      </div>

      {error && <p className="error">{error}</p>}
      {tooOld && <p className="muted">This day is closed. You can look, but not change it.</p>}

      <ul className="cl-tasks">
        {tasks.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            entry={entries[task.id]}
            who={entries[task.id] ? org.personName(entries[task.id].done_by) : ''}
            locked={locked}
            busy={busy === task.id}
            onSave={(v, n) => save(task, v, n)}
            onUndo={() => undo(task)}
          />
        ))}
      </ul>

      <div className="card">
        {signed ? (
          <>
            <p>
              <Icon name="check" /> Signed off by <strong>{org.personName(run?.signed_off_by)}</strong> at{' '}
              {clock(run!.signed_off_at!)}
            </p>
            {run?.sign_off_note && <p className="muted">{run.sign_off_note}</p>}
            {canReopen(profile) && !tooOld && (
              <button type="button" className="secondary small" disabled={busy === 'sign'} onClick={reopen}>
                Reopen
              </button>
            )}
          </>
        ) : canSignOff(profile) ? (
          <div className="form">
            <label>
              Sign-off note (optional)
              <input value={signNote} onChange={(e) => setSignNote(e.target.value)} placeholder="Anything the manager should know" />
            </label>
            <button type="button" disabled={!run?.completed_at || busy === 'sign' || tooOld} onClick={signOff}>
              Sign off
            </button>
            {!run?.completed_at && <span className="muted small">Finish every required task to sign off.</span>}
          </div>
        ) : (
          <p className="muted">
            {run?.completed_at ? 'All done. Your shift lead will sign it off.' : 'When every required task is done, your shift lead signs it off.'}
          </p>
        )}
      </div>
    </section>
  )
}

function TaskRow({
  task,
  entry,
  who,
  locked,
  busy,
  onSave,
  onUndo,
}: {
  task: Task
  entry: Entry | undefined
  who: string
  locked: boolean
  busy: boolean
  onSave: (value: number | null, note: string | null) => void
  onUndo: () => void
}) {
  const [text, setText] = useState('')
  const done = !!entry
  const bad = task.kind === 'number' && outOfRange(task, entry?.value)
  const range = rangeText(task)

  return (
    <li className={`cl-task ${done ? 'is-done' : ''} ${bad ? 'is-bad' : ''}`}>
      {task.kind === 'check' ? (
        <button
          type="button"
          className="cl-check"
          aria-pressed={done}
          aria-label={done ? `Undo: ${task.label}` : `Mark done: ${task.label}`}
          disabled={locked || busy}
          onClick={() => (done ? onUndo() : onSave(null, null))}
        >
          {done && <Icon name="check" size={18} />}
        </button>
      ) : (
        <span className="cl-check" aria-hidden="true">
          {done && <Icon name="check" size={18} />}
        </span>
      )}
      <div className="cl-task-main">
        <span className="cl-task-label">
          {task.label}
          {!task.required && <span className="muted small"> (optional)</span>}
        </span>
        {task.help && <span className="muted small">{task.help}</span>}
        {done && (
          <span className="small">
            {task.kind === 'number' && <strong className={bad ? 'error' : ''}>{formatValue(task, entry.value)} </strong>}
            {task.kind === 'note' && <span className="cl-note">{entry.note} </span>}
            <span className="muted">
              {who || 'Someone'} · {clock(entry.done_at)}
            </span>
            {bad && <span className="error"> Outside {range}. Tell your manager.</span>}
          </span>
        )}
        {!locked && task.kind !== 'check' && (
          <form
            className="cl-input"
            onSubmit={(e) => {
              e.preventDefault()
              if (task.kind === 'number') {
                const n = Number(text)
                if (text.trim() === '' || Number.isNaN(n)) return
                onSave(n, null)
              } else {
                if (!text.trim()) return
                onSave(null, text.trim())
              }
              setText('')
            }}
          >
            {task.kind === 'number' ? (
              <input
                inputMode="decimal"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={range ? `${task.unit ?? ''} ${range}`.trim() : (task.unit ?? 'Number')}
                aria-label={task.label}
              />
            ) : (
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type here" aria-label={task.label} />
            )}
            <button type="submit" className="small" disabled={busy || !text.trim()}>
              {done ? 'Update' : 'Save'}
            </button>
            {done && (
              <button type="button" className="link small" disabled={busy} onClick={onUndo}>
                Clear
              </button>
            )}
          </form>
        )}
      </div>
    </li>
  )
}
