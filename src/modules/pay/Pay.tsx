import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { useOrg } from '../../lib/org'
import { EQUIPMENT_LABELS, itemLabel } from '../../lib/equipment'
import PageHead from '../../components/PageHead'
import { money } from '../repairs/data'

type PaidPerson = { id: string; full_name: string | null; email: string; hourly_rate: number | null }
type Line = {
  id: string
  repair_id: string
  tech_id: string
  hours: number
  receipts: number
  company_receipts: number
  miles: number
  note: string | null
  invoice_id: string | null
  payment_id: string | null
  paid_rate: number | null
  work_date: string
  repairs: { store_id: string; item: string; other_item: string | null; rate_override: number | null } | null
}
type Invoice = { id: string; number: number; tech_id: string; repair_id: string | null; hours: number; rate: number; labor: number; receipts: number; company_receipts: number; miles: number; mileage_rate: number; mileage: number; total: number; note: string | null; status: 'pending' | 'approved' | 'paid' | 'returned'; returned_reason: string | null; sent_at: string; emailed_at: string | null; approved_at: string | null; approved_by: string | null; paid_at: string | null }
type Settings = { live: boolean; mileage_rate: number; test_to: string[]; alert_to: string[]; approve_to: string[]; invoice_to: string[]; report_to: string[] }

const STATUS_LABEL: Record<Invoice['status'], string> = { pending: 'Needs approval', approved: 'Sent to AP', paid: 'Paid', returned: 'Sent back' }
const STATUS_CLASS: Record<Invoice['status'], string> = { pending: 'st-new', approved: 'st-planned', paid: 'st-fixed', returned: 'st-ack' }

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

// Invoices. A paid tech (Mark) sees what he hasn't billed yet and sends it as
// one invoice, which is emailed to Speedy Sip AP. Owners see every invoice and
// mark them paid.
export default function Pay() {
  const { profile } = useAuth()
  const org = useOrg()
  const owner = profile?.role === 'owner'
  const [people, setPeople] = useState<PaidPerson[]>([])
  const [lines, setLines] = useState<Line[]>([])
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [confirm, setConfirm] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [mrate, setMrate] = useState('')
  const [reason, setReason] = useState('')

  const load = useCallback(async () => {
    const [p, l, inv] = await Promise.all([
      supabase.from('profiles').select('id, full_name, email, hourly_rate').eq('is_paid', true).eq('active', true),
      supabase
        .from('repair_work')
        .select('id, repair_id, tech_id, hours, receipts, company_receipts, miles, note, invoice_id, payment_id, paid_rate, work_date, repairs(store_id, item, other_item, rate_override)')
        .order('work_date', { ascending: false })
        .limit(2000),
      supabase.from('invoices').select('*').order('sent_at', { ascending: false }).limit(200),
    ])
    setPeople((p.data ?? []) as PaidPerson[])
    setLines((l.data ?? []) as unknown as Line[])
    setInvoices((inv.data ?? []) as Invoice[])
    const st = await supabase.from('notify_settings').select('live, mileage_rate, test_to, alert_to, approve_to, invoice_to, report_to').maybeSingle()
    if (st.data) {
      setSettings(st.data as Settings)
      setMrate(String(st.data.mileage_rate))
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const rateOf = (techId: string) => Number(people.find((p) => p.id === techId)?.hourly_rate ?? 0)
  const unbilled = (techId: string) => lines.filter((l) => l.tech_id === techId && !l.invoice_id && !l.payment_id)

  async function send(techId: string) {
    const key = `send-${techId}`
    if (confirm !== key) return setConfirm(key)
    setConfirm(null)
    setBusy(true)
    setError(null)
    setMsg(null)
    const body = { action: 'create', tech_id: techId, note, labels: EQUIPMENT_LABELS }
    const { data, error } = await supabase.functions.invoke('send-invoice', { body })
    if (error || data?.error) {
      setError(data?.error ?? (await error?.context?.json?.().catch(() => null))?.error ?? 'Could not send it. Try again.')
    } else {
      setNote('')
      setMsg(`Invoice #${data.number} for ${money(Number(data.total))} is waiting for Dillon or Jim to approve. Then it goes to Speedy Sip AP.`)
    }
    setBusy(false)
    load()
  }

  async function act(inv: Invoice, action: 'approve' | 'return' | 'resend') {
    const key = `${action}-${inv.id}`
    if (action !== 'resend' && confirm !== key) return setConfirm(key)
    setConfirm(null)
    setBusy(true)
    setMsg(null)
    setError(null)
    const { data, error } = await supabase.functions.invoke('send-invoice', { body: { action, invoice_id: inv.id, reason, labels: EQUIPMENT_LABELS } })
    if (error || data?.error) setError(data?.error ?? (await error?.context?.json?.().catch(() => null))?.error ?? 'Something went wrong.')
    else
      setMsg(
        action === 'approve'
          ? `Approved. Invoice #${inv.number} ${data.emailed ? 'was emailed to Speedy Sip AP' : 'is approved, but the email did not go out'}.`
          : action === 'return'
            ? `Invoice #${inv.number} was sent back. Its hours and receipts can be fixed and billed again.`
            : data.emailed
              ? `Invoice #${inv.number} was emailed again.`
              : 'The email did not go out.',
      )
    setReason('')
    setBusy(false)
    load()
  }

  async function saveSettings(change: Partial<Settings>) {
    const { error } = await supabase.from('notify_settings').update({ ...change, updated_at: new Date().toISOString() }).eq('id', true)
    if (error) setError(error.message)
    load()
  }

  async function reportNow() {
    setBusy(true)
    setMsg(null)
    const { data, error } = await supabase.functions.invoke('repair-report', { body: {} })
    setMsg(error || !data?.emailed ? 'The report email did not go out.' : `Last month's report (${money(Number(data.total))} spend) was emailed.`)
    setBusy(false)
  }

  async function setPaid(inv: Invoice, paid: boolean) {
    const key = `paid-${inv.id}`
    if (paid && confirm !== key) return setConfirm(key)
    setConfirm(null)
    const { error } = await supabase.rpc('set_invoice_paid', { p_invoice: inv.id, p_paid: paid })
    if (error) setError(error.message)
    load()
  }

  const byStore = useMemo(() => {
    const out: Record<string, number> = {}
    for (const l of lines) {
      const rate = l.paid_rate ?? l.repairs?.rate_override ?? rateOf(l.tech_id)
      const k = l.repairs?.store_id ?? '?'
      out[k] = (out[k] ?? 0) + Number(l.hours) * Number(rate) + Number(l.receipts) + Number(l.company_receipts ?? 0) + Number(l.miles ?? 0) * Number(settings?.mileage_rate ?? 0)
    }
    return Object.entries(out).sort((a, b) => b[1] - a[1])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, people, settings])
  const maxStore = byStore[0]?.[1] ?? 1

  if (!profile) return null
  const billers = owner ? people : people.filter((p) => p.id === profile.id)
  const needApproval = invoices.filter((i) => i.status === 'pending')
  const waiting = invoices.filter((i) => i.status === 'approved')
  const paid = invoices.filter((i) => i.status === 'paid' || i.status === 'returned')

  const lineRow = (l: Line) => (
    <li key={l.id}>
      <span>
        {l.work_date} · <Link to={`/repairs/${l.repair_id}`}>{org.storeName(l.repairs?.store_id)} · {l.repairs ? itemLabel(l.repairs.item, l.repairs.other_item) : ''}</Link>
        {l.note && <span className="muted"> · {l.note}</span>}
      </span>
      <span className="muted">
        {Number(l.hours)} hr{Number(l.miles) > 0 && ` · ${Number(l.miles)} mi`}{Number(l.receipts) > 0 && ` · ${money(Number(l.receipts))} my card`}
        {Number(l.company_receipts) > 0 && ` · ${money(Number(l.company_receipts))} company`}
      </span>
    </li>
  )

  const invoiceCard = (inv: Invoice) => (
    <li key={inv.id} className="card invoice">
      <button type="button" className="plain inv-head" onClick={() => setOpen(open === inv.id ? null : inv.id)} aria-expanded={open === inv.id}>
        <span>
          <strong>Invoice #{inv.number}</strong>
          <span className="muted">
            {' '}
            · {owner ? `${org.personName(inv.tech_id)} · ` : ''}
            {day(inv.sent_at)}
          </span>
        </span>
        <span className="inv-total">
          {money(Number(inv.total))} <span className={`pill ${STATUS_CLASS[inv.status]}`}>{STATUS_LABEL[inv.status]}</span>
        </span>
      </button>
      {open === inv.id && (
        <div>
          {inv.status !== 'returned' && <ul className="history">{lines.filter((l) => l.invoice_id === inv.id).map(lineRow)}</ul>}
          <p className="muted">
            {money(Number(inv.labor))} labor ({Number(inv.hours)} hr)
            {Number(inv.miles) > 0 && ` + ${money(Number(inv.mileage))} mileage (${Number(inv.miles)} mi × ${money(Number(inv.mileage_rate))})`} + {money(Number(inv.receipts))} pay-back receipts
            {Number(inv.company_receipts) > 0 && ` · ${money(Number(inv.company_receipts))} on company card (not owed)`}
          </p>
          <p className="muted small">
            Sent {day(inv.sent_at)}
            {inv.approved_at && ` · approved ${day(inv.approved_at)} by ${org.personName(inv.approved_by)}`}
            {inv.paid_at && ` · paid ${day(inv.paid_at)}`}
          </p>
          {inv.note && <p>Note: {inv.note}</p>}
          {inv.returned_reason && <p>Sent back: {inv.returned_reason}</p>}
          <div className="steps">
            {owner && inv.status === 'pending' && (
              <>
                <button type="button" disabled={busy} onClick={() => act(inv, 'approve')}>
                  {confirm === `approve-${inv.id}` ? 'Tap again: approve and send to AP' : 'Approve'}
                </button>
                {confirm === `return-${inv.id}` && <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="Why? (Mark sees this)" />}
                <button type="button" className="secondary" disabled={busy} onClick={() => act(inv, 'return')}>
                  {confirm === `return-${inv.id}` ? 'Tap again to send back' : 'Send back'}
                </button>
              </>
            )}
            {owner && inv.status === 'approved' && (
              <button type="button" onClick={() => setPaid(inv, true)}>
                {confirm === `paid-${inv.id}` ? 'Tap again to mark paid' : 'Mark paid'}
              </button>
            )}
            {owner && inv.status === 'paid' && (
              <button type="button" className="secondary" onClick={() => setPaid(inv, false)}>
                Undo paid
              </button>
            )}
            {(inv.status === 'approved' || inv.status === 'paid') && (
              <button type="button" className="secondary" disabled={busy} onClick={() => act(inv, 'resend')}>
                Email AP again
              </button>
            )}
          </div>
        </div>
      )}
    </li>
  )

  return (
    <section className="narrow">
      <PageHead
        title="Invoices"
        sub={owner ? 'Approve repair invoices, then they go to Speedy Sip AP. Mark them paid here.' : 'Log hours, miles and receipts on each repair. Marking a job fixed sends its invoice for approval.'}
      />
      {msg && <p className="notice">{msg}</p>}
      {error && <p className="error">{error}</p>}

      {owner && people.length === 0 && <div className="card empty">Nobody is set up to be paid yet. On the Team page, add Mark as a Repair tech and turn on "Paid for repairs" with his hourly rate.</div>}

      {billers.map((p) => {
        const mine = unbilled(p.id)
        const hours = mine.reduce((s, l) => s + Number(l.hours), 0)
        const receipts = mine.reduce((s, l) => s + Number(l.receipts), 0)
        const rate = Number(p.hourly_rate ?? 0)
        const labor = mine.reduce((s, l) => s + Number(l.hours) * Number(l.repairs?.rate_override ?? rate), 0)
        const miles = mine.reduce((s, l) => s + Number(l.miles ?? 0), 0)
        const mileage = miles * Number(settings?.mileage_rate ?? 0)
        const first = (p.full_name || p.email).split(' ')[0]
        return (
          <div key={p.id} className="card form">
            <h2>{owner ? `${p.full_name || p.email}: not billed yet` : 'Ready to bill'}</h2>
            <p className="big-number">{money(labor + receipts + mileage)}</p>
            <p className="muted">
              {hours} hr × {p.hourly_rate ? money(rate) : 'no rate set'}
              {miles > 0 && ` + ${miles} mi`} + {money(receipts)} receipts to pay back. Each job bills itself when it's marked fixed. This sends anything still open.
            </p>
            {mine.length > 0 ? <ul className="history">{mine.map(lineRow)}</ul> : <p className="muted">Nothing to bill. Log hours and receipts on a repair first.</p>}
            {mine.length > 0 && (
              <>
                <label>
                  Note for AP (optional)
                  <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Week of Dec 15" />
                </label>
                <button type="button" className="big" disabled={busy || !p.hourly_rate} onClick={() => send(p.id)}>
                  {busy ? 'Sending…' : confirm === `send-${p.id}` ? `Tap again to send ${money(labor + receipts + mileage)}` : owner && p.id !== profile.id ? `Bill ${first}'s open work` : 'Send invoice for approval'}
                </button>
                {!p.hourly_rate && <p className="error">An owner needs to set the hourly rate on the Team page first.</p>}
              </>
            )}
          </div>
        )
      })}

      {needApproval.length > 0 && (
        <>
          <h2 className="section-title">{owner ? 'Needs your approval' : 'Waiting for approval'}</h2>
          <ul className="list invoices">{needApproval.map(invoiceCard)}</ul>
        </>
      )}
      {waiting.length > 0 && (
        <>
          <h2 className="section-title">Sent to AP, not paid yet</h2>
          <ul className="list invoices">{waiting.map(invoiceCard)}</ul>
        </>
      )}
      {paid.length > 0 && (
        <>
          <h2 className="section-title">Done</h2>
          <ul className="list invoices">{paid.map(invoiceCard)}</ul>
        </>
      )}

      {owner && settings && (
        <div className="card form">
          <h2>Email settings</h2>
          <label className="choice">
            <input type="checkbox" checked={settings.live} onChange={(e) => saveSettings({ live: e.target.checked })} />
            {settings.live ? 'Live: emails go to everyone below' : 'Test mode: every email goes only to ' + settings.test_to.join(', ')}
          </label>
          <ul className="history small">
            <li><span>New repairs</span><span className="muted">{settings.alert_to.join(', ')}</span></li>
            <li><span>Invoice approval</span><span className="muted">{settings.approve_to.join(', ')}</span></li>
            <li><span>Approved invoices</span><span className="muted">{settings.invoice_to.join(', ')} + the tech</span></li>
            <li><span>Monthly report (1st of the month)</span><span className="muted">{settings.report_to.join(', ')}</span></li>
          </ul>
          <label>
            Mileage rate per mile (IRS 2026: $0.76)
            <span className="two-col">
              <input type="number" min="0" step="0.005" inputMode="decimal" value={mrate} onChange={(e) => setMrate(e.target.value)} />
              <button type="button" className="secondary" disabled={Number(mrate) === Number(settings.mileage_rate) || mrate === ''} onClick={() => saveSettings({ mileage_rate: Number(mrate) })}>
                Save
              </button>
            </span>
          </label>
          <button type="button" className="secondary" disabled={busy} onClick={reportNow}>
            Email last month's report now
          </button>
        </div>
      )}

      {owner && byStore.length > 0 && (
        <div className="card">
          <h2>Repair spend by store</h2>
          {byStore.map(([s, v]) => (
            <div key={s} className="bar-row">
              <span>{org.storeName(s)}</span>
              <span className="bar">
                <span style={{ width: `${(v / maxStore) * 100}%` }} />
              </span>
              <span>{money(v)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
