import { useState, type FormEvent } from 'react'
import { fmtDay, fmtHours, overlaps, POSITIONS, shiftHours, timeInput, type SchedPerson, type Shift } from './data'

export type Draft = {
  id?: string
  profile_id: string
  shift_date: string
  start_time: string
  end_time: string
  break_minutes: number
  position: string
  note: string
}

type Props = {
  draft: Draft
  days: string[]
  people: SchedPerson[]
  shifts: Shift[]
  warnFor: (profileId: string, date: string) => { text: string; bad: boolean } | null
  onSave: (d: Draft) => Promise<void>
  onDelete: (id: string) => Promise<void>
  onClose: () => void
}

export default function ShiftEditor({ draft, days, people, shifts, warnFor, onSave, onDelete, onClose }: Props) {
  const [d, setD] = useState<Draft>({ ...draft, start_time: timeInput(draft.start_time), end_time: timeInput(draft.end_time) })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }))
  const valid = d.start_time && d.end_time && d.end_time > d.start_time
  const hours = valid ? shiftHours(d) : 0

  const warnings: string[] = []
  if (d.profile_id) {
    const note = warnFor(d.profile_id, d.shift_date)
    if (note?.bad) warnings.push(note.text === 'Off' ? 'They have approved time off that day.' : "They said they can't work that day.")
    else if (note) warnings.push(`They're available ${note.text} that day.`)
    if (valid && shifts.some((s) => s.id !== d.id && s.profile_id === d.profile_id && s.shift_date === d.shift_date && overlaps(s, d))) {
      warnings.push('This overlaps another shift for them.')
    }
  }
  if (hours > 6 && d.break_minutes === 0) warnings.push('Over 6 hours with no break.')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!valid) return setError('The shift has to end after it starts.')
    setBusy(true)
    setError(null)
    await onSave(d)
    setBusy(false)
  }

  async function remove() {
    if (!d.id) return
    setBusy(true)
    await onDelete(d.id)
    setBusy(false)
  }

  return (
    <div className="sched-overlay" role="dialog" aria-modal="true" aria-label={d.id ? 'Edit shift' : 'Add shift'} onClick={onClose}>
      <form className="card sched-dialog form" onSubmit={submit} onClick={(e) => e.stopPropagation()}>
        <h2>{d.id ? 'Edit shift' : 'Add shift'}</h2>
        <label>
          Who
          <select value={d.profile_id} onChange={(e) => set('profile_id', e.target.value)}>
            <option value="">Open shift (anyone)</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Day
          <select value={d.shift_date} onChange={(e) => set('shift_date', e.target.value)}>
            {days.map((day) => (
              <option key={day} value={day}>
                {fmtDay(day)}
              </option>
            ))}
          </select>
        </label>
        <div className="two">
          <label>
            Start
            <input type="time" value={d.start_time} onChange={(e) => set('start_time', e.target.value)} required />
          </label>
          <label>
            End
            <input type="time" value={d.end_time} onChange={(e) => set('end_time', e.target.value)} required />
          </label>
        </div>
        <div className="two">
          <label>
            Position
            <select value={d.position} onChange={(e) => set('position', e.target.value)}>
              {[...new Set([...POSITIONS, d.position])].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            Unpaid break
            <select value={d.break_minutes} onChange={(e) => set('break_minutes', Number(e.target.value))}>
              {[0, 15, 30, 45, 60].map((m) => (
                <option key={m} value={m}>
                  {m ? `${m} min` : 'None'}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Note
          <input value={d.note} onChange={(e) => set('note', e.target.value)} placeholder="Optional, like 'truck day'" />
        </label>
        {valid && <p className="muted small">{fmtHours(hours)} paid</p>}
        {warnings.map((w) => (
          <p key={w} className="warn-text">
            {w}
          </p>
        ))}
        {error && <p className="error">{error}</p>}
        <div className="dialog-actions">
          {d.id && (
            <button type="button" className="link" disabled={busy} onClick={remove}>
              Delete shift
            </button>
          )}
          <span />
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={busy || !valid}>
            Save
          </button>
        </div>
      </form>
    </div>
  )
}
