import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { useOrg } from '../../lib/org'
import { canManageRepairs } from '../../lib/roles'
import { EQUIPMENT_LABELS, itemLabel, STATUS, URGENCY } from '../../lib/equipment'
import PageHead from '../../components/PageHead'
import { ago, money, REPAIR_COLUMNS, signedUrls, uploadPhotos, type Repair, type Work } from './data'

type Event = { id: number; at: string; by: string | null; what: string }

export default function RepairDetail() {
  const { id } = useParams()
  const { profile } = useAuth()
  const org = useOrg()
  const [repair, setRepair] = useState<Repair | null | undefined>(undefined)
  const [events, setEvents] = useState<Event[]>([])
  const [work, setWork] = useState<Work[]>([])
  const [photos, setPhotos] = useState<string[]>([])
  const [plan, setPlan] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [rate, setRate] = useState('')
  const [fixing, setFixing] = useState(false)
  const [after, setAfter] = useState<string[]>([])

  const load = useCallback(async () => {
    const { data } = await supabase.from('repairs').select(REPAIR_COLUMNS).eq('id', id!).maybeSingle()
    setRepair((data as Repair) ?? null)
    if (!data) return
    setPlan(data.plan ?? '')
    setRate(data.rate_override == null ? '' : String(data.rate_override))
    setPhotos(await signedUrls('repair-photos', data.photo_paths))
    setAfter(await signedUrls('repair-photos', data.fixed_photo_paths ?? []))
    const [ev, wk] = await Promise.all([
      supabase.from('repair_events').select('id, at, by, what').eq('repair_id', id!).order('at'),
      supabase.from('repair_work').select('*').eq('repair_id', id!).order('work_date'),
    ])
    setEvents((ev.data ?? []) as Event[])
    setWork((wk.data ?? []) as Work[])
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  if (repair === undefined || !profile) return <p className="muted">Loading…</p>
  if (repair === null) return <div className="card empty">That repair isn't there, or you can't see it.</div>

  const manage = canManageRepairs(profile.role)
  const assign = profile.role === 'owner' || profile.role === 'dm'
  const logsWork = profile.role === 'tech' || profile.role === 'owner'
  const techs = org.people.filter((p) => p.role === 'tech' || p.role === 'owner')

  async function update(change: Partial<Repair>) {
    setError(null)
    setNotice(null)
    const { error } = await supabase.from('repairs').update(change).eq('id', repair!.id)
    if (error) setError(error.message)
    await load()
  }

  // Fixed needs an after photo. Then the job is billed: one invoice per paid
  // tech with unbilled work here, sent to Dillon or Jim to approve.
  async function markFixed(files: File[]) {
    if (!files.length) return
    setError(null)
    setNotice(null)
    setFixing(true)
    try {
      const paths = await uploadPhotos('repair-photos', repair!.store_id, files.slice(0, 3))
      const { error } = await supabase.from('repairs').update({ status: 'fixed', fixed_photo_paths: paths }).eq('id', repair!.id)
      if (error) throw error
      const techs = [...new Set(work.filter((w) => !w.invoice_id && !w.payment_id).map((w) => w.tech_id))]
      const sent: string[] = []
      for (const t of techs) {
        if (t !== profile!.id && profile!.role !== 'owner') continue
        const { data } = await supabase.functions.invoke('send-invoice', { body: { action: 'create', repair_id: repair!.id, tech_id: t, labels: EQUIPMENT_LABELS } })
        if (data?.number) sent.push(`Invoice #${data.number} (${money(Number(data.total))}) is waiting for Dillon or Jim to approve`)
      }
      setNotice(sent.length ? sent.join('. ') + '.' : 'Marked fixed.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not mark it fixed.')
    }
    setFixing(false)
    await load()
  }

  async function saveRate() {
    const v = rate.trim() === '' ? null : Number(rate)
    await update({ rate_override: v })
  }

  return (
    <section className="narrow">
      <p>
        <Link to="/repairs" className="link">
          ← All repairs
        </Link>
      </p>
      <PageHead title={itemLabel(repair.item, repair.other_item)} sub={`${org.storeName(repair.store_id)} · reported ${ago(repair.created_at)} by ${org.personName(repair.reported_by) || repair.reporter_name || 'someone'}${repair.via_qr ? ' (store QR code)' : ''}`}>
        <span className={`pill st-${repair.status}`}>{STATUS[repair.status]}</span>
      </PageHead>

      <div className="card">
        <p className={`urg urg-${repair.urgency}`}>{URGENCY[repair.urgency]}</p>
        <p className="problem">{repair.problem}</p>
        {photos.length > 0 && (
          <div className="photos">
            {photos.map((u) => (
              <a key={u} href={u} target="_blank" rel="noreferrer">
                <img src={u} alt="Photo of the problem" />
              </a>
            ))}
          </div>
        )}
        {after.length > 0 && (
          <>
            <p className="muted">After the fix:</p>
            <div className="photos">
              {after.map((u) => (
                <a key={u} href={u} target="_blank" rel="noreferrer">
                  <img src={u} alt="Photo after the fix" />
                </a>
              ))}
            </div>
          </>
        )}
        <p className="muted">Assigned to: {org.personName(repair.tech_id) || 'nobody yet'}</p>
        {repair.plan && (
          <p>
            <strong>Plan:</strong> {repair.plan}
          </p>
        )}
      </div>

      {manage && (
        <div className="card form">
          <h2>Update</h2>
          <div className="steps">
            {repair.status === 'new' && (
              <button type="button" onClick={() => update({ status: 'ack' })}>
                Got it
              </button>
            )}
            {repair.status !== 'fixed' ? (
              <label className="button secondary file-button">
                {fixing ? 'Saving…' : 'Fixed: add after photo'}
                <input type="file" accept="image/*" capture="environment" multiple hidden disabled={fixing} onChange={(e) => markFixed(Array.from(e.target.files ?? []))} />
              </label>
            ) : (
              <button type="button" className="secondary" onClick={() => update({ status: 'ack' })}>
                Reopen
              </button>
            )}
          </div>
          {repair.status !== 'fixed' && (
            <label>
              Plan to fix it
              <textarea rows={2} value={plan} onChange={(e) => setPlan(e.target.value)} placeholder="Ordering a new pump, there Thursday morning" />
              <button type="button" className="secondary" disabled={!plan.trim() || plan === repair.plan} onClick={() => update({ plan: plan.trim(), status: 'planned' })}>
                Save plan
              </button>
            </label>
          )}
          {assign && (
            <label>
              Assigned to
              <select value={repair.tech_id ?? ''} onChange={(e) => update({ tech_id: e.target.value || null })}>
                <option value="">Nobody</option>
                {techs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {profile.role === 'owner' && (
            <label>
              Hourly rate for this job (blank = normal rate)
              <span className="two-col">
                <input type="number" min="0" step="0.5" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Normal rate" />
                <button type="button" className="secondary" disabled={rate === (repair.rate_override == null ? '' : String(repair.rate_override))} onClick={saveRate}>
                  Save rate
                </button>
              </span>
            </label>
          )}
          {error && <p className="error">{error}</p>}
        </div>
      )}
      {notice && <p className="notice">{notice}</p>}

      {logsWork && <WorkLog repair={repair} work={work} onSaved={load} personName={org.personName} />}

      <div className="card">
        <h2>History</h2>
        <ul className="history">
          {events.map((e) => (
            <li key={e.id}>
              <span>{e.what}</span>
              <span className="muted">
                {org.personName(e.by)} · {new Date(e.at).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

function WorkLog({ repair, work, onSaved, personName }: { repair: Repair; work: Work[]; onSaved: () => void; personName: (id: string) => string }) {
  const { profile } = useAuth()
  const today = new Date().toLocaleDateString('en-CA')
  const [date, setDate] = useState(today)
  const [hours, setHours] = useState('')
  const [amount, setAmount] = useState('')
  const [miles, setMiles] = useState('')
  const [card, setCard] = useState<'mine' | 'company'>('mine')
  const [note, setNote] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function add(e: FormEvent) {
    e.preventDefault()
    const h = Number(hours || 0)
    const r = Number(amount || 0)
    const mi = Number(miles || 0)
    if (!(h > 0 || r > 0 || mi > 0)) return setError('Add hours, miles or a receipt amount.')
    setBusy(true)
    setError(null)
    try {
      const receipt_paths = await uploadPhotos('receipts', profile!.id, files)
      const { error } = await supabase.from('repair_work').insert({
        repair_id: repair.id,
        tech_id: profile!.id,
        work_date: date || today,
        hours: h,
        receipts: card === 'mine' ? r : 0,
        company_receipts: card === 'company' ? r : 0,
        miles: mi,
        note: note.trim() || null,
        receipt_paths,
      })
      if (error) throw error
      // Logging work means the tech has it.
      if (repair.status === 'new') await supabase.from('repairs').update({ status: 'ack' }).eq('id', repair.id)
      setHours('')
      setAmount('')
      setMiles('')
      setNote('')
      setFiles([])
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.')
    }
    setBusy(false)
  }

  async function remove(w: Work) {
    await supabase.from('repair_work').delete().eq('id', w.id)
    onSaved()
  }

  const totalH = work.reduce((s, w) => s + Number(w.hours), 0)
  const mine = work.reduce((s, w) => s + Number(w.receipts), 0)
  const company = work.reduce((s, w) => s + Number(w.company_receipts ?? 0), 0)
  const totalMi = work.reduce((s, w) => s + Number(w.miles ?? 0), 0)

  return (
    <div className="card form">
      <h2>Time and receipts</h2>
      {work.length > 0 && (
        <ul className="history">
          {work.map((w) => (
            <li key={w.id}>
              <span>
                {w.work_date} · {Number(w.hours)} hr
                {Number(w.miles) > 0 && ` · ${Number(w.miles)} mi`}
                {Number(w.receipts) > 0 && ` · ${money(Number(w.receipts))} my card`}
                {Number(w.company_receipts) > 0 && ` · ${money(Number(w.company_receipts))} company card`}
                {w.note && ` · ${w.note}`}
              </span>
              <span className="muted">
                {personName(w.tech_id)} · <span className="pill log-status">{w.invoice_id || w.payment_id ? 'Billed' : 'Not billed'}</span>
                {!w.payment_id && !w.invoice_id && (w.tech_id === profile?.id || profile?.role === 'owner') && (
                  <button type="button" className="link" onClick={() => remove(w)}>
                    Remove
                  </button>
                )}
              </span>
            </li>
          ))}
          <li>
            <strong>
              Total: {totalH} hr{totalMi > 0 && ` · ${totalMi} mi`} · {money(mine)} to pay back{company > 0 && ` · ${money(company)} company card`}
            </strong>
          </li>
        </ul>
      )}
      <form onSubmit={add} className="form">
        <div className="two-col">
          <label>
            Hours
            <input type="number" min="0" step="0.25" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} placeholder="1.5" />
          </label>
          <label>
            Date
            <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
        <label>
          Miles driven (round trip)
          <input type="number" min="0" step="1" inputMode="numeric" value={miles} onChange={(e) => setMiles(e.target.value)} placeholder="0" />
        </label>
        <label>
          Receipt amount $
          <input type="number" min="0" step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
        </label>
        {Number(amount) > 0 && (
          <fieldset>
            <legend>Paid with</legend>
            <label className="choice">
              <input type="radio" name="card" checked={card === 'mine'} onChange={() => setCard('mine')} />
              My card (pay me back)
            </label>
            <label className="choice">
              <input type="radio" name="card" checked={card === 'company'} onChange={() => setCard('company')} />
              Company card
            </label>
          </fieldset>
        )}
        <label>
          What you did
          <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Replaced pump, parts from Home Depot" />
        </label>
        <label>
          Receipt photo
          <input type="file" accept="image/*,application/pdf" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 4))} />
        </label>
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </form>
      <p className="muted small">When you mark it fixed (with an after photo), this job's invoice goes to Dillon or Jim to approve, then to Speedy Sip AP.</p>
    </div>
  )
}
