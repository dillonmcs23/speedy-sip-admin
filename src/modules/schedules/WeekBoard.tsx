import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { useOrg } from '../../lib/org'
import PageHead from '../../components/PageHead'
import ShiftEditor, { type Draft } from './ShiftEditor'
import {
  addDays,
  canSchedule,
  fmtDay,
  fmtHours,
  fmtRange,
  fmtTime,
  fmtWeek,
  isoWeekday,
  LABOR_TARGET,
  money,
  mondayOf,
  pct,
  scheduleStores,
  SHIFT_COLUMNS,
  shiftHours,
  today,
  WEEK_COLUMNS,
  weekDates,
  type Availability,
  type LaborRow,
  type SchedPerson,
  type Shift,
  type Week,
} from './data'

type Off = { profile_id: string; start_date: string; end_date: string }

export default function WeekBoard() {
  const { profile } = useAuth()
  const org = useOrg()
  const [params, setParams] = useSearchParams()
  const manager = profile ? canSchedule(profile.role) : false

  const stores = useMemo(() => (profile ? scheduleStores(profile, org.stores) : []), [profile, org.stores])
  const storeId = params.get('store') || profile?.store_id || stores[0]?.id || ''
  const weekStart = mondayOf(params.get('week') || today())
  const days = weekDates(weekStart)

  const [week, setWeek] = useState<Week | null>(null)
  const [shifts, setShifts] = useState<Shift[]>([])
  const [people, setPeople] = useState<SchedPerson[]>([])
  const [avail, setAvail] = useState<Availability[]>([])
  const [off, setOff] = useState<Off[]>([])
  const [summary, setSummary] = useState<LaborRow | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [editing, setEditing] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function go(next: { store?: string; week?: string }) {
    const p = new URLSearchParams(params)
    if (next.store !== undefined) p.set('store', next.store)
    if (next.week !== undefined) p.set('week', next.week)
    setParams(p, { replace: true })
  }

  const load = useCallback(async () => {
    if (!storeId) return
    const w = await supabase.from('sched_weeks').select(WEEK_COLUMNS).eq('store_id', storeId).eq('week_start', weekStart).maybeSingle()
    const wk = (w.data as Week | null) ?? null
    setWeek(wk)
    if (wk) {
      const s = await supabase.from('sched_shifts').select(SHIFT_COLUMNS).eq('week_id', wk.id).order('start_time')
      setShifts((s.data ?? []) as Shift[])
    } else {
      setShifts([])
    }
    if (manager) {
      const [o, sum] = await Promise.all([
        supabase.rpc('schedule_time_off', { from_date: weekStart, to_date: addDays(weekStart, 6) }),
        supabase.rpc('labor_summary', { from_week: weekStart, to_week: weekStart }),
      ])
      setOff((o.data ?? []) as Off[])
      setSummary(((sum.data ?? []) as LaborRow[]).find((r) => r.store_id === storeId) ?? null)
    }
    setLoaded(true)
  }, [storeId, weekStart, manager])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    supabase.rpc('schedule_people').then(({ data }) => setPeople((data ?? []) as SchedPerson[]))
    if (manager) {
      supabase
        .from('sched_availability')
        .select('profile_id, weekday, available, start_time, end_time, note')
        .then(({ data }) => setAvail((data ?? []) as Availability[]))
    }
  }, [manager])

  // Everyone at this store, plus anyone from elsewhere who has a shift here this week.
  const rows = useMemo(() => {
    const here = people.filter((p) => p.store_id === storeId)
    const extra = [...new Set(shifts.map((s) => s.profile_id).filter((id): id is string => !!id && !here.some((p) => p.id === id)))]
    const visitors = extra.map((id) => people.find((p) => p.id === id) ?? { id, name: org.personName(id) || 'Someone', role: 'team_member' as const, store_id: '' })
    return [...here, ...visitors]
  }, [people, shifts, storeId, org])

  const openShifts = shifts.filter((s) => !s.profile_id)
  const visibleRows = manager ? rows : rows.filter((p) => p.id === profile?.id || shifts.some((s) => s.profile_id === p.id))
  const dayHours = days.map((d) => shifts.filter((s) => s.shift_date === d).reduce((t, s) => t + shiftHours(s), 0))
  const totalHours = dayHours.reduce((a, b) => a + b, 0)

  function noteFor(personId: string, date: string): { text: string; bad: boolean } | null {
    if (off.some((o) => o.profile_id === personId && o.start_date <= date && o.end_date >= date)) return { text: 'Off', bad: true }
    const a = avail.find((x) => x.profile_id === personId && x.weekday === isoWeekday(date))
    if (!a) return null
    if (!a.available) return { text: "Can't work", bad: true }
    if (a.start_time || a.end_time) return { text: `${fmtTime(a.start_time) || 'open'}–${fmtTime(a.end_time) || 'close'}`, bad: false }
    return null
  }

  async function ensureWeek(): Promise<Week | null> {
    if (week) return week
    const { data, error } = await supabase.from('sched_weeks').insert({ store_id: storeId, week_start: weekStart }).select(WEEK_COLUMNS).single()
    if (error) {
      setError(error.message)
      return null
    }
    setWeek(data as Week)
    return data as Week
  }

  async function saveShift(d: Draft) {
    setError(null)
    const wk = await ensureWeek()
    if (!wk) return
    const row = {
      week_id: wk.id,
      profile_id: d.profile_id || null,
      position: d.position,
      shift_date: d.shift_date,
      start_time: d.start_time,
      end_time: d.end_time,
      break_minutes: d.break_minutes,
      note: d.note.trim() || null,
    }
    const res = d.id ? await supabase.from('sched_shifts').update(row).eq('id', d.id) : await supabase.from('sched_shifts').insert(row)
    if (res.error) return setError(res.error.message)
    setEditing(null)
    load()
  }

  async function deleteShift(id: string) {
    const { error } = await supabase.from('sched_shifts').delete().eq('id', id)
    if (error) return setError(error.message)
    setEditing(null)
    load()
  }

  async function copyLastWeek() {
    setBusy(true)
    setError(null)
    const prev = await supabase.from('sched_weeks').select('id').eq('store_id', storeId).eq('week_start', addDays(weekStart, -7)).maybeSingle()
    if (!prev.data) {
      setBusy(false)
      return setError('There is no schedule for last week to copy.')
    }
    const old = await supabase.from('sched_shifts').select(SHIFT_COLUMNS).eq('week_id', prev.data.id)
    const wk = await ensureWeek()
    if (wk && old.data?.length) {
      const fresh = (old.data as Shift[]).map((s) => ({
        week_id: wk.id,
        profile_id: s.profile_id,
        position: s.position,
        shift_date: addDays(s.shift_date, 7),
        start_time: s.start_time,
        end_time: s.end_time,
        break_minutes: s.break_minutes,
        note: s.note,
      }))
      const { error } = await supabase.from('sched_shifts').insert(fresh)
      if (error) setError(error.message)
    }
    setBusy(false)
    load()
  }

  async function setStatus(status: 'draft' | 'published') {
    const wk = await ensureWeek()
    if (!wk) return
    setBusy(true)
    const { error } = await supabase.from('sched_weeks').update({ status }).eq('id', wk.id)
    setBusy(false)
    if (error) return setError(error.message)
    load()
  }

  function newShift(profileId: string, date: string) {
    setEditing({ profile_id: profileId, shift_date: date, start_time: '07:00', end_time: '15:00', break_minutes: 30, position: 'Crew', note: '' })
  }

  function cell(personId: string | null, date: string) {
    const list = shifts.filter((s) => s.profile_id === personId && s.shift_date === date)
    const note = personId && manager ? noteFor(personId, date) : null
    return (
      <td key={date} className={note?.bad ? 'cell-off' : undefined}>
        {list.map((s) => {
          const label = (
            <>
              <strong>{fmtRange(s.start_time, s.end_time)}</strong>
              <span>{s.position}</span>
            </>
          )
          return manager ? (
            <button
              key={s.id}
              type="button"
              className={`shift-chip ${note?.bad ? 'warn' : ''}`}
              onClick={() => setEditing({ ...s, profile_id: s.profile_id ?? '', note: s.note ?? '' })}
              title={s.note ?? undefined}
            >
              {label}
            </button>
          ) : (
            <span key={s.id} className={`shift-chip ${s.profile_id === profile?.id ? 'mine' : ''}`} title={s.note ?? undefined}>
              {label}
            </span>
          )
        })}
        {note && <span className={`avail-note ${note.bad ? 'bad' : ''}`}>{note.text}</span>}
        {manager && (
          <button type="button" className="add-shift" onClick={() => newShift(personId ?? '', date)} aria-label={`Add shift ${fmtDay(date)}`}>
            +
          </button>
        )}
      </td>
    )
  }

  if (!profile) return null
  if (org.loaded && stores.length === 0) {
    return (
      <section>
        <PageHead title="Schedule" />
        <div className="card empty">You aren't set up at a store yet. Ask your manager to add you to one.</div>
      </section>
    )
  }

  const status = week?.status ?? 'draft'
  const laborPct = summary?.net_sales ? summary.cost / summary.net_sales : null

  return (
    <section>
      <PageHead title="Schedule" sub={manager ? 'Build the week, then publish it so the team can see it.' : 'Your store’s published schedule.'}>
        {manager && (
          <>
            {shifts.length === 0 && (
              <button type="button" className="secondary" disabled={busy} onClick={copyLastWeek}>
                Copy last week
              </button>
            )}
            {status === 'draft' ? (
              <button type="button" disabled={busy || shifts.length === 0} onClick={() => setStatus('published')}>
                Publish week
              </button>
            ) : (
              <button type="button" className="secondary" disabled={busy} onClick={() => setStatus('draft')}>
                Back to draft
              </button>
            )}
          </>
        )}
      </PageHead>

      <div className="toolbar">
        {stores.length > 1 && (
          <select value={storeId} onChange={(e) => go({ store: e.target.value })} aria-label="Store">
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
        <div className="week-nav">
          <button type="button" className="secondary small" onClick={() => go({ week: addDays(weekStart, -7) })} aria-label="Previous week">
            ‹
          </button>
          <strong>{fmtWeek(weekStart)}</strong>
          <button type="button" className="secondary small" onClick={() => go({ week: addDays(weekStart, 7) })} aria-label="Next week">
            ›
          </button>
          {weekStart !== mondayOf(today()) && (
            <button type="button" className="link" onClick={() => go({ week: mondayOf(today()) })}>
              This week
            </button>
          )}
        </div>
        {manager && <span className={`pill ${status === 'published' ? 'st-fixed' : 'st-ack'}`}>{status === 'published' ? 'Published' : 'Draft'}</span>}
      </div>

      {error && <p className="error">{error}</p>}

      {!loaded ? (
        <p className="muted">Loading…</p>
      ) : !manager && !week ? (
        <div className="card empty">This week's schedule isn't posted yet.</div>
      ) : (
        <div className="sched-scroll">
          <table className="sched-grid">
            <thead>
              <tr>
                <th scope="col">Team</th>
                {days.map((d) => (
                  <th key={d} scope="col" className={d === today() ? 'today' : undefined}>
                    {fmtDay(d)}
                  </th>
                ))}
                <th scope="col">Hours</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((p) => {
                const hours = shifts.filter((s) => s.profile_id === p.id).reduce((t, s) => t + shiftHours(s), 0)
                return (
                  <tr key={p.id} className={p.id === profile.id ? 'me-row' : undefined}>
                    <th scope="row">
                      {p.name}
                      {p.store_id && p.store_id !== storeId && <span className="muted small"> · {org.storeName(p.store_id)}</span>}
                    </th>
                    {days.map((d) => cell(p.id, d))}
                    <td className={`hours ${hours > 40 ? 'over' : ''}`}>{hours ? fmtHours(hours) : ''}</td>
                  </tr>
                )
              })}
              {(manager || openShifts.length > 0) && (
                <tr className="open-row">
                  <th scope="row">Open shifts</th>
                  {days.map((d) => cell(null, d))}
                  <td className="hours">{openShifts.length ? fmtHours(openShifts.reduce((t, s) => t + shiftHours(s), 0)) : ''}</td>
                </tr>
              )}
            </tbody>
            {manager && (
              <tfoot>
                <tr>
                  <th scope="row">Hours</th>
                  {dayHours.map((h, i) => (
                    <td key={days[i]}>{h ? fmtHours(h) : ''}</td>
                  ))}
                  <td className="hours">{fmtHours(totalHours)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {manager && summary && (
        <div className="labor-strip card">
          <div>
            <span className="muted small">Scheduled labor</span>
            <strong>{money(summary.cost)}</strong>
          </div>
          <div>
            <span className="muted small">Hours</span>
            <strong>{fmtHours(summary.hours)}</strong>
          </div>
          <div>
            <span className="muted small">Labor % of sales</span>
            <strong className={laborPct !== null && laborPct > LABOR_TARGET ? 'over' : undefined}>{laborPct !== null ? pct(laborPct) : '—'}</strong>
          </div>
          {summary.unrated_hours > 0 && <p className="muted small wide">{fmtHours(summary.unrated_hours)} have no wage set, so they aren't in the cost.</p>}
          {summary.open_hours > 0 && <p className="muted small wide">{fmtHours(summary.open_hours)} of open shifts aren't in the cost until someone is assigned.</p>}
        </div>
      )}

      {editing && (
        <ShiftEditor
          draft={editing}
          days={days}
          people={rows}
          shifts={shifts}
          warnFor={(pid, date) => (pid ? noteFor(pid, date) : null)}
          onSave={saveShift}
          onDelete={deleteShift}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  )
}
