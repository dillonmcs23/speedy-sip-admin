import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { useOrg } from '../../lib/org'
import PageHead from '../../components/PageHead'
import { addDays, fmtDay, TIME_OFF_COLUMNS, today, type TimeOff } from './data'

// Time-off requests from people at stores this manager schedules.
export default function Requests() {
  const { profile } = useAuth()
  const org = useOrg()
  const [rows, setRows] = useState<TimeOff[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('sched_time_off')
      .select(TIME_OFF_COLUMNS)
      .gte('end_date', addDays(today(), -30))
      .order('start_date')
      .limit(200)
    setRows((data ?? []) as TimeOff[])
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function decide(id: string, status: 'approved' | 'denied') {
    setError(null)
    const { error } = await supabase.from('sched_time_off').update({ status }).eq('id', id)
    if (error) return setError(error.message)
    load()
  }

  if (!profile) return null
  // Your own requests go to someone above you, unless you're an owner.
  const theirs = (rows ?? []).filter((r) => profile.role === 'owner' || r.profile_id !== profile.id)
  const pending = theirs.filter((r) => r.status === 'pending')
  const decided = theirs.filter((r) => r.status !== 'pending' && r.end_date >= today())

  const range = (r: TimeOff) => (r.start_date === r.end_date ? fmtDay(r.start_date) : `${fmtDay(r.start_date)} – ${fmtDay(r.end_date)}`)

  return (
    <section className="narrow">
      <PageHead title="Time off" sub="Approve or deny requests from your team." />
      {error && <p className="error">{error}</p>}
      {rows === null ? (
        <p className="muted">Loading…</p>
      ) : (
        <>
          <div className="card">
            <h2>Waiting on you</h2>
            {pending.length === 0 ? (
              <p className="muted">No requests waiting.</p>
            ) : (
              <ul className="list">
                {pending.map((r) => (
                  <li key={r.id} className="row">
                    <span className="row-main">
                      <strong>{org.personName(r.profile_id)}</strong>
                      <span className="muted">
                        {range(r)}
                        {r.reason && ` · ${r.reason}`}
                      </span>
                    </span>
                    <span className="row-actions">
                      <button type="button" className="small" onClick={() => decide(r.id, 'approved')}>
                        Approve
                      </button>
                      <button type="button" className="small secondary" onClick={() => decide(r.id, 'denied')}>
                        Deny
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {decided.length > 0 && (
            <div className="card">
              <h2>Upcoming, already decided</h2>
              <ul className="list">
                {decided.map((r) => (
                  <li key={r.id} className="row">
                    <span className="row-main">
                      <strong>{org.personName(r.profile_id)}</strong>
                      <span className="muted">{range(r)}</span>
                    </span>
                    <span className="row-actions">
                      <span className={`pill ${r.status === 'approved' ? 'st-fixed' : 'st-new'}`}>{r.status === 'approved' ? 'Approved' : 'Denied'}</span>
                      <button type="button" className="link" onClick={() => decide(r.id, r.status === 'approved' ? 'denied' : 'approved')}>
                        Change
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  )
}
