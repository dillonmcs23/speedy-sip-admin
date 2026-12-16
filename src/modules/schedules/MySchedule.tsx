import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { useOrg } from '../../lib/org'
import PageHead from '../../components/PageHead'
import {
  addDays,
  fmtDay,
  fmtHours,
  fmtLongDay,
  fmtRange,
  shiftHours,
  SHIFT_COLUMNS,
  TIME_OFF_COLUMNS,
  timeInput,
  today,
  WEEKDAYS,
  type Availability,
  type Shift,
  type TimeOff,
} from './data'

type DayAvail = { mode: 'any' | 'between' | 'off'; start: string; end: string }

const STATUS_LABEL = { pending: 'Waiting', approved: 'Approved', denied: 'Denied' }
const STATUS_PILL = { pending: 'st-ack', approved: 'st-fixed', denied: 'st-new' }

export default function MySchedule() {
  const { profile } = useAuth()
  const org = useOrg()
  const [shifts, setShifts] = useState<Shift[] | null>(null)
  const [days, setDays] = useState<DayAvail[]>(WEEKDAYS.map(() => ({ mode: 'any', start: '', end: '' })))
  const [requests, setRequests] = useState<TimeOff[]>([])
  const [savedAvail, setSavedAvail] = useState(false)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!profile) return
    const [s, a, t] = await Promise.all([
      supabase
        .from('sched_shifts')
        .select(`${SHIFT_COLUMNS}, sched_weeks!inner(status)`)
        .eq('profile_id', profile.id)
        .eq('sched_weeks.status', 'published')
        .gte('shift_date', today())
        .lte('shift_date', addDays(today(), 27))
        .order('shift_date')
        .order('start_time'),
      supabase.from('sched_availability').select('profile_id, weekday, available, start_time, end_time, note').eq('profile_id', profile.id),
      supabase.from('sched_time_off').select(TIME_OFF_COLUMNS).eq('profile_id', profile.id).order('start_date', { ascending: false }).limit(20),
    ])
    setShifts((s.data ?? []) as unknown as Shift[])
    const rows = (a.data ?? []) as Availability[]
    setDays(
      WEEKDAYS.map((_, i) => {
        const r = rows.find((x) => x.weekday === i + 1)
        if (!r) return { mode: 'any', start: '', end: '' }
        if (!r.available) return { mode: 'off', start: '', end: '' }
        if (r.start_time || r.end_time) return { mode: 'between', start: timeInput(r.start_time), end: timeInput(r.end_time) }
        return { mode: 'any', start: '', end: '' }
      }),
    )
    setRequests((t.data ?? []) as TimeOff[])
  }, [profile])

  useEffect(() => {
    load()
  }, [load])

  function setDay(i: number, next: Partial<DayAvail>) {
    setSavedAvail(false)
    setDays((all) => all.map((d, j) => (j === i ? { ...d, ...next } : d)))
  }

  async function saveAvailability() {
    if (!profile) return
    setError(null)
    const bad = days.find((d) => d.mode === 'between' && d.start && d.end && d.end <= d.start)
    if (bad) return setError('Each "between" time has to end after it starts.')
    setBusy(true)
    const rows = days.map((d, i) => ({
      profile_id: profile.id,
      weekday: i + 1,
      available: d.mode !== 'off',
      start_time: d.mode === 'between' && d.start ? d.start : null,
      end_time: d.mode === 'between' && d.end ? d.end : null,
    }))
    const { error } = await supabase.from('sched_availability').upsert(rows)
    setBusy(false)
    if (error) return setError(error.message)
    setSavedAvail(true)
  }

  async function requestOff(e: FormEvent) {
    e.preventDefault()
    if (!profile || !from) return
    const end = to || from
    if (end < from) return setError('The last day off has to be on or after the first.')
    setBusy(true)
    setError(null)
    const { error } = await supabase.from('sched_time_off').insert({ profile_id: profile.id, start_date: from, end_date: end, reason: reason.trim() || null })
    setBusy(false)
    if (error) return setError(error.message)
    setFrom('')
    setTo('')
    setReason('')
    load()
  }

  async function withdraw(id: string) {
    const { error } = await supabase.from('sched_time_off').delete().eq('id', id)
    if (error) return setError(error.message)
    load()
  }

  if (!profile) return null
  const weekHours = (shifts ?? []).filter((s) => s.shift_date <= addDays(today(), 6)).reduce((t, s) => t + shiftHours(s), 0)

  return (
    <section className="narrow">
      <PageHead title="My schedule" sub={weekHours ? `${fmtHours(weekHours)} in the next 7 days` : undefined} />
      {error && <p className="error">{error}</p>}

      <div className="card">
        <h2>Coming up</h2>
        {shifts === null ? (
          <p className="muted">Loading…</p>
        ) : shifts.length === 0 ? (
          <p className="muted">No published shifts in the next four weeks.</p>
        ) : (
          <ul className="list">
            {shifts.map((s) => (
              <li key={s.id} className="row">
                <span className="row-main">
                  <strong>{fmtLongDay(s.shift_date)}</strong>
                  <span className="muted">
                    {org.storeName(s.store_id)} · {s.position}
                    {s.note && ` · ${s.note}`}
                  </span>
                </span>
                <span className="pill">{fmtRange(s.start_time, s.end_time)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="card">
        <h2>When I can work</h2>
        <p className="muted small">Your manager sees this when building the schedule.</p>
        <div className="avail-grid">
          {WEEKDAYS.map((name, i) => (
            <div key={name} className="avail-day">
              <strong>{name}</strong>
              <select value={days[i].mode} onChange={(e) => setDay(i, { mode: e.target.value as DayAvail['mode'] })} aria-label={`${name} availability`}>
                <option value="any">Any time</option>
                <option value="between">Between…</option>
                <option value="off">Can't work</option>
              </select>
              {days[i].mode === 'between' && (
                <span className="avail-times">
                  <input type="time" value={days[i].start} onChange={(e) => setDay(i, { start: e.target.value })} aria-label={`${name} from`} />
                  <span>to</span>
                  <input type="time" value={days[i].end} onChange={(e) => setDay(i, { end: e.target.value })} aria-label={`${name} until`} />
                </span>
              )}
            </div>
          ))}
        </div>
        <button type="button" disabled={busy} onClick={saveAvailability}>
          Save availability
        </button>
        {savedAvail && <span className="notice"> Saved.</span>}
      </div>

      <div className="card">
        <h2>Time off</h2>
        <form className="inline-form" onSubmit={requestOff}>
          <label>
            First day off
            <input type="date" value={from} min={today()} onChange={(e) => setFrom(e.target.value)} required />
          </label>
          <label>
            Last day off
            <input type="date" value={to} min={from || today()} onChange={(e) => setTo(e.target.value)} placeholder="Same day" />
          </label>
          <label className="wide">
            Reason (optional)
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="wide">
            <button type="submit" disabled={busy || !from}>
              Request time off
            </button>
          </div>
        </form>
        {requests.length > 0 && (
          <ul className="list requests">
            {requests.map((r) => (
              <li key={r.id} className="row">
                <span className="row-main">
                  <strong>{r.start_date === r.end_date ? fmtDay(r.start_date) : `${fmtDay(r.start_date)} – ${fmtDay(r.end_date)}`}</strong>
                  {r.reason && <span className="muted">{r.reason}</span>}
                </span>
                <span className="row-actions">
                  <span className={`pill ${STATUS_PILL[r.status]}`}>{STATUS_LABEL[r.status]}</span>
                  {r.status === 'pending' && (
                    <button type="button" className="link" onClick={() => withdraw(r.id)}>
                      Withdraw
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
